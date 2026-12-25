import Box from '@/components/box';
import { FlexCol } from '@/components/flex';
import { Text } from '@/components/atoms/Text';
import { Caption } from '@/components/atoms/Caption';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import SkeletonList from '@/components/skeletons/skeleton-list';
import { Button } from '@/components/ui/button';
import { ICurrentAccountEntityFront } from '@helper/types/current_account.type';
import React, { Fragment, Suspense, useId, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { USER_TYPE } from '@helper/types/user.type';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

// TODO: Mejoras en liquidación de cuenta corriente
// 1. Agregar botón "Descargar" junto al botón "Liquidar" individual
//    - Ubicación: Al lado de cada botón "Liquidar" en la tabla (líneas 268-270 desktop, 143-150 mobile)
//    - Funcionalidad: Permitir descargar PDF individual sin liquidar
//    - Icon sugerido: Download de lucide-react
//
// 2. Orden de columnas en vista de impresión
//    - La vista de impresión debe mostrar las columnas en el mismo orden que la vista del cajero
//    - Verificar orden actual en CurrentAcoountByUserTable.tsx (vista cajero)
//    - Asegurar consistencia entre: vista admin, vista cajero, y PDF exportado

interface CurrentAccountTableProps {
  data: ICurrentAccountEntityFront[];
  isLoading: boolean;
  isPending: boolean;
}

const currency = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  maximumFractionDigits: 2,
});

const PAGE_SIZE = 30; // ⬅️ fácil de ajustar

type Amounts = Pick<ICurrentAccountEntityFront, (typeof DETAIL_ROWS)[number][0] | 'total'>;

const DETAIL_ROWS = [
  ['pass', 'Pase'],
  ['successes', 'Aciertos'],
  ['claims', 'Reclamos'],
  ['subtotal', 'Subtotal'],
  ['previous_balance', 'Saldo Ant.'],
  ['collections', 'Cobros'],
  ['paid', 'Pagos'],
  ['drag', 'Arrastre'],
  ['leave', 'Deje'],
] as const;

/** Tarjeta de celular: nombre y total a la vista, el resto de los montos al desplegar. */
const AmountsCard = ({
  title,
  amounts,
  children,
}: {
  title: string;
  amounts: Amounts;
  children?: React.ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const id = useId();

  return (
    <div className="rounded-xl border p-3 bg-background/30">
      <button
        type="button"
        className="flex w-full min-h-11 items-center gap-2 text-left"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="min-w-0 flex-1 break-words font-medium">{title}</span>
        <span className="shrink-0 text-right">
          <span className="block text-xs opacity-70">Total</span>
          <span className="font-semibold tabular-nums">{currency.format(amounts.total || 0)}</span>
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0', open && 'rotate-180')} />
      </button>
      <dl
        id={id}
        className={cn('mt-2 grid-cols-2 gap-x-4 gap-y-1 text-sm', open ? 'grid' : 'hidden')}
      >
        {DETAIL_ROWS.map(([key, label]) => (
          <Fragment key={key}>
            <dt className="opacity-70">{label}</dt>
            <dd className="text-right tabular-nums">{currency.format(amounts[key] || 0)}</dd>
          </Fragment>
        ))}
      </dl>
      {children}
    </div>
  );
};

const CurrentAccountTable = ({ data = [], isLoading, isPending }: CurrentAccountTableProps) => {
  const { role } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [currentAccount, setCurrentAccount] = useState<ICurrentAccountEntityFront | undefined>();
  const [page, setPage] = useState(1);

  const handleClick = (ca: ICurrentAccountEntityFront) => {
    setIsOpen(true);
    setCurrentAccount(ca);
  };

  const totals = useMemo(() => {
    return data?.reduce(
      (acc, it) => ({
        pass: acc.pass + (it.pass || 0),
        successes: acc.successes + (it.successes || 0),
        claims: acc.claims + (it.claims || 0),
        subtotal: acc.subtotal + (it.subtotal || 0),
        previous_balance: acc.previous_balance + (it.previous_balance || 0),
        collections: acc.collections + (it.collections || 0),
        paid: acc.paid + (it.paid || 0),
        total: acc.total + (it.total || 0),
        drag: acc.drag + (it.drag || 0),
        leave: acc.leave + (it.leave || 0),
      }),
      {
        pass: 0,
        successes: 0,
        claims: 0,
        subtotal: 0,
        previous_balance: 0,
        collections: 0,
        paid: 0,
        total: 0,
        drag: 0,
        leave: 0,
      }
    );
  }, [data]);

  const paginated = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return data.slice(start, start + PAGE_SIZE);
  }, [data, page]);

  const totalPages = Math.max(1, Math.ceil((data?.length || 0) / PAGE_SIZE));
  return (
    <Box className="p-2 sm:p-3">
      {/* --------- MOBILE CARDS (<768) --------- */}
      <div className="md:hidden space-y-2">
        {isLoading || isPending ? (
          <SkeletonList />
        ) : data.length === 0 ? (
          <div className="text-center py-8 rounded-md border border-dashed">
            <Text size="lg" weight="semibold">
              No se encontraron Datos
            </Text>
            <Caption size="sm" color="muted" className="font-light">
              Por favor realice una nueva búsqueda
            </Caption>
          </div>
        ) : (
          <>
            <AmountsCard title="Total General" amounts={totals} />
            {paginated.map((account) => (
              <AmountsCard
                key={account.current_account_id}
                title={`#${account.user_number} ${account.user_name}`}
                amounts={account}
              >
                {role !== USER_TYPE.ADMIN && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full mt-2 min-h-11"
                    onClick={() => handleClick(account)}
                  >
                    Liquidar
                  </Button>
                )}
              </AmountsCard>
            ))}
          </>
        )}

        {/* paginación mobile */}
        {data.length > PAGE_SIZE && (
          <div className="flex items-center justify-between pt-2">
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              disabled={page === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Anterior
            </Button>
            <span className="text-xs opacity-70">
              Página {page} de {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              disabled={page === totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Siguiente
            </Button>
          </div>
        )}
      </div>

      {/* --------- DESKTOP TABLE (≥768) --------- */}
      <div className="hidden md:block">
        {/* contenedor con scroll horizontal y header sticky */}
        <div className="w-full overflow-x-auto rounded-2xl border">
          <Table className="overflow-hidden rounded-[16px_16px_0_0]">
            <TableHeader className="border sticky top-0 z-10 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
              <TableRow>
                {role !== USER_TYPE.ADMIN && (
                  <TableHead className="whitespace-nowrap">Liquidar</TableHead>
                )}
                <TableHead className="whitespace-nowrap">Número</TableHead>
                <TableHead className="whitespace-nowrap">Nombre</TableHead>
                <TableHead className="text-right whitespace-nowrap">Pase</TableHead>
                <TableHead className="text-right whitespace-nowrap">Aciertos</TableHead>
                <TableHead className="text-right whitespace-nowrap">Reclamos</TableHead>
                <TableHead className="text-right whitespace-nowrap">Subtotal</TableHead>
                <TableHead className="text-right whitespace-nowrap">Saldo Anterior</TableHead>
                <TableHead className="text-right whitespace-nowrap">Cobros</TableHead>
                <TableHead className="text-right whitespace-nowrap">Pagos</TableHead>
                <TableHead className="text-right whitespace-nowrap">Total</TableHead>
                <TableHead className="text-right whitespace-nowrap">Arrastre</TableHead>
                <TableHead className="text-right whitespace-nowrap">Deje</TableHead>
                <TableHead className="whitespace-nowrap">Grupo</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody className="border">
              {isLoading || isPending ? (
                <TableRow>
                  <TableCell colSpan={14}>
                    <SkeletonList />
                  </TableCell>
                </TableRow>
              ) : data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={14} className="text-center">
                    <FlexCol className="w-full items-center justify-center gap-3 py-8">
                      <Text size="lg" weight="semibold">
                        No se encontraron Datos
                      </Text>
                      <Caption size="sm" color="muted" className="font-light">
                        Por favor realice una nueva búsqueda
                      </Caption>
                    </FlexCol>
                  </TableCell>
                </TableRow>
              ) : (
                paginated.map((account) => (
                  <TableRow key={account.current_account_id}>
                    {role !== USER_TYPE.ADMIN && (
                      <TableCell>
                        <Button variant="outline" size="sm" onClick={() => handleClick(account)}>
                          Liquidar
                        </Button>
                      </TableCell>
                    )}
                    <TableCell>{account.user_number}</TableCell>
                    <TableCell className="max-w-[220px] truncate">{account.user_name}</TableCell>

                    <TableCell className="text-right">
                      {currency.format(account.pass || 0)}
                    </TableCell>
                    <TableCell className="text-right">
                      {currency.format(account.successes || 0)}
                    </TableCell>
                    <TableCell className="text-right">
                      {currency.format(account.claims || 0)}
                    </TableCell>
                    <TableCell className="text-right">
                      {currency.format(account.subtotal || 0)}
                    </TableCell>
                    <TableCell className="text-right">
                      {currency.format(account.previous_balance || 0)}
                    </TableCell>
                    <TableCell className="text-right">
                      {currency.format(account.collections || 0)}
                    </TableCell>
                    <TableCell className="text-right">
                      {currency.format(account.paid || 0)}
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {currency.format(account.total || 0)}
                    </TableCell>
                    <TableCell className="text-right">
                      {currency.format(account.drag || 0)}
                    </TableCell>
                    <TableCell className="text-right">
                      {currency.format(account.leave || 0)}
                    </TableCell>
                    <TableCell />
                  </TableRow>
                ))
              )}
            </TableBody>

            <TableFooter className="border">
              <TableRow>
                <TableCell colSpan={3}>Total General</TableCell>
                <TableCell className="text-right">{currency.format(totals.pass)}</TableCell>
                <TableCell className="text-right">{currency.format(totals.successes)}</TableCell>
                <TableCell className="text-right">{currency.format(totals.claims)}</TableCell>
                <TableCell className="text-right">{currency.format(totals.subtotal)}</TableCell>
                <TableCell className="text-right">
                  {currency.format(totals.previous_balance)}
                </TableCell>
                <TableCell className="text-right">{currency.format(totals.collections)}</TableCell>
                <TableCell className="text-right">{currency.format(totals.paid)}</TableCell>
                <TableCell className="text-right font-medium">
                  {currency.format(totals.total)}
                </TableCell>
                <TableCell className="text-right">{currency.format(totals.drag)}</TableCell>
                <TableCell className="text-right">{currency.format(totals.leave)}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>

        {/* paginación desktop */}
        {data.length > PAGE_SIZE && (
          <div className="flex items-center justify-between pt-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Anterior
            </Button>
            <span className="text-sm opacity-70">
              Página {page} de {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page === totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Siguiente
            </Button>
          </div>
        )}
      </div>

      <Suspense fallback={<div>Cargando...</div>}>
        <UserCurrentAccountModal
          isOpen={isOpen}
          onClose={() => setIsOpen(false)}
          currentAccount={currentAccount}
        />
      </Suspense>
    </Box>
  );
};

export default CurrentAccountTable;

const UserCurrentAccountModal = React.lazy(
  () => import('../../../components/modals/UserCurrentAccountModal')
);
