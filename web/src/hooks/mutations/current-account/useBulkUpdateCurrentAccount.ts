import {
  QueryClient,
  UseMutationOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { BACKEND_ROUTES } from '../../../../routes/routes';
import { fetchWithAuth } from '@/lib/fetchWithAuth';
import {
  UNCONFIRMED_SAVE_MESSAGE,
  bulkFailedMessage,
  editPayloadObject,
} from '@/lib/liquidationInputs';

type BulkVars = {
  updateCurrentAccount: Map<string, editPayloadObject>;
  date: string; // YYYY-MM-DD, como viene en la cuenta
  leave?: boolean;
  leaveInSubtotal?: boolean;
};

type BulkResult = {
  updated: unknown[];
  failed: Array<{ id: string; error: string }>;
};

async function bulkUpdateCurrentAccount({
  updateCurrentAccount,
  date,
  leave,
  leaveInSubtotal,
}: BulkVars): Promise<BulkResult> {
  const url = `${BACKEND_ROUTES.current_account.bulk}?date=${encodeURIComponent(date)}${leave ? '&leave=true' : ''}${leaveInSubtotal ? '&leave_in_subtotal=true' : ''}`;
  const body = {
    updateCurrentAccount: Object.fromEntries(updateCurrentAccount), // { [id]: {claims, paid, collections} }
  };
  const res = await fetchWithAuth(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  // La API responde { data: { result: { updated, failed } } }: 200, o 207 si falló alguna cuenta
  const json = await res.json().catch(() => null);
  const result = json?.data?.result;
  // Sin `result` no se sabe qué pasó: es un error, no un éxito sin fallos
  if (!res.ok || !Array.isArray(result?.updated) || !Array.isArray(result?.failed)) {
    throw new Error(`Error updating current-account (${res.status}): ${JSON.stringify(json)}`);
  }
  return result;
}

/** Los avisos van acá y no en el diálogo: salen aunque se haya ido de la pantalla. */
export const bulkUpdateOptions = (
  queryClient: QueryClient
): UseMutationOptions<BulkResult, Error, BulkVars> => ({
  mutationKey: ['bulkUpdateCurrentAccount'],
  mutationFn: bulkUpdateCurrentAccount,
  // Sin conexión falla en el momento; por defecto quedaría en pausa y se enviaría solo al volver
  networkMode: 'always',
  onSuccess: ({ failed }) => {
    if (failed.length > 0) toast.error(bulkFailedMessage(failed.length));
    else toast.success('Calculado correctamente');
  },
  onError: () => {
    toast.error(UNCONFIRMED_SAVE_MESSAGE);
  },
  // También con error: el servidor pudo haber guardado
  onSettled: () => {
    queryClient.invalidateQueries({ queryKey: ['getCurrentAccount'] });
  },
});

export const useBulkUpdateCurrentAccount = () => useMutation(bulkUpdateOptions(useQueryClient()));
