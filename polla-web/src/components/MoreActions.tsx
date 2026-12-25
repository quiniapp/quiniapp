import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Acciones secundarias de una cabecera. Por debajo de 768px quedan detrás del
 * botón "Más acciones"; desde ahí se ven siempre y el contenedor no ocupa lugar.
 */
const MoreActions = ({ children }: { children: React.ReactNode }) => {
  const [open, setOpen] = useState(false);
  const id = useId();

  return (
    <div className="flex flex-col gap-2 md:contents">
      <Button
        type="button"
        variant="ghost"
        className="min-h-11 w-full md:hidden"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        Más acciones
        <ChevronDown className={cn('h-4 w-4', open && 'rotate-180')} />
      </Button>
      <div id={id} className={cn(open ? 'flex flex-col gap-2' : 'hidden', 'md:contents')}>
        {children}
      </div>
    </div>
  );
};

export default MoreActions;
