import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifyStatus,
  computeBootKind,
  getAuthBoot,
  sessionUserFrom,
  type SessionUser,
} from '@/lib/authBoot';
import {
  calibrateClockSkew,
  CLOCK_SKEW_KEY,
  clearHint,
  hintRenewedSince,
  isAccessFresh,
  readHint,
} from '@/lib/sessionHint';
import { readSnapshot, sameUser, toSnapshot, writeSnapshot } from '@/lib/sessionSnapshot';
import { hintIn, installBrowserEnv, type BrowserEnv } from './browser-env';

let env: BrowserEnv;

beforeEach(() => {
  env = installBrowserEnv();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('classifyStatus', () => {
  it('solo 401/403 son rechazo; 429, 5xx, 0 (red) y raros no deslogean', () => {
    expect(classifyStatus(200)).toBe('ok');
    expect(classifyStatus(401)).toBe('denied');
    expect(classifyStatus(403)).toBe('denied');
    for (const status of [0, 404, 408, 429, 500, 502, 503, 504]) {
      expect(classifyStatus(status)).toBe('unavailable');
    }
  });
});

describe('sessionUserFrom', () => {
  it('toma el usuario de login, refresh y validate', () => {
    const user = { polla_user_id: 'u1', user_type: 'ADMIN', polla_organization_id: 'o1' };
    expect(sessionUserFrom({ data: { user } })).toBe(user);
    expect(sessionUserFrom({ data: { success: true, user } })).toBe(user);
  });

  it('refresh de una API vieja (sin user) o body roto → null', () => {
    expect(sessionUserFrom({ data: { success: true } })).toBeNull();
    expect(sessionUserFrom(null)).toBeNull();
    expect(sessionUserFrom({ data: { user: { name: 'sin id' } } })).toBeNull();
  });
});

describe('pista de sesión', () => {
  it('lee el vencimiento y decide vigente con 30 s de margen', () => {
    expect(readHint()).toBe(0);
    env.document.cookie = hintIn(60_000);
    expect(isAccessFresh()).toBe(true);
    env.document.cookie = hintIn(20_000);
    expect(isAccessFresh()).toBe(false);
  });

  it('hintRenewedSince: cambió y quedó vigente', () => {
    env.document.cookie = hintIn(-1_000);
    const before = readHint();
    expect(hintRenewedSince(before)).toBe(false);
    env.document.cookie = hintIn(15 * 60_000);
    expect(hintRenewedSince(before)).toBe(true);
  });

  it('calibra el desfase con el servidor después de un refresh', () => {
    // El servidor va 2 min adelantado: su "ahora + 15 min" es local + 17 min.
    env.document.cookie = hintIn(17 * 60_000);
    calibrateClockSkew();
    const skew = Number(env.storage.get('polla_clock_skew'));
    expect(skew).toBeGreaterThan(119_000);
    expect(skew).toBeLessThan(121_000);
  });

  it('no calibra si la pista no cambió (la respuesta no trajo una nueva)', () => {
    env.storage.set(CLOCK_SKEW_KEY, '5000');
    env.document.cookie = hintIn(-60_000); // pista vieja, vencida
    calibrateClockSkew(readHint());
    expect(env.storage.get(CLOCK_SKEW_KEY)).toBe('5000');
  });

  it('clearHint la borra', () => {
    env.document.cookie = hintIn(60_000);
    clearHint();
    expect(readHint()).toBe(0);
  });
});

describe('computeBootKind / getAuthBoot', () => {
  it('vigente → validate; vencida → refresh; sin pista: refresh salvo en /login', () => {
    expect(computeBootKind('/login')).toBe('none');
    expect(computeBootKind('/jugadas')).toBe('refresh');
    env.document.cookie = hintIn(-60_000);
    expect(computeBootKind('/login')).toBe('refresh');
    env.document.cookie = hintIn(10 * 60_000);
    expect(computeBootKind('/login')).toBe('validate');
  });

  it('sin script inline calcula el tipo y no trae promesa', () => {
    env.document.cookie = hintIn(10 * 60_000);
    expect(getAuthBoot()).toMatchObject({ kind: 'validate', hasHint: true });
    expect(getAuthBoot().hint).toBe(readHint());
  });
});

describe('snapshot de sesión', () => {
  const user = {
    polla_user_id: 'u1',
    user_type: 'CASHIER',
    polla_organization_id: 'o1',
    polla_group_id: 'g1',
    parent_polla_user_id: null,
    username: 'caja1',
    name: 'Ana',
    last_name: 'Gómez',
    number: 7,
    password_reset_required: false,
    theme: 'dark',
    phone: 1155555555,
    email: 'ana@example.com',
    last_login_ip: '10.0.0.1',
  } as unknown as SessionUser;

  it('guarda solo los campos de la sesión que usa la UI (nada de contacto ni IP)', () => {
    writeSnapshot(user);
    const stored = JSON.parse(env.storage.get('polla_session_v1')!);
    expect(stored).toEqual({
      polla_user_id: 'u1',
      user_type: 'CASHIER',
      polla_organization_id: 'o1',
      polla_group_id: 'g1',
      parent_polla_user_id: null,
      username: 'caja1',
      name: 'Ana',
      last_name: 'Gómez',
      number: 7,
      password_reset_required: false,
      theme: 'dark',
    });
    expect(readSnapshot()).toEqual(stored);
  });

  it('snapshot roto o incompleto se ignora', () => {
    env.storage.set('polla_session_v1', '{no es json');
    expect(readSnapshot()).toBeNull();
    env.storage.set('polla_session_v1', JSON.stringify({ polla_user_id: 'u1' }));
    expect(readSnapshot()).toBeNull();
  });

  it('sameUser compara campo por campo', () => {
    const a = toSnapshot(user);
    expect(sameUser(a, { ...a })).toBe(true);
    expect(sameUser(a, { ...a, polla_group_id: 'g2' } as SessionUser)).toBe(false);
    expect(sameUser(a, null)).toBe(false);
  });
});
