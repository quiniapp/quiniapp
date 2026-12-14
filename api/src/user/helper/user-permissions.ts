import { ForbiddenError } from '@helper/errors';
import { USER_TYPE } from '@helper/types/user.type';
import { canManageUserType } from '@helper/user/user-hierarchy';

interface PermissionSubject {
  user_id: string;
  user_type: USER_TYPE;
  organization_id: string;
  group_id: string | null;
}

/** Un actor solo puede asignar tipos de usuario estrictamente por debajo del suyo. */
export function assertCanAssignUserType(actorType: USER_TYPE, newType: USER_TYPE): void {
  if (!canManageUserType(actorType, newType)) {
    throw new ForbiddenError('No podés asignar un tipo de usuario de igual o mayor jerarquía');
  }
}

/**
 * El grupo de un usuario no se cambia desde la edición: eso lo hacen /assign-to-group y
 * /remove-from-group, que validan quién puede mover a quién. Acá solo se admite el valor actual.
 */
export function assertGroupUnchanged(
  payloadGroupId: string | null | undefined,
  targetGroupId: string | null
): void {
  if (payloadGroupId !== undefined && payloadGroupId !== targetGroupId) {
    throw new ForbiddenError('El grupo se cambia desde la sección Grupos');
  }
}

/**
 * Regla de quién gestiona a quién (blanqueo, bloqueo, edición). Pura: tira ForbiddenError.
 * actorNetworkOrgIds = org del actor + descendientes; solo importa para CAPITALIST.
 * Ante la duda, deniega.
 */
export function assertCanManageUser(
  actor: PermissionSubject,
  target: PermissionSubject,
  actorNetworkOrgIds: string[]
): void {
  if (actor.user_id === target.user_id) {
    throw new ForbiddenError('No podés gestionarte a vos mismo');
  }

  if (!canManageUserType(actor.user_type, target.user_type)) {
    throw new ForbiddenError('No podés gestionar a un usuario de igual o mayor jerarquía');
  }

  const sameOrg = target.organization_id === actor.organization_id;
  const orgError = new ForbiddenError('Solo podés gestionar usuarios de tu organización');

  switch (actor.user_type) {
    case USER_TYPE.OWNER:
      if (target.user_type === USER_TYPE.CAPITALIST) return;
      if (!sameOrg) throw orgError;
      return;
    case USER_TYPE.CAPITALIST:
      if (!actorNetworkOrgIds.includes(target.organization_id)) throw orgError;
      return;
    case USER_TYPE.SUPERADMIN:
    case USER_TYPE.ADMIN:
      if (!sameOrg) throw orgError;
      // Un actor asignado a un grupo (group_id distinto de su org) solo gestiona a ese grupo
      if (actor.group_id && actor.group_id !== actor.organization_id) {
        if (target.group_id !== actor.group_id) {
          throw new ForbiddenError('Solo podés gestionar usuarios de tu grupo');
        }
      }
      return;
    default:
      throw new ForbiddenError('No tenés permisos para gestionar usuarios');
  }
}
