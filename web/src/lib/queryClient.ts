import { QueryClient } from '@tanstack/react-query';

/**
 * Cliente de TanStack Query de la app. Vive acá (y no en pages/App.tsx) para que
 * la precarga del arranque pueda usarlo sin un import circular con las rutas.
 */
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
