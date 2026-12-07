import type { SessionUser } from './authBoot';

export const AUTH_EXPIRED_EVENT = 'auth:expired';

/** Un refresh exitoso trajo el usuario: AuthProvider lo toma sin llamar a validate. */
export const AUTH_SESSION_EVENT = 'auth:session';

export const dispatchAuthExpired = () => {
  window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
};

export const dispatchAuthSession = (user: SessionUser) => {
  window.dispatchEvent(new CustomEvent<SessionUser>(AUTH_SESSION_EVENT, { detail: user }));
};
