import { QueryCache, QueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { queryErrorMessage } from './queryErrors';

/**
 * Cliente de TanStack Query de la app. Vive en su módulo (no en `App.tsx`) para
 * que la precarga del arranque (`startAuthBoot`) llene la misma caché antes del
 * primer render.
 */
export const queryClient = new QueryClient({
  // Toda consulta que falla (después del reintento) avisa con el motivo. El
  // id evita apilar el mismo aviso cuando fallan varias a la vez. Las
  // mutaciones avisan solas (`useApiMutation`).
  queryCache: new QueryCache({
    onError: (error) => {
      const message = queryErrorMessage(error);
      if (message) toast.error(message, { id: message });
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});
