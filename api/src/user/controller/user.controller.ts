import { UserRepository } from '../repository/user.repository';
import {
  IDeleteUserEntity,
  IGetUserEntity,
  INewUserEntity,
  IUpdateUserEntity,
} from '@helper/request/user.request';
import {
  IUserEntityBack,
  IUserEntityFront,
  IUserWithSessionFront,
  USER_TYPE,
} from '@helper/types/user.type';
import { assertCanManageUser } from '../helper/user-permissions';
import { canManageUserType } from '@helper/user/user-hierarchy';
import { parseUser } from '../helper/parseUser';
import { buildUserForDB } from '../helper/userBase';
import { UnauthorizedError, BadRequestError, ForbiddenError, NotFoundError } from '@helper/errors';
import { isUserNotFoundError } from '../helper/user-not-found';
import {
  hashPassword,
  generateRandomPassword,
  validatePasswordStrength,
  comparePassword,
} from 'api/helper/password';
import { SessionRepository } from 'api/src/session/repository/session.repository';
import { AuditRepository } from 'api/src/session/repository/audit.repository';
import { AuthRepository } from 'api/src/auth/repository/auth.repository';
import { sessionCache } from 'api/src/session/cache/session.cache';
import { expireCachedSessions } from 'api/src/session/helper/expire-cached-sessions';
// import { generateEmail } from 'helper/generateEmail';

export class UserController {
  private repository = new UserRepository();

  /**
   * Check if admin user can manage target user based on hierarchy
   * Returns true if admin has higher privilege than target
   */
  canManageUser = (adminType: USER_TYPE, targetType: USER_TYPE): boolean => {
    return canManageUserType(adminType, targetType);
  };

  create = async (newUser: INewUserEntity, organization_id: string): Promise<IUserEntityFront> => {
    const user = await buildUserForDB(newUser, organization_id);
    const result = await this.repository.create(user);

    return parseUser(result);
  };
  get = async (props: IGetUserEntity, organization_id: string): Promise<IUserEntityFront> => {
    const result = await this.repository.getById(props.user_id!, organization_id);
    return parseUser(result);
  };

  /**
   * Get a user by ID verifying they belong to the admin's network.
   * Used by CAPITALIST/OWNER to access users across sub-orgs.
   * Returns the raw entity (including organization_id) for callers that need it.
   */
  getByIdFromNetwork = async (
    userId: string,
    adminOrgId: string
  ): Promise<IUserEntityFront & { organization_id: string }> => {
    const networkOrgIds = await this.getNetworkOrgIds(adminOrgId);
    const user = await this.repository.getByIdWithoutOrgRestriction(userId);
    if (!networkOrgIds.includes(user.organization_id)) {
      throw new ForbiddenError('El usuario no pertenece a tu red');
    }
    return { ...parseUser(user), organization_id: user.organization_id };
  };

  async getAll(
    organization_id: string,
    user_type: USER_TYPE,
    requesting_user_group_id: string,
    cashier_number?: number,
    filter_user_type?: USER_TYPE,
    filter_group_id?: string,
    include_session?: boolean
  ): Promise<IUserEntityFront[] | IUserWithSessionFront[]> {
    const result = await this.repository.getAll(
      organization_id,
      user_type,
      requesting_user_group_id,
      cashier_number,
      filter_user_type,
      filter_group_id,
      include_session
    );

    return result.map((user) => parseUser(user));
  }

  update = async (
    user_id: string,
    props: Omit<IUpdateUserEntity, 'user_id'>,
    organization_id: string
  ): Promise<IUserEntityFront> => {
    const result = await this.repository.update(user_id, props, organization_id);

    return parseUser(result);
  };

  delete = async (props: IDeleteUserEntity, organization_id: string) => {
    const response = await this.repository.delete(props.user_id, organization_id);
    return parseUser(response);
  };

  /**
   * Validate that a user exists and is CAPITALIST of the specified organization
   * Used by OWNER when resetting CAPITALIST passwords from organizations page
   */
  validateCapitalist = async (
    username: string,
    organization_id: string,
    adminUserType: USER_TYPE
  ): Promise<{ user_id: string; username: string }> => {
    // Only OWNER can use this endpoint
    if (adminUserType !== USER_TYPE.OWNER) {
      throw new ForbiddenError('Solo el OWNER puede validar CAPITALIST de otras organizaciones');
    }

    const user = await this.repository.getByUsernameAndOrganization(username, organization_id);

    if (user.user_type !== USER_TYPE.CAPITALIST) {
      throw new BadRequestError('El usuario no es CAPITALIST de esta organización');
    }

    return {
      user_id: user.user_id,
      username: user.username!,
    };
  };

  /**
   * Busca al target y verifica que el actor puede gestionarlo (jerarquía + organización).
   * La red del actor (org + descendientes) solo se consulta para CAPITALIST.
   */
  getManageableTarget = async (
    actor: {
      user_id: string;
      user_type: USER_TYPE;
      organization_id: string;
      group_id: string | null;
    },
    targetUserId: string
  ): Promise<IUserEntityBack> => {
    let target: IUserEntityBack;
    try {
      target = await this.repository.getByIdWithoutOrgRestriction(targetUserId);
    } catch (error) {
      // No existe o el id no es un uuid: 404 en vez de 500; el resto de errores sigue igual
      if (isUserNotFoundError(error)) throw new NotFoundError('Usuario');
      throw error;
    }
    const actorNetworkOrgIds =
      actor.user_type === USER_TYPE.CAPITALIST
        ? await this.repository.getOrganizationDescendants(actor.organization_id)
        : [];
    assertCanManageUser(actor, target, actorNetworkOrgIds);
    return target;
  };

  /**
   * Bloquea o desbloquea a un usuario. Al bloquear corta sus sesiones (base, memoria y SSE).
   */
  setDisabled = async (
    actor: {
      user_id: string;
      user_type: USER_TYPE;
      organization_id: string;
      group_id: string | null;
    },
    targetUserId: string,
    disabled: boolean
  ): Promise<IUserEntityFront> => {
    const target = await this.getManageableTarget(actor, targetUserId);

    const updated = await this.repository.setDisabled(targetUserId, disabled);

    if (disabled) {
      // Idempotente: si una revocación falló antes, el reintento la completa
      // Los ids se leen antes de revocar: la revocación no toca el cache en memoria
      const sessionIds = sessionCache.getSessionIdsByUserId(targetUserId);
      await new SessionRepository().revokeAllUserSessions(targetUserId, 'user_blocked');
      expireCachedSessions(sessionIds);
    }

    await new AuditRepository().log({
      user_id: targetUserId,
      organization_id: target.organization_id,
      event_type: disabled ? 'user_blocked' : 'user_unblocked',
      success: true,
      metadata: {
        admin_user_id: actor.user_id,
        admin_user_type: actor.user_type,
        target_user_type: target.user_type,
      },
    });

    return parseUser(updated);
  };

  // ============= PASSWORD MANAGEMENT (Phase 3) =============

  /**
   * Admin password reset with hierarchical permissions
   * @param targetUserId - User ID whose password will be reset
   * @param adminUserId - Admin user ID performing the reset
   * @param adminUserType - Admin user type (for permission check)
   * @param adminOrgId - Admin's organization ID
   * @param newPassword - Optional new password (if not provided, generates random)
   * @returns Object with the new password
   *
   * Permission Rules (hierarchy: OWNER -> CAPITALIST -> SUPERADMIN -> ADMIN -> CASHIER):
   * - OWNER: Can reset CAPITALIST (any org), SUPERADMIN/ADMIN/CASHIER (own org only)
   * - CAPITALIST: Can reset SUPERADMIN/ADMIN/CASHIER (own org + sub-orgs)
   * - SUPERADMIN: Can reset ADMIN/CASHIER (own org/group only)
   * - ADMIN: Can reset CASHIER (own org only)
   * - CASHIER: Cannot reset passwords (use changePassword instead)
   */
  resetPassword = async (
    targetUserId: string,
    adminUserId: string,
    adminUserType: USER_TYPE,
    adminOrgId: string,
    adminGroupId: string | null,
    newPassword?: string
  ): Promise<{ password: string }> => {
    // Check base permissions - only OWNER, CAPITALIST, SUPERADMIN, ADMIN can reset passwords
    if (
      ![USER_TYPE.OWNER, USER_TYPE.CAPITALIST, USER_TYPE.SUPERADMIN, USER_TYPE.ADMIN].includes(
        adminUserType
      )
    ) {
      throw new ForbiddenError('No tienes permisos para resetear contraseñas');
    }

    // Busca al target y valida jerarquía/organización con la regla compartida
    const targetUser = await this.getManageableTarget(
      {
        user_id: adminUserId,
        user_type: adminUserType,
        organization_id: adminOrgId,
        group_id: adminGroupId,
      },
      targetUserId
    );

    // Generate password if not provided
    const password = newPassword || generateRandomPassword(12);

    // Validate password strength
    const validation = validatePasswordStrength(password);
    if (!validation.valid) {
      throw new BadRequestError(`Contraseña débil: ${validation.errors.join(', ')}`);
    }

    // Hash password
    const passwordHash = await hashPassword(password);

    // Update user password
    const authRepository = new AuthRepository();
    await authRepository.updatePassword(targetUserId, passwordHash, false); // false = no password change required

    // Revoke all user sessions (security measure)
    const sessionRepository = new SessionRepository();
    await sessionRepository.revokeAllUserSessions(targetUserId, 'password_reset_by_admin');

    // Audit log
    const auditRepository = new AuditRepository();
    await auditRepository.log({
      user_id: targetUserId,
      organization_id: targetUser.organization_id,
      event_type: 'password_reset_by_admin',
      success: true,
      metadata: {
        admin_user_id: adminUserId,
        admin_user_type: adminUserType,
        target_user_type: targetUser.user_type,
      },
    });

    return { password };
  };

  /**
   * User self-service password change
   * @param userId - User ID changing password
   * @param currentPassword - Current password (for verification)
   * @param newPassword - New password
   * @param organization_id - Organization ID
   */
  changePassword = async (
    userId: string,
    currentPassword: string,
    newPassword: string,
    organization_id: string
  ): Promise<void> => {
    // Get user
    const user = await this.repository.getById(userId, organization_id);

    // Verify current password
    if (!user.password_hash) {
      throw new BadRequestError('Contraseña no establecida');
    }

    const isValid = await comparePassword(currentPassword, user.password_hash);
    if (!isValid) {
      throw new UnauthorizedError('Contraseña actual incorrecta');
    }

    // Validate new password strength
    const validation = validatePasswordStrength(newPassword);
    if (!validation.valid) {
      throw new BadRequestError(`Contraseña débil: ${validation.errors.join(', ')}`);
    }

    // Check if new password is different from current
    const isSamePassword = await comparePassword(newPassword, user.password_hash);
    if (isSamePassword) {
      throw new BadRequestError('La nueva contraseña debe ser diferente a la actual');
    }

    // Hash new password
    const passwordHash = await hashPassword(newPassword);

    // Update password
    const authRepository = new AuthRepository();
    await authRepository.updatePassword(userId, passwordHash, false); // false = no reset required

    // Revoke all user sessions (security measure - user will need to login again)
    const sessionRepository = new SessionRepository();
    await sessionRepository.revokeAllUserSessions(userId, 'password_changed');

    // Audit log
    const auditRepository = new AuditRepository();
    await auditRepository.log({
      user_id: userId,
      organization_id,
      event_type: 'password_changed',
      success: true,
    });
  };

  /**
   * Unlock a user account (admins only, not cashiers)
   * Resets locked_until and failed_login_attempts
   * @param targetUserId - User ID whose account will be unlocked
   * @param adminUserId - Admin user ID performing the unlock
   * @param adminUserType - Admin user type (for permission check)
   * @param adminName - Admin user name (for audit log)
   * @param adminOrgId - Admin's organization ID
   * @param ipAddress - Request IP address
   * @param userAgent - Request user agent
   */
  unlockAccount = async (
    targetUserId: string,
    adminUserId: string,
    adminUserType: USER_TYPE,
    adminName: string,
    adminOrgId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<void> => {
    // Only non-cashier users can unlock accounts
    if (adminUserType === USER_TYPE.CASHIER) {
      throw new ForbiddenError('Los cajeros no pueden desbloquear cuentas');
    }

    // Get target user
    // OWNER can unlock users from any org, others only from their own org
    let targetUser;
    if (adminUserType === USER_TYPE.OWNER) {
      targetUser = await this.repository.getByIdWithoutOrgRestriction(targetUserId);
    } else if (adminUserType === USER_TYPE.CAPITALIST) {
      // CAPITALIST can unlock users from their org + sub-orgs
      const descendantOrgs = await this.repository.getOrganizationDescendants(adminOrgId);
      targetUser = await this.repository.getByIdWithoutOrgRestriction(targetUserId);
      if (!descendantOrgs.includes(targetUser.organization_id)) {
        throw new ForbiddenError(
          'Solo puedes desbloquear cuentas de usuarios de tu organización o sub-organizaciones'
        );
      }
    } else {
      targetUser = await this.repository.getById(targetUserId, adminOrgId);
    }

    // Check if admin can manage this user type (hierarchical permissions)
    if (!this.canManageUser(adminUserType, targetUser.user_type)) {
      throw new ForbiddenError('No tienes permisos para desbloquear este usuario');
    }

    // Unlock the account via auth repository
    const authRepository = new AuthRepository();
    await authRepository.unlockAccount(targetUserId);

    // Log the unlock action in audit log
    const auditRepository = new AuditRepository();
    await auditRepository.log({
      user_id: targetUserId,
      username: targetUser.username || targetUser.name,
      event_type: 'account_unlocked',
      success: true,
      error_message: `Unlocked by ${adminName} (${adminUserType})`,
      ip_address: ipAddress || undefined,
      user_agent: userAgent || undefined,
    });
  };

  /**
   * Get all organization IDs in the network (for permission checks)
   */
  getNetworkOrgIds = async (organizationId: string): Promise<string[]> => {
    const descendants = await this.repository.getOrganizationDescendants(organizationId);
    return [organizationId, ...descendants];
  };

  /**
   * Assign a user to a group (change their organization_id)
   * Only CAPITALIST and OWNER can assign users to groups
   */
  assignUserToGroup = async (
    userId: string,
    targetGroupId: string,
    adminOrgId: string,
    adminUserType: USER_TYPE
  ): Promise<IUserEntityFront> => {
    // Only CAPITALIST and OWNER can assign users
    if (![USER_TYPE.OWNER, USER_TYPE.CAPITALIST].includes(adminUserType)) {
      throw new ForbiddenError('Solo OWNER y CAPITALIST pueden asignar usuarios a grupos');
    }

    // Get target user
    const targetUser = await this.repository.getByIdWithoutOrgRestriction(userId);
    if (!targetUser) {
      throw new BadRequestError('Usuario no encontrado');
    }

    // Verify user belongs to admin's organization
    if (targetUser.organization_id !== adminOrgId) {
      throw new ForbiddenError('El usuario no pertenece a tu organización');
    }

    // Verify target group is a direct sub-org of admin's organization (no cache — new groups must be found)
    const groupBelongsToOrg = await this.repository.isGroupInOrganization(
      targetGroupId,
      adminOrgId
    );
    if (!groupBelongsToOrg) {
      throw new ForbiddenError('El grupo destino no pertenece a tu organización');
    }

    // Only ADMIN and CASHIER can be assigned to groups
    if (![USER_TYPE.ADMIN, USER_TYPE.CASHIER].includes(targetUser.user_type)) {
      throw new ForbiddenError('Solo se pueden asignar ADMIN y CASHIER a grupos');
    }

    // Perform the assignment (organization_id stays unchanged; only group_id is set)
    const result = await this.repository.assignToGroup(userId, adminOrgId, targetGroupId);

    return parseUser(result);
  };

  /**
   * Remove a user from a group (move them back to parent organization)
   * Only CAPITALIST and OWNER can remove users from groups
   */
  removeUserFromGroup = async (
    userId: string,
    groupId: string,
    adminOrgId: string,
    adminUserType: USER_TYPE
  ): Promise<IUserEntityFront> => {
    if (![USER_TYPE.OWNER, USER_TYPE.CAPITALIST].includes(adminUserType)) {
      throw new ForbiddenError('Solo OWNER y CAPITALIST pueden eliminar usuarios de grupos');
    }

    const networkOrgIds = [
      adminOrgId,
      ...(await this.repository.getOrganizationDescendants(adminOrgId)),
    ];

    // Verify group is in the network
    if (!networkOrgIds.includes(groupId)) {
      throw new ForbiddenError('El grupo no pertenece a tu red de organizaciones');
    }

    // Get target user and verify they are in the specified group
    const targetUser = await this.repository.getByIdWithoutOrgRestriction(userId);
    if (!targetUser) {
      throw new BadRequestError('Usuario no encontrado');
    }

    if (targetUser.group_id !== groupId) {
      throw new BadRequestError('El usuario no pertenece a este grupo');
    }

    const result = await this.repository.removeFromGroup(userId, groupId, adminOrgId);
    return parseUser(result);
  };

  /**
   * Get users available for assignment to groups
   * Returns users from the network (excluding those already in the target group)
   */
  getUsersForGroupAssignment = async (
    adminOrgId: string,
    adminUserType: USER_TYPE
  ): Promise<IUserEntityFront[]> => {
    if (![USER_TYPE.OWNER, USER_TYPE.CAPITALIST].includes(adminUserType)) {
      throw new ForbiddenError('Solo OWNER y CAPITALIST pueden ver usuarios asignables');
    }

    const users = await this.repository.getUsersForGroupAssignment(adminOrgId);
    return users.map((user) => parseUser(user));
  };
}
