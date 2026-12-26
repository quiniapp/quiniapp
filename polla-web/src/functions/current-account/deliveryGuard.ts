import {
  type DeliveryResult,
  type PreparedLiquidation,
  deliveryMessage,
} from './liquidationDelivery';

/**
 * Qué vale de una exportación cuando termina: si mientras preparaba cambió lo
 * que se exporta (`invalidate`), lo preparado no queda para compartir; si se
 * cerró la pantalla (`setMounted(false)`), no se entrega ni se avisa. Además no
 * deja arrancar otra mientras hay una en curso.
 */
export const createDeliveryGuard = () => {
  let generation = 0;
  let inFlight = false;
  let mounted = true;

  return {
    /** null si hay una en curso o la pantalla ya se cerró. */
    start() {
      if (inFlight || !mounted) return null;
      inFlight = true;
      const started = generation;
      return {
        isAbandoned: () => !mounted,
        settle(result: DeliveryResult, prepared: PreparedLiquidation) {
          const message = mounted ? deliveryMessage(result) : null;
          const keep = mounted && generation === started && !deliveryMessage(result);
          return { delivered: message !== null, message, pending: keep ? prepared : null };
        },
      };
    },
    finish() {
      inFlight = false;
    },
    invalidate() {
      generation += 1;
    },
    setMounted(value: boolean) {
      mounted = value;
    },
  };
};
