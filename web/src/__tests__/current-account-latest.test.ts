import { beforeEach, describe, expect, it, vi } from 'vitest';
import { USER_TYPE } from '@helper/types/user.type';

const fetchWithAuth = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
vi.mock('@/lib/fetchWithAuth', () => ({
  fetchWithAuth: (url: string, init?: RequestInit) => fetchWithAuth(url, init),
}));

const { fetchLatestCurrentAccount } =
  await import('@/hooks/fetchs/current-account/fetchLatestCurrentAccount');
const { scopedGroupId, isAdminWithGroup } = await import('@/features/current-account/groupScope');

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const ROW = { user_id: 'u1', date: '2026-12-10' };

describe('fetchLatestCurrentAccount', () => {
  beforeEach(() => fetchWithAuth.mockReset());

  it('pide date=latest con el grupo y devuelve fecha y cuentas en un viaje', async () => {
    fetchWithAuth.mockResolvedValueOnce(
      json({ data: { date: '2026-12-10', currentAccount: [ROW] } })
    );

    await expect(fetchLatestCurrentAccount('g1')).resolves.toEqual({
      date: '2026-12-10',
      rows: [ROW],
    });
    expect(fetchWithAuth).toHaveBeenCalledTimes(1);
    const url = new URL(fetchWithAuth.mock.calls[0][0], 'http://x');
    expect(url.searchParams.get('date')).toBe('latest');
    expect(url.searchParams.get('group_id')).toBe('g1');
  });

  it('sin cuentas corrientes: fecha null y lista vacía', async () => {
    fetchWithAuth.mockResolvedValueOnce(json({ data: { date: null, currentAccount: [] } }));
    await expect(fetchLatestCurrentAccount(null)).resolves.toEqual({ date: null, rows: [] });
  });

  it('API sin date=latest (500): la fecha sale de /latest-date y sin cuentas', async () => {
    fetchWithAuth
      .mockResolvedValueOnce(json({ error: { message: 'invalid date' } }, 500))
      .mockResolvedValueOnce(json({ data: { date: '2026-12-09' } }));

    await expect(fetchLatestCurrentAccount(null)).resolves.toEqual({ date: '2026-12-09' });
    expect(fetchWithAuth.mock.calls[1][0]).toContain('latest-date');
  });

  it('API vieja que responde 200 sin `date`: también usa /latest-date', async () => {
    fetchWithAuth
      .mockResolvedValueOnce(json({ data: { currentAccount: [ROW] } }))
      .mockResolvedValueOnce(json({ data: { date: '2026-12-09' } }));

    await expect(fetchLatestCurrentAccount(null)).resolves.toEqual({ date: '2026-12-09' });
  });

  it('si /latest-date también falla, el error sube (la página usa hoy)', async () => {
    fetchWithAuth.mockResolvedValueOnce(json({}, 500)).mockResolvedValueOnce(json({}, 500));
    await expect(fetchLatestCurrentAccount(null)).rejects.toThrow();
  });
});

describe('scopedGroupId', () => {
  const ORG = 'org';

  it('ADMIN de grupo: siempre su grupo, aunque la URL diga otro', () => {
    const scope = { role: USER_TYPE.ADMIN, organizationId: ORG, groupId: 'g1' };
    expect(isAdminWithGroup(scope)).toBe(true);
    expect(scopedGroupId(null, scope)).toBe('g1');
    expect(scopedGroupId('g2', scope)).toBe('g1');
  });

  it('ADMIN de la organización raíz y otros roles: el de la URL', () => {
    expect(scopedGroupId('g2', { role: USER_TYPE.ADMIN, organizationId: ORG, groupId: ORG })).toBe(
      'g2'
    );
    expect(
      scopedGroupId(null, { role: USER_TYPE.OWNER, organizationId: ORG, groupId: 'g1' })
    ).toBeNull();
    expect(scopedGroupId('g2', { role: USER_TYPE.OWNER, organizationId: ORG, groupId: 'g1' })).toBe(
      'g2'
    );
  });
});
