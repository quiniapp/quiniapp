import { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

interface PageHeaderProps {
  /** El título de la sección lo pinta el header de la app; acá solo se usa
   *  para subsecciones dentro de una misma pantalla. */
  title?: string;
  description?: string;
  actions?: ReactNode;
}

export const PageHeader = ({ title, description, actions }: PageHeaderProps) => {
  if (!title && !description && !actions) return null;

  return (
    <div className="flex flex-wrap items-end justify-between gap-3 pb-4">
      {(title || description) && (
        <div className="min-w-0">
          {title && <h2 className="text-lg font-semibold text-foreground sm:text-xl">{title}</h2>}
          {description && <p className="text-xs text-muted-foreground sm:text-sm">{description}</p>}
        </div>
      )}
      {/* En 320px las acciones bajan a su propia línea y ocupan el ancho. */}
      {actions && (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">
          {actions}
        </div>
      )}
    </div>
  );
};

export const EmptyState = ({ message }: { message: string }) => (
  <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground sm:p-8">
    {message}
  </div>
);

/**
 * Lo que se ve en lugar de una lista mientras carga: filas de relleno en vez del
 * recuadro "Cargando…", que tiene otro alto que la lista y además figuraba como
 * elemento LCP y fuente de saltos en Speed Insights.
 */
export const LoadingState = ({ rows = 4 }: { rows?: number }) => (
  <div aria-busy="true" aria-label="Cargando" className="flex flex-col gap-2">
    {Array.from({ length: rows }, (_, i) => (
      <Skeleton key={i} className="h-14 w-full" />
    ))}
  </div>
);

/**
 * Lo que se ve en lugar de una lista cuando su consulta falló: no es lo mismo
 * que "no hay nada". El motivo ya lo avisó el toast global.
 */
export const ErrorState = ({
  message = 'No se pudo cargar.',
  onRetry,
}: {
  message?: string;
  onRetry: () => void;
}) => (
  <div
    role="alert"
    className="flex flex-col items-center gap-3 rounded-md border border-dashed border-destructive/50 p-6 text-center text-sm text-destructive sm:p-8"
  >
    {message}
    <Button type="button" variant="outline" size="sm" onClick={onRetry}>
      Reintentar
    </Button>
  </div>
);
