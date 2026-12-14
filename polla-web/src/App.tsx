import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { queryClient } from '@/lib/queryClient';
import { Analytics } from '@vercel/analytics/react';
import { RouteReporter, SpeedInsightsWithRoute } from '@/components/SpeedInsightsRoute';
import { AuthProvider } from '@/providers/AuthProvider';
import { RoutesContent } from '@/routes/route';

// Ruta raíz sin path: `RouteReporter` publica el route de cada navegación para
// Speed Insights y renderiza la ruta que corresponda.
const router = createBrowserRouter([{ element: <RouteReporter />, children: RoutesContent }]);

export const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <Toaster position="top-right" />
      <RouterProvider router={router} />
      {/* Vercel Web Analytics: visitas y páginas, separadas de las de QuiniApp. */}
      <Analytics />
      {/* Vercel Speed Insights: Core Web Vitals de usuarios reales, por página.
          Se habilita con ENABLE_SPEED_INSIGHTS=true; muestreo con
          SPEED_INSIGHTS_SAMPLE_RATE (ver vite.config.ts). */}
      {__ENABLE_SPEED_INSIGHTS__ && <SpeedInsightsWithRoute />}
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
