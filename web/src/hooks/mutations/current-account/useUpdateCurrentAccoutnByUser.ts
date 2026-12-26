import {
  QueryClient,
  UseMutationOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { BACKEND_ROUTES } from '../../../../routes/routes.ts';
import { IUpdateCurrentAccountEntity } from '@helper/request/current_account.request.ts';
import { fetchWithAuth } from '@/lib/fetchWithAuth';
import { UNCONFIRMED_SAVE_MESSAGE } from '@/lib/liquidationInputs';

type UpdateVars = {
  date: string;
  current_account_id: string;
  updateCurrentAccount: IUpdateCurrentAccountEntity;
  leave?: boolean;
  leaveInSubtotal?: boolean;
};

const updateCurrentAccountByUser = async ({
  date,
  current_account_id,
  updateCurrentAccount,
  leave,
  leaveInSubtotal,
}: UpdateVars): Promise<void> => {
  if (!date || !current_account_id) {
    throw new Error('Faltan parámetros: "date" y "user_id" son requeridos.');
  }

  const url = `${BACKEND_ROUTES.current_account.id(current_account_id)}?date=${encodeURIComponent(date)}${leave ? '&leave=true' : ''}${leaveInSubtotal ? '&leave_in_subtotal=true' : ''}`;

  const res = await fetchWithAuth(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ updateCurrentAccount }),
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Error updating current-account: ${errorText}`);
  }
};

export const updateByUserOptions = (
  queryClient: QueryClient
): UseMutationOptions<void, Error, UpdateVars> => ({
  mutationKey: ['updateCurrentAccountByUser'],
  mutationFn: updateCurrentAccountByUser,
  // Sin conexión falla en el momento; por defecto quedaría en pausa y se enviaría solo al volver
  networkMode: 'always',
  onError: () => {
    toast.error(UNCONFIRMED_SAVE_MESSAGE);
  },
  // También con error: el servidor pudo haber guardado
  onSettled: () => {
    queryClient.invalidateQueries({ queryKey: ['getCurrentAccount'] });
  },
});

export const useUpdateCurrentAcoountByUser = () =>
  useMutation(updateByUserOptions(useQueryClient()));
