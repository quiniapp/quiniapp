import { Fragment, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Las columnas de una fila de tabla, como pares etiqueta y valor de una tarjeta (celular). */
export const CardFields = ({
  fields,
}: {
  fields: (readonly [label: string, value: ReactNode, className?: string])[];
}) => (
  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
    {fields.map(([label, value, className]) => (
      <Fragment key={label}>
        <dt className="text-muted-foreground">{label}</dt>
        <dd className={cn('text-right tabular-nums', className)}>{value}</dd>
      </Fragment>
    ))}
  </dl>
);
