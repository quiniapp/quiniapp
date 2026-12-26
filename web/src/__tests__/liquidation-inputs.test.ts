import { describe, expect, it } from 'vitest';
import { buildLiquidationPayload, bulkFailedMessage } from '../lib/liquidationInputs';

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

  it('una cuenta con un campo válido y otro inválido no se manda ni en parte; la otra sí', () => {
    const { payload, invalid } = buildLiquidationPayload({
      a: { claims: '5', paid: '1-2' },
      b: { collections: '10' },
    });
    expect(invalid).toEqual(['a']);
    expect([...payload]).toEqual([['b', { collections: 10 }]]);
  });
});

describe('bulkFailedMessage', () => {
  it('va en singular con una sola cuenta', () => {
    expect(bulkFailedMessage(1)).toBe('No se pudo actualizar 1 cuenta');
    expect(bulkFailedMessage(2)).toBe('No se pudieron actualizar 2 cuentas');
  });
});
