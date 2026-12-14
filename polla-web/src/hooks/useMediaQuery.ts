import { useCallback, useSyncExternalStore } from 'react';

/** Si la media query se cumple, leído de `matchMedia` ya en el primer render (sin salto). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    },
    [query]
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false
  );
}

/** Breakpoint `md` de Tailwind: planilla en desktop, tarjetas en mobile. */
export const useIsDesktop = () => useMediaQuery('(min-width: 768px)');
