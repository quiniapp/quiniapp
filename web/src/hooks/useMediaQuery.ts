import { useCallback, useSyncExternalStore } from 'react';

/**
 * Si la media query se cumple, leído de `matchMedia` ya en el primer render.
 *
 * Antes arrancaba en `false` y se corregía en un efecto: en pantallas de 1440px
 * o más los encabezados se dibujaban chicos y crecían un frame después,
 * empujando el contenido (CLS).
 */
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
