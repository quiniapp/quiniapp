import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { IUserEntityFront } from '@helper/types/user.type';
import { Lock, LockOpen } from 'lucide-react';

interface BlockUserModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: IUserEntityFront | undefined;
  onConfirm: (userId: string, disabled: boolean) => Promise<void>;
  isPending: boolean;
}

const BlockUserModal = ({ isOpen, onClose, user, onConfirm, isPending }: BlockUserModalProps) => {
  // Si el usuario está bloqueado, la acción es desbloquearlo.
  const unblock = !!user?.disabled;
  const Icon = unblock ? LockOpen : Lock;

  const handleConfirm = async () => {
    if (!user?.user_id) return;
    await onConfirm(user.user_id, !unblock);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Icon className="h-5 w-5" />
            {unblock ? 'Desbloquear usuario' : 'Bloquear usuario'}
          </DialogTitle>
          <DialogDescription>
            {unblock ? (
              <>
                ¿Desbloquear a <span className="font-semibold">{user?.name}</span>? Va a poder
                volver a entrar.
              </>
            ) : (
              <>
                ¿Bloquear a <span className="font-semibold">{user?.name}</span>? No va a poder
                entrar hasta que lo desbloquees. Si está conectado, se le cierra la sesión.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            Cancelar
          </Button>
          <Button
            variant={unblock ? 'default' : 'destructive'}
            onClick={handleConfirm}
            disabled={isPending}
          >
            {unblock ? 'Desbloquear' : 'Bloquear'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default BlockUserModal;
