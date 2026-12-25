import { describe, expect, it } from 'vitest';
import { buildLiquidationPayload } from '../lib/liquidationInputs';

describe('buildLiquidationPayload', () => {
  it('manda solo lo que se tocó; vacío es 0', () => {
    const { payload, invalid } = buildLiquidationPayload({ a: { claims: '-50' }, b: { paid: '' } });
    expect([...payload]).toEqual([
      ['a', { claims: -50 }],
      ['b', { paid: 0 }],
    ]);
    expect(invalid).toEqual([]);
  });

  it('un monto que no es número marca la cuenta y no se manda', () => {
    const { payload, invalid } = buildLiquidationPayload({ a: { paid: '1-2' } });
    expect(invalid).toEqual(['a']);
    expect(payload.has('a')).toBe(false);
  });
});
