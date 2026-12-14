import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterYield, yieldToMain } from '@/lib/yieldToMain';

describe('yieldToMain', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('usa scheduler.yield cuando existe', async () => {
    const yieldFn = vi.fn(() => Promise.resolve());
    vi.stubGlobal('scheduler', { yield: yieldFn });
    await yieldToMain();
    expect(yieldFn).toHaveBeenCalledTimes(1);
  });

  it('sin scheduler.yield, espera un setTimeout(0)', async () => {
    vi.stubGlobal('scheduler', undefined);
    vi.useFakeTimers();
    let done = false;
    const p = yieldToMain().then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    await vi.runAllTimersAsync();
    await p;
    expect(done).toBe(true);
  });

  it('afterYield corre el handler después de ceder, con sus argumentos', async () => {
    vi.stubGlobal('scheduler', undefined);
    vi.useFakeTimers();
    const fn = vi.fn();
    const p = afterYield(fn)('a', 1);
    expect(fn).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    await p;
    expect(fn).toHaveBeenCalledWith('a', 1);
  });
});
