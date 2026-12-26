import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogBody,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useId } from 'react';

interface BasicModalProps {
  isOpen: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  className?: string;
  isCloseButton?: boolean;
  children?: React.ReactNode;
  /** En celular el modal ocupa toda la pantalla. */
  mobileFull?: boolean;
  /** Botones fijos abajo, fuera del scroll. */
  footer?: React.ReactNode;
}

const Modal = ({
  isOpen,
  title,
  description,
  onClose,
  children,
  className,
  isCloseButton = false,
  mobileFull = false,
  footer,
}: BasicModalProps) => {
  const descId = useId();
  // Con pie o pantalla completa, solo el contenido scrollea
  const fixedParts = mobileFull || !!footer;
  return (
    <Dialog open={isOpen} onOpenChange={(open: boolean) => !open && onClose()}>
      <DialogContent
        mobileFull={mobileFull}
        className={cn(fixedParts && 'flex flex-col overflow-hidden', className)}
        aria-describedby={description ? descId : undefined}
      >
        <DialogHeader className={cn(fixedParts && 'shrink-0 max-md:w-full max-md:pr-8')}>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription id={descId}>{description}</DialogDescription>}
        </DialogHeader>

        {fixedParts ? (
          // w-full: algunos modales usan items-center y el cuerpo quedaría angosto
          <DialogBody className="w-full py-4">{children}</DialogBody>
        ) : (
          <div className="py-4">{children}</div>
        )}

        {footer && <div className="w-full shrink-0 border-t pt-3">{footer}</div>}

        {isCloseButton && (
          <DialogFooter className={cn(fixedParts && 'w-full shrink-0')}>
            <DialogClose asChild>
              <button className="px-4 py-2 rounded" onClick={onClose}>
                Cerrar
              </button>
            </DialogClose>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default Modal;
