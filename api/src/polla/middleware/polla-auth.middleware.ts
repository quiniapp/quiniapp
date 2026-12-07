import { Request, Response, NextFunction } from 'express';
import { ForbiddenError, UnauthorizedError } from '@helper/errors';
import { POLLA_USER_TYPE, IPollaSessionUser } from '@helper/polla/types/user.type';
import { asyncHandler } from 'api/src/middlewares/error.middleware';
import { verifyPollaAccessToken } from '../helper/polla-jwt';
import { PollaAuthRepository } from '../auth/repository/polla-auth.repository';
import { POLLA_SESSION_CONFIG } from '../config/polla-session.config';

declare module 'express' {
  export interface Request {
    pollaUser?: {
      user: IPollaSessionUser;
      session_id: string;
      polla_organization_id: string;
    };
  }
}

const authRepository = new PollaAuthRepository();

/** Endpoints que no cuentan como actividad del usuario. */
const PASSIVE_PATHS = ['/auth/validate'];

/**
 * Lo único alcanzable mientras la contraseña inicial siga sin cambiar. Hoy solo
 * le pasa al OWNER del seed: los blanqueos ya no piden cambiarla.
 */
const PASSWORD_RESET_PATHS = [
  '/auth/validate',
  '/auth/change-password',
  '/auth/logout',
  '/auth/logout-all',
];

export const isPollaAuthenticated = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const accessToken = req.cookies[POLLA_SESSION_CONFIG.ACCESS_TOKEN_COOKIE_NAME];

    if (!accessToken) {
      throw new UnauthorizedError('No autenticado - token no encontrado');
    }

    let decoded: ReturnType<typeof verifyPollaAccessToken>;
    try {
      decoded = verifyPollaAccessToken(accessToken);
    } catch {
      throw new UnauthorizedError('Token de acceso inválido');
    }

    // Sesión y usuario en paralelo: son independientes y cada lectura es un viaje a la base.
    // Usuario fresco: un cambio de rol o una baja se aplican en el acto.
    const [session, user] = await Promise.all([
      authRepository.getSessionById(decoded.session_id),
      authRepository.getSessionUserById(decoded.polla_user_id),
    ]);
    if (!session || !session.is_active) {
      throw new UnauthorizedError('Sesión inválida o expirada');
    }

    if (new Date() > new Date(session.expires_at)) {
      await authRepository.revokeSession(decoded.session_id);
      throw new UnauthorizedError('Sesión expirada');
    }

    if (!user) {
      throw new UnauthorizedError('Usuario no encontrado');
    }

    // Ventana deslizante: se persiste como mucho una vez por minuto. No se espera: el
    // request no depende de esta escritura, y si falla la próxima vuelve a intentarla.
    const isPassive = PASSIVE_PATHS.some((p) => req.path.endsWith(p));
    if (!isPassive) {
      const lastActivity = new Date(session.last_activity_at).getTime();
      if (Date.now() - lastActivity > POLLA_SESSION_CONFIG.ACTIVITY_WRITE_THROTTLE_MS) {
        authRepository.touchSession(decoded.session_id).catch((err) => {
          console.error('[PollaAuth] No se pudo actualizar la actividad de la sesión:', err);
        });
      }
    }

    // Con la contraseña inicial la sesión solo sirve para cambiarla. Se valida
    // acá y no solo en el frontend: si no, cualquiera que conozca la
    // contraseña del seed opera con un token completo.
    if (user.password_reset_required && !PASSWORD_RESET_PATHS.some((p) => req.path.endsWith(p))) {
      throw new ForbiddenError('Tenés que cambiar tu contraseña antes de seguir');
    }

    // El admin opera dentro de su grupo. Los del modelo anterior (sin grupo)
    // esperan a que un superadmin o superior los asigne a uno.
    if (
      user.user_type === POLLA_USER_TYPE.ADMIN &&
      !user.polla_group_id &&
      !PASSWORD_RESET_PATHS.some((p) => req.path.endsWith(p))
    ) {
      throw new ForbiddenError(
        'Tu usuario de administrador no tiene grupo: pedile a un superadministrador que te asigne uno'
      );
    }

    req.pollaUser = {
      user,
      session_id: decoded.session_id,
      polla_organization_id: session.polla_organization_id,
    };

    next();
  }
);

export const getPollaSession = (req: Request) => {
  if (!req.pollaUser) {
    throw new UnauthorizedError('No hay sesión activa');
  }
  return req.pollaUser;
};

/** Middleware genérico de rol (QuiniApp hace estos chequeos inline en cada router). */
export const requirePollaRole =
  (...allowed: POLLA_USER_TYPE[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    const { user } = getPollaSession(req);
    if (!allowed.includes(user.user_type)) {
      throw new ForbiddenError('No tenés permisos para esta acción');
    }
    next();
  };
