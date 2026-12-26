import { describe, expect, it } from 'vitest';
import { currency } from '../lib/currency';

// Intl separa el signo `$` del número con un espacio duro
const format = (n: number) => currency.format(n).replace(/\u00a0/g, ' ');

describe('currency', () => {
  it('miles con punto, dos decimales y el menos antes del signo', () => {
    expect(format(11720048)).toBe('$ 11.720.048,00');
    expect(format(-845210)).toBe('-$ 845.210,00');
    expect(format(0)).toBe('$ 0,00');
  });
});
