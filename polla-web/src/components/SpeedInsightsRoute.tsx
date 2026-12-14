import { useEffect } from 'react';
import { Outlet, type Params, useLocation, useMatches } from 'react-router-dom';
import { SpeedInsights, computeRoute } from '@vercel/speed-insights/react';
import { setSpeedInsightsRoute, useSpeedInsightsRoute } from '@/lib/speedInsightsRoute';

/** Los parámetros opcionales que no vinieron en la URL quedan `undefined`. */
function definedParams(params: Params | undefined): Record<string, string> | null {
  if (!params) return null;
  return Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== undefined)
  );
}

/**
 * Elemento de la ruta raíz (sin path) que envuelve a todas: publica el patrón
 * de la ruta actual para Speed Insights. `computeRoute` es la función del
 * paquete que usa su integración de Remix: reemplaza los valores de los
 * parámetros por `[nombre]`. Sin Speed Insights habilitado no hace nada (y el
 * paquete queda fuera del bundle).
 */
export function RouteReporter() {
  const { pathname } = useLocation();
  const matches = useMatches();
  const params = matches[matches.length - 1]?.params;

  useEffect(() => {
    if (!__ENABLE_SPEED_INSIGHTS__) return;
    setSpeedInsightsRoute(computeRoute(pathname, definedParams(params)) ?? pathname);
  }, [pathname, params]);

  return <Outlet />;
}

/**
 * Speed Insights con el route de `RouteReporter`. Va fuera del router y de los
 * providers que se remontan (ver `lib/speedInsightsRoute.ts`).
 */
export function SpeedInsightsWithRoute() {
  const route = useSpeedInsightsRoute();
  return <SpeedInsights sampleRate={__SPEED_INSIGHTS_SAMPLE_RATE__} route={route} />;
}
