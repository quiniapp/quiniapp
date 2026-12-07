import { describe, expect, it, vi } from 'vitest';
import {
  getSpeedInsightsRoute,
  setSpeedInsightsRoute,
  subscribeSpeedInsightsRoute,
} from '@/lib/speedInsightsRoute';

describe('speedInsightsRoute', () => {
  it('guarda el route y avisa a los suscriptos', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSpeedInsightsRoute(listener);

    setSpeedInsightsRoute('/make-plays');

    expect(getSpeedInsightsRoute()).toBe('/make-plays');
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('no avisa si el route no cambió', () => {
    setSpeedInsightsRoute('/results');
    const listener = vi.fn();
    const unsubscribe = subscribeSpeedInsightsRoute(listener);

    setSpeedInsightsRoute('/results');

    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('deja de avisar después de desuscribirse', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSpeedInsightsRoute(listener);
    unsubscribe();

    setSpeedInsightsRoute('/[*]');

    expect(listener).not.toHaveBeenCalled();
  });
});
