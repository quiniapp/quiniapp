import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ReactNode } from 'react';

interface IconButtonProps {
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link' | 'success';
  className?: string;
  type?: 'button' | 'submit' | 'reset';
  /** Id del formulario que envía, para un botón que queda fuera de él. */
  form?: string;
}

export const IconButton = ({
  label,
  icon,
  onClick,
  disabled,
  variant = 'default',
  className,
  type = 'button',
  form,
}: IconButtonProps) => {
  return (
    <Button
      type={type}
      form={form}
      variant={variant}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'w-full sm:w-auto h-7 sm:h-10 lg:h-auto flex items-center gap-1 lg:gap-2 justify-center px-2 py-0.5 lg:px-4 lg:py-2 cursor-pointer 2xl:px-6 2xl:py-4',
        className
      )}
    >
      {icon && <span className="hidden md:inline flex-shrink-0">{icon}</span>}
      <span className="truncate text-xs md:text-sm lg:text-base 2xl:text-lg text-nowrap">
        {label}
      </span>
    </Button>
  );
};
