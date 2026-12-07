// src/App.tsx
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../styles/App.css';
import { Toaster } from 'react-hot-toast';
import { ThemeProvider } from '../providers/theme-provider';
import { RoutesContent } from '../routes/route';
import { AuthProvider } from '@/providers/AuthProvider';
import { ConditionalProviders } from '@/providers/ConditionalProviders';
import { Analytics } from '@vercel/analytics/react';
import { RouteReporter, SpeedInsightsWithRoute } from '@/components/speed-insights';

// Ruta raíz sin path: `RouteReporter` publica el route de cada navegación para
// Speed Insights y renderiza la ruta que corresponda.
const router = createBrowserRouter([
  { id: 'Root', element: <RouteReporter />, children: RoutesContent },
]);

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutos
      gcTime: 1000 * 60 * 30, // 30 minutos
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ThemeProvider>
          <ConditionalProviders>
            <Toaster position="bottom-center" />
            <RouterProvider router={router} />
            <Analytics />
          </ConditionalProviders>
        </ThemeProvider>
      </AuthProvider>
      {/* Fuera de ConditionalProviders, que remonta su contenido al loguearse.
          Se habilita con ENABLE_SPEED_INSIGHTS=true; muestreo con
          SPEED_INSIGHTS_SAMPLE_RATE (ver vite.config.ts). */}
      {__ENABLE_SPEED_INSIGHTS__ && <SpeedInsightsWithRoute />}
    </QueryClientProvider>
  );
}

export default App;
