import { IUserEntityBack, IUserEntityFront } from '@helper/types/user.type';
import { AuthRepository } from '../repository/auth.repository';
import { IAuthLogin } from '@helper/types/auth.type';
import { parseUser } from 'api/src/user/helper/parseUser';
import { UnauthorizedError, ForbiddenError } from '@helper/errors';
import { hashPassword, comparePassword } from 'api/helper/password';
import { SessionRepository } from 'api/src/session/repository/session.repository';
import { AuditRepository } from 'api/src/session/repository/audit.repository';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from 'api/helper/JWT';
import { SESSION_CONFIG } from 'api/src/config/session.config';
import { sessionCache } from 'api/src/session/cache/session.cache';
import { activityCache } from 'api/src/session/cache/session-activity.cache';
import { sseManager } from 'api/src/session/sse/session-sse.manager';
import { expireCachedSessions } from 'api/src/session/helper/expire-cached-sessions';
import { deviceStatsCache } from 'api/src/analytics/cache/device-stats.cache';
import { clientStatsCache } from 'api/src/analytics/cache/client-stats.cache';
import { detectDevice, parseUA } from 'api/src/analytics/helper/device-detector';

export interface ILoginResponse {
  user: IUserEntityFront;
  organization_id: string;
  session_id: string;
  access_token: string;
  refresh_token: string;
  expires_at: Date;
}

export interface IRefreshResponse {
  access_token: string;
  refresh_token: string;
}

export class AuthController {
  private repository = new AuthRepository();
  private sessionRepository = new SessionRepository();
  private auditRepository = new AuditRepository();

  /**
   * Login with username and password (NEW - Phase 2)
   * Uses bcrypt for password validation and creates session in database
   */
  loginWithSession = async (
    props: IAuthLogin,
    ipAddress?: string,
    userAgent?: string
  ): Promise<ILoginResponse> => {
    const { username, password } = props;

    // 1. Fetch user from database
    let userData: IUserEntityBack;
    try {
      userData = await this.repository.getUserByUsername(username);
    } catch {
      // Solo con la contraseña correcta se avisa que está bloqueado (no se revela a quien no la sabe)
      const blocked = await this.repository.getDisabledUserByUsername(username);
      if (blocked?.password_hash && (await comparePassword(password, blocked.password_hash))) {
        await this.auditRepository.log({
          user_id: blocked.user_id,
          organization_id: blocked.organization_id,
          username,
          event_type: 'login_blocked_user',
          success: false,
          error_message: 'User is blocked',
          ip_address: ipAddress,
          user_agent: userAgent,
        });
        throw new ForbiddenError('Tu usuario está bloqueado. Consultá con tu administrador.');
      }

      // Log failed attempt
      await this.auditRepository.log({
        username,
        event_type: 'login_failed',
        success: false,
        error_message: 'User not found',
        ip_address: ipAddress,
        user_agent: userAgent,
      });
      throw new UnauthorizedError('Usuario o contraseña incorrectos');
    }

    // 2. Check if password hash exists
    if (!userData.password_hash) {
      await this.auditRepository.log({
        user_id: userData.user_id,
        username,
        event_type: 'login_failed',
        success: false,
        error_message: 'No password set',
        ip_address: ipAddress,
        user_agent: userAgent,
      });
      throw new UnauthorizedError('Contraseña no establecida. Contacta a un administrador.');
    }

    // 4. Verify password
    const isValidPassword = await comparePassword(password, userData.password_hash);
    if (!isValidPassword) {
      await this.auditRepository.log({
        user_id: userData.user_id,
        username,
        event_type: 'login_failed',
        success: false,
        error_message: 'Invalid password',
        ip_address: ipAddress,
        user_agent: userAgent,
      });
      throw new UnauthorizedError('Usuario o contraseña incorrectos');
    }

    // 5. Create session atomically — enforces concurrent session limit inside one DB transaction
    const expiresAt = new Date(Date.now() + SESSION_CONFIG.INACTIVITY_TIMEOUT);
    const tempRefreshToken = signRefreshToken(userData.user_id, 'temp', 1);
    const refreshTokenHash = await hashPassword(tempRefreshToken);

    const session = await this.sessionRepository.createWithLimit(
      {
        user_id: userData.user_id,
        organization_id: userData.organization_id,
        refresh_token_hash: refreshTokenHash,
        ip_address: ipAddress,
        user_agent: userAgent,
      },
      SESSION_CONFIG.MAX_CONCURRENT_SESSIONS,
      expiresAt
    );

    // 7. Generate final tokens with actual session_id
    const accessToken = signAccessToken(
      userData.user_id,
      userData.username!,
      userData.user_type,
      session.session_id,
      userData.organization_id
    );

    const refreshToken = signRefreshToken(
      userData.user_id,
      session.session_id,
      session.refresh_token_version + 1
    );

    // Update session with correct refresh token hash
    const finalRefreshTokenHash = await hashPassword(refreshToken);
    await this.sessionRepository.rotateRefreshToken(
      session.session_id,
      finalRefreshTokenHash,
      session.refresh_token_version + 1
    );

    // Track device type + detailed client info in analytics cache (fire-and-forget)
    deviceStatsCache.increment(`device:${detectDevice(userAgent)}`);
    clientStatsCache.increment(parseUA(userAgent));

    // 8, 9. Run independent post-login updates in parallel
    await Promise.all([
      this.repository.updateLoginMetadata(userData.user_id, ipAddress || null),
      this.auditRepository.log({
        user_id: userData.user_id,
        session_id: session.session_id,
        organization_id: userData.organization_id,
        username,
        event_type: 'login_success',
        success: true,
        ip_address: ipAddress,
        user_agent: userAgent,
      }),
    ]);

    return {
      user: parseUser(userData),
      organization_id: userData.organization_id,
      session_id: session.session_id,
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_at: session.expires_at,
    };
  };

  /**
   * Refresh access token using refresh token (NEW - Phase 2)
   */
  refreshToken = async (
    refreshToken: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<IRefreshResponse> => {
    // 1. Verify refresh token JWT
    let decoded: ReturnType<typeof verifyRefreshToken>;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch {
      await this.auditRepository.log({
        event_type: 'refresh_token_invalid',
        success: false,
        error_message: 'Invalid JWT',
        ip_address: ipAddress,
        user_agent: userAgent,
      });
      throw new UnauthorizedError('Token de actualización inválido');
    }

    // 2. Get session from database
    const session = await this.sessionRepository.getById(decoded.session_id);
    if (!session || !session.is_active) {
      await this.auditRepository.log({
        session_id: decoded.session_id,
        event_type: 'refresh_token_invalid',
        success: false,
        error_message: 'Session not found or inactive',
        ip_address: ipAddress,
        user_agent: userAgent,
      });
      throw new UnauthorizedError('Sesión inválida o expirada');
    }

    // 3. Check if session expired
    if (new Date() > session.expires_at) {
      await this.sessionRepository.revoke(session.session_id, 'expired');
      await this.auditRepository.log({
        user_id: session.user_id,
        session_id: session.session_id,
        event_type: 'session_expired',
        success: false,
        error_message: 'Session expired',
        ip_address: ipAddress,
        user_agent: userAgent,
      });
      throw new UnauthorizedError('Sesión expirada');
    }

    // 3.5. Check token version before expensive bcrypt comparison.
    // If version doesn't match, a concurrent refresh already rotated this session.
    // This is not an attack — the winning refresh already set the new cookie on the client.
    if (decoded.token_version !== session.refresh_token_version) {
      await this.auditRepository.log({
        user_id: session.user_id,
        session_id: session.session_id,
        event_type: 'refresh_token_stale_version',
        success: false,
        error_message: `Stale version: JWT has ${decoded.token_version}, DB has ${session.refresh_token_version}`,
        ip_address: ipAddress,
        user_agent: userAgent,
      });
      throw new UnauthorizedError('Sesión actualizada concurrentemente. Reintente.');
    }

    // 4. Verify refresh token hash (detect token reuse)
    const isValidToken = await comparePassword(refreshToken, session.refresh_token_hash);

    if (!isValidToken) {
      // CRITICAL: Token reuse detected - revoke ALL user sessions
      await this.sessionRepository.revokeAllUserSessions(session.user_id, 'token_reuse_detected');

      await this.auditRepository.log({
        user_id: session.user_id,
        session_id: session.session_id,
        organization_id: session.organization_id,
        event_type: 'token_reuse_detected',
        success: false,
        error_message: 'Refresh token reuse detected - all sessions revoked',
        ip_address: ipAddress,
        user_agent: userAgent,
      });

      throw new UnauthorizedError(
        'Actividad sospechosa detectada. Todas las sesiones han sido cerradas.'
      );
    }

    // 5. Get user data
    const userData = await this.repository.getUserById(session.user_id);

    // 5.5. Usuario bloqueado: se corta la sesión
    if (userData.disabled) {
      await this.sessionRepository.revoke(session.session_id, 'user_blocked');
      expireCachedSessions([session.session_id]);
      throw new UnauthorizedError('Tu usuario está bloqueado. Consultá con tu administrador.');
    }

    // 6. Generate new tokens (rotate refresh token)
    const newAccessToken = signAccessToken(
      userData.user_id,
      userData.username!,
      userData.user_type,
      session.session_id,
      session.organization_id
    );

    const newRefreshToken = signRefreshToken(
      userData.user_id,
      session.session_id,
      session.refresh_token_version + 1
    );

    // 7. Update session: rotate token + update activity in parallel
    const newRefreshTokenHash = await hashPassword(newRefreshToken);
    await Promise.all([
      this.sessionRepository.rotateRefreshToken(
        session.session_id,
        newRefreshTokenHash,
        session.refresh_token_version + 1
      ),
      this.sessionRepository.updateActivity(session.session_id, session.created_at),
    ]);

    // 9. Log successful refresh
    await this.auditRepository.log({
      user_id: session.user_id,
      session_id: session.session_id,
      organization_id: session.organization_id,
      event_type: 'refresh_token_used',
      success: true,
      ip_address: ipAddress,
      user_agent: userAgent,
    });

    return {
      access_token: newAccessToken,
      refresh_token: newRefreshToken,
    };
  };

  /**
   * Logout (revoke session)
   * Cleans in-memory caches and pushes SSE expiry event immediately.
   */
  logoutSession = async (
    sessionId: string,
    userId: string,
    logoutAll: boolean = false
  ): Promise<boolean> => {
    if (logoutAll) {
      await this.sessionRepository.revokeAllUserSessions(userId, 'user_logout_all');

      // Clean all sessions for this user from both caches and SSE
      expireCachedSessions(sessionCache.getSessionIdsByUserId(userId));

      await this.auditRepository.log({
        user_id: userId,
        event_type: 'logout_all',
        success: true,
      });
    } else {
      await this.sessionRepository.revoke(sessionId, 'user_logout');

      sessionCache.delete(sessionId);
      activityCache.delete(sessionId);
      sseManager.expire(sessionId);

      await this.auditRepository.log({
        user_id: userId,
        session_id: sessionId,
        event_type: 'logout',
        success: true,
      });
    }

    return true;
  };

  // Legacy methods removed in Phase 5
  // Migration to custom JWT session system completed
}
