import { describe, expect, it } from 'vitest';
import { hashKey } from '@tanstack/react-query';
import { apiQueryOptions } from '@/hooks/useApi';
import { editionsQueryOptions } from '@/hooks/fetchs/usePollaData';

describe('opciones de consulta compartidas (hooks y precarga del arranque)', () => {
  it('sin staleTime no mandan la clave: queda el default del QueryClient', () => {
    // Con `staleTime: undefined` la precarga quedaba vieja al instante y el
    // hook la volvía a pedir al montarse.
    expect('staleTime' in apiQueryOptions(['x'], '/x')).toBe(false);
    expect(apiQueryOptions(['x'], '/x', {}, 5_000).staleTime).toBe(5_000);
  });

  it('los mismos filtros en otro orden dan la misma clave', () => {
    const a = editionsQueryOptions({
      status: 'ACTIVE',
      polla_organization_id: 'o1',
      loadable: true,
    });
    const b = editionsQueryOptions({
      loadable: true,
      polla_organization_id: 'o1',
      status: 'ACTIVE',
    });
    expect(hashKey(a.queryKey)).toBe(hashKey(b.queryKey));
  });

  it('los filtros vacíos no cambian la clave', () => {
    const a = editionsQueryOptions({ polla_organization_id: 'o1' });
    const b = editionsQueryOptions({ polla_organization_id: 'o1', status: undefined, q: '' });
    expect(hashKey(a.queryKey)).toBe(hashKey(b.queryKey));
  });
});
