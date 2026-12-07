import { useMediaQuery } from './useMediaQuery';

const MOBILE_BREAKPOINT = 768;

/** Si el viewport es de celular (menos de 768px), ya desde el primer render. */
export function useIsMobile(): boolean {
  return useMediaQuery(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
}
