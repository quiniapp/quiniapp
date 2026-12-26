import dayjs from 'dayjs';
import { toast } from 'react-hot-toast';
import { Printer } from 'lucide-react';
import { IPollaGroupAccountEntityFront } from '@helper/polla/types/game.type';
import { useAuth } from '@/providers/AuthContext';
import { useGroupAccounts, useMyGroupAccounts } from '@/hooks/fetchs/usePollaData';
import { flattenPages } from '@/hooks/useApi';
import { EmptyState, ErrorState, LoadingState } from '@/components/PageHeader';
import { InfiniteList } from '@/components/InfiniteList';
import { CardFields } from '@/components/CardFields';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useSingleFlight } from '@/hooks/useSingleFlight';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { printGroupLiquidationTicket } from '@/functions/current-account/groupLiquidationTicket';
import { fetchOrganizationName } from './fetchers';
import { fmtMoney } from './format';

/** `DD/MM al DD/MM/YYYY`. */
const periodOf = (account: IPollaGroupAccountEntityFront) =>
  `${dayjs(account.period_from).format('DD/MM')} al ${dayjs(account.date).format('DD/MM/YYYY')}`;

/**
 * Historial de liquidaciones de grupos por fecha (solo lectura; se pueden
 * reimprimir). `mine`: el del grupo del admin.
 */
export const GroupAccountHistory = ({ mine = false }: { mine?: boolean }) => {
  const { organizationId } = useAuth();
  const isMobile = useMediaQuery('(max-width: 767px)');
  const all = useGroupAccounts({}, !mine);
  const own = useMyGroupAccounts(mine);
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isFetching, isError, refetch } =
    mine ? own : all;
  const { rows, totalCount } = flattenPages(data?.pages);

  const [printing, runPrint] = useSingleFlight();
  const reprint = (account: IPollaGroupAccountEntityFront) =>
    void runPrint(async () => {
      try {
        await printGroupLiquidationTicket({
          account,
          orgName: await fetchOrganizationName(organizationId),
        });
      } catch {
        toast.error('No se pudo imprimir el ticket');
      }
    });

  if (isError && !data) return <ErrorState onRetry={() => void refetch()} />;

  if (rows.length === 0) {
    return isFetching ? (
      <LoadingState />
    ) : (
      <EmptyState message="Todavía no hay liquidaciones de grupo" />
    );
  }

  return (
    <InfiniteList
      totalCount={totalCount}
      loadedCount={rows.length}
      hasNextPage={Boolean(hasNextPage)}
      isFetchingNextPage={isFetchingNextPage}
      fetchNextPage={fetchNextPage}
    >
      {isMobile ? (
        <ul className="flex flex-col gap-2" aria-label="Liquidaciones de grupo">
          {rows.map((account) => (
            <li
              key={account.polla_group_account_id}
              className="flex flex-col gap-2 rounded-md border bg-card p-3 text-card-foreground"
            >
              <div>
                <p className="break-words font-medium">{account.group_name}</p>
                <p className="text-xs text-muted-foreground tabular-nums">{periodOf(account)}</p>
              </div>
              <CardFields
                fields={[
                  ['Deja pasadores', `$${fmtMoney(account.cashiers_subtotal)}`],
                  ['Gastos', `$${fmtMoney(account.expenses)}`],
                  ['Base', `$${fmtMoney(account.drag_base)}`],
                  ['% admin', `${Number(account.admin_percentage)}%`],
                  ['Comisión', `$${fmtMoney(account.admin_commission)}`],
                  ['Arrastra', `$${fmtMoney(account.drag)}`],
                  ['Pagado', `$${fmtMoney(account.paid)}`],
                  ['Total admin', `$${fmtMoney(account.total)}`, 'font-semibold'],
                ]}
              />
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-full"
                aria-label={`Imprimir la liquidación de ${account.group_name}`}
                disabled={printing}
                onClick={() => reprint(account)}
              >
                <Printer />
                Imprimir
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="overflow-x-auto rounded-md border bg-card text-card-foreground">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Grupo</TableHead>
                <TableHead>Período</TableHead>
                <TableHead className="text-right">Deja pasadores</TableHead>
                <TableHead className="text-right">Gastos</TableHead>
                <TableHead className="text-right">Base</TableHead>
                <TableHead className="text-right">% admin</TableHead>
                <TableHead className="text-right">Comisión</TableHead>
                <TableHead className="text-right">Arrastra</TableHead>
                <TableHead className="text-right">Pagado</TableHead>
                <TableHead className="text-right">Total admin</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((account) => (
                <TableRow key={account.polla_group_account_id}>
                  <TableCell className="font-medium">{account.group_name}</TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {periodOf(account)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    ${fmtMoney(account.cashiers_subtotal)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    ${fmtMoney(account.expenses)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    ${fmtMoney(account.drag_base)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {Number(account.admin_percentage)}%
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    ${fmtMoney(account.admin_commission)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    ${fmtMoney(account.drag)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    ${fmtMoney(account.paid)}
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    ${fmtMoney(account.total)}
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title="Imprimir"
                      aria-label={`Imprimir la liquidación de ${account.group_name}`}
                      disabled={printing}
                      onClick={() => reprint(account)}
                    >
                      <Printer />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </InfiniteList>
  );
};
