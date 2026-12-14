// src/App.tsx
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import '../styles/App.css';
import { Toaster } from 'react-hot-toast';
import { ThemeProvider } from '../providers/theme-provider';
import { RoutesContent } from '../routes/route';
import { AuthProvider } from '@/providers/AuthProvider';
import { Analytics } from '@vercel/analytics/react';
import { RouteReporter, SpeedInsightsWithRoute } from '@/components/speed-insights';
import { queryClient } from '@/lib/queryClient';

export { queryClient };

// Ruta raíz sin path: `RouteReporter` publica el route de cada navegación para
// Speed Insights y renderiza la ruta que corresponda.
const router = createBrowserRouter([
  { id: 'Root', element: <RouteReporter />, children: RoutesContent },
]);

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {/* Árbol estable: el reloj vive en el Layout (solo con sesión). Antes un
            proveedor condicional remontaba toda la app al confirmarse la sesión. */}
        <ThemeProvider>
          <Toaster position="bottom-center" />
          <RouterProvider router={router} />
          <Analytics />
        </ThemeProvider>
      </AuthProvider>
      {/* Se habilita con ENABLE_SPEED_INSIGHTS=true; muestreo con
          SPEED_INSIGHTS_SAMPLE_RATE (ver vite.config.ts). */}
      {__ENABLE_SPEED_INSIGHTS__ && <SpeedInsightsWithRoute />}
    </QueryClientProvider>
  );
}

export default App;
