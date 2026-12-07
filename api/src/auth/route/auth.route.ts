import { Request, Response, Router } from 'express';
import { AuthController } from '../controller/auth.controller';
import { APIResponse } from '@helper/response/api_response.response';
import { IUserEntityFront } from '@helper/types/user.type';
import { asyncHandler } from '../../middlewares/error.middleware';
import { UnauthorizedError } from '@helper/errors';
import { loginSchema } from '@helper/schemas/auth.schema';
import { SESSION_CONFIG } from 'api/src/config/session.config';
import { deviceStatsCache } from 'api/src/analytics/cache/device-stats.cache';

const ALLOWED_CONNECTION_TYPES = new Set(['4g', '3g', '2g', 'slow-2g', 'safari', 'unknown']);

// Cookie configuration based on SESSION_CONFIG
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: SESSION_CONFIG.COOKIE_SECURE,
  sameSite: SESSION_CONFIG.COOKIE_SAME_SITE as 'strict' | 'lax' | 'none',
  path: '/',
  domain: SESSION_CONFIG.COOKIE_DOMAIN,
};

// La pista sí se lee desde JS: no lleva el token, solo hasta cuándo vale el
// access token (epoch en ms). Dura lo mismo que el refresh token.
const HINT_COOKIE_OPTIONS = { ...COOKIE_OPTIONS, httpOnly: false };

const setSessionCookies = (
  res: Response,
  tokens: { access_token: string; refresh_token: string }
) => {
  res.cookie(SESSION_CONFIG.ACCESS_TOKEN_COOKIE_NAME, tokens.access_token, {
    ...COOKIE_OPTIONS,
    maxAge: SESSION_CONFIG.ACCESS_TOKEN_MAX_AGE_MS,
  });
  res.cookie(SESSION_CONFIG.REFRESH_TOKEN_COOKIE_NAME, tokens.refresh_token, {
    ...COOKIE_OPTIONS,
    maxAge: SESSION_CONFIG.REFRESH_TOKEN_MAX_AGE_MS,
  });
  res.cookie(
    SESSION_CONFIG.HINT_COOKIE_NAME,
    String(Date.now() + SESSION_CONFIG.ACCESS_TOKEN_MAX_AGE_MS),
    { ...HINT_COOKIE_OPTIONS, maxAge: SESSION_CONFIG.REFRESH_TOKEN_MAX_AGE_MS }
  );
};

const clearSessionCookies = (res: Response) => {
  res.clearCookie(SESSION_CONFIG.ACCESS_TOKEN_COOKIE_NAME, COOKIE_OPTIONS);
  res.clearCookie(SESSION_CONFIG.REFRESH_TOKEN_COOKIE_NAME, COOKIE_OPTIONS);
  res.clearCookie(SESSION_CONFIG.HINT_COOKIE_NAME, HINT_COOKIE_OPTIONS);
};

export class AuthRouter {
  public publicRouter: Router;
  public privateRouter: Router;
  private controller: AuthController;

  constructor() {
    this.publicRouter = Router();
    this.privateRouter = Router();
    this.controller = new AuthController();
    this.setupPublicRoutes();
    this.setupPrivateRoutes();
  }

  private setupPublicRoutes() {
    this.publicRouter.post('/login', this.loginHandler);
    this.publicRouter.post('/refresh', this.refreshTokenHandler); // NEW - Phase 2
  }

  private setupPrivateRoutes() {
    this.privateRouter.post('/logout', this.logoutHandler);
    this.privateRouter.post('/logout-all', this.logoutAllHandler);
    this.privateRouter.get('/validate', this.validateHandler);
    this.privateRouter.patch('/connection', this.connectionHandler);
  }

  /**
   * POST /api/auth/login
   * Login with username and password using custom JWT session system
   */
  private loginHandler = asyncHandler(async (req: Request, res: Response) => {
    const { username, password } = req.body;

    // Validación automática - Zod lanza error si falla
    const validated = loginSchema.parse({ username, password });

    const ipAddress = (req.ip || req.socket.remoteAddress) as string;
    const userAgent = req.headers['user-agent'];

    // Login with session system
    const loginResponse = await this.controller.loginWithSession(
      {
        username: validated.username,
        password: validated.password,
      },
      ipAddress,
      userAgent
    );

    // Access (15 min), refresh (30 días) y pista
    setSessionCookies(res, loginResponse);

    // Incluye organization_id para que el frontend no necesite llamar a /validate post-login
    const response: APIResponse<IUserEntityFront & { organization_id: string }> = {
      data: {
        user: {
          ...loginResponse.user,
          organization_id: loginResponse.organization_id,
        },
      },
    };

    res.status(200).json(response);
  });

  /**
   * POST /api/auth/refresh (NEW - Phase 2)
   * Refresh access token using refresh token
   */
  private refreshTokenHandler = asyncHandler(async (req: Request, res: Response) => {
    const refreshToken = req.cookies[SESSION_CONFIG.REFRESH_TOKEN_COOKIE_NAME];

    if (!refreshToken) {
      throw new UnauthorizedError('No refresh token provided');
    }

    const ipAddress = (req.ip || req.socket.remoteAddress) as string;
    const userAgent = req.headers['user-agent'];

    const refreshResponse = await this.controller.refreshToken(refreshToken, ipAddress, userAgent);

    setSessionCookies(res, refreshResponse);

    // `success` se mantiene para clientes viejos. `user` (con organization_id,
    // igual que /validate) le ahorra a la web la llamada a /validate después del refresh.
    const response: APIResponse<boolean | (IUserEntityFront & { organization_id: string })> = {
      data: {
        success: true,
        user: {
          ...refreshResponse.user,
          organization_id: refreshResponse.organization_id,
        },
      },
    };

    res.status(200).json(response);
  });

  /**
   * POST /api/private/auth/logout
   * Maintains backward compatibility
   */
  private logoutHandler = asyncHandler(async (req: Request, res: Response) => {
    const { user, session_id } = req.user!;

    await this.controller.logoutSession(session_id, user.user_id!, false);

    clearSessionCookies(res);

    const response: APIResponse<boolean> = {
      data: { data: true },
    };

    res.status(200).json(response);
  });

  /**
   * POST /api/private/auth/logout-all (NEW - Phase 2)
   * Logout from all devices (revoke all user sessions)
   */

  private logoutAllHandler = asyncHandler(async (req: Request, res: Response) => {
    const { user, session_id } = req.user!;

    await this.controller.logoutSession(session_id, user.user_id!, true); // logoutAll = true

    clearSessionCookies(res);

    const response: APIResponse<boolean> = {
      data: {
        success: true,
      },
    };

    res.status(200).json(response);
  });

  /**
   * GET /api/private/auth/validate
   * Passive session check — does not extend the session sliding window.
   */
  private validateHandler = asyncHandler(async (req: Request, res: Response) => {
    const { user } = req.user!;

    if (!user) {
      throw new UnauthorizedError('Usuario no encontrado');
    }

    const response: APIResponse<IUserEntityFront & { organization_id: string }> = {
      data: {
        user: {
          ...user,
          organization_id: req.organization_id!,
        },
      },
    };

    res.status(200).json(response);
  });

  /**
   * PATCH /api/private/auth/connection
   * Called once by the frontend after login to report connection type.
   * Increments the in-memory analytics cache (flushed to DB every 6h).
   */
  private connectionHandler = asyncHandler(async (req: Request, res: Response) => {
    const { connection_type } = req.body;
    if (typeof connection_type === 'string' && ALLOWED_CONNECTION_TYPES.has(connection_type)) {
      deviceStatsCache.increment(`conn:${connection_type}`);
    }
    const response: APIResponse<boolean> = { data: { ok: true } };
    res.status(200).json(response);
  });
}
