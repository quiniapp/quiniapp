import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { BACKEND_ROUTES } from '../../../../routes/routes';
import { toast } from 'react-hot-toast';

interface SetUserDisabledParams {
  userId: string;
  disabled: boolean;
}

const setUserDisabled = async ({ userId, disabled }: SetUserDisabledParams): Promise<void> => {
  await apiClient.put(BACKEND_ROUTES.user.disabled(userId), { disabled });
};

export const useSetUserDisabled = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: setUserDisabled,
    onSuccess: (_data, { disabled }) => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      toast.success(disabled ? 'Usuario bloqueado' : 'Usuario desbloqueado');
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Error al actualizar el usuario');
    },
  });
};
