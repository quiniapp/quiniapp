import { memo, ReactNode } from 'react';
import { toast } from 'react-hot-toast';
import { Copy, Gift } from 'lucide-react';
import {
  IPollaBetListItem,
  POLLA_BET_GAME_STATUS_LABEL,
  POLLA_EDITION_STATUS,
  POLLA_NUMBERS_REQUIRED,
  POLLA_PAYMENT_STATUS,
  isPublicPollaBet,
  pollaBetGameStatus,
} from '@helper/polla/types/game.type';
import { BetNumbers } from '@/components/BetNumbers';
import { EmptyState, LoadingState } from '@/components/PageHeader';
import { InfiniteList } from '@/components/InfiniteList';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { betNumberClass, hitTitle } from '@/lib/betNumbers';
import { cn } from '@/lib/utils';
import { useIsDesktop } from '@/hooks/useMediaQuery';
import { cashierLabel, clientLabel, fmtDate, fmtDateTime } from './format';

const SLOTS = Array.from({ length: POLLA_NUMBERS_REQUIRED }, (_, i) => i);

/** Tickets elegidos para repetir sin cargo (Administrar, edición finalizada). */
export interface BetsSelection {
  canSelect: (row: IPollaBetListItem) => boolean;
  selected: Set<string>;
  onToggle: (betId: string, checked: boolean) => void;
}

interface BetsListProps {
  rows: IPollaBetListItem[];
  totalCount: number;
  isFetching: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => void;
  /**
   * Dónde está la cortesía de cada ticket que ya se repitió sin cargo (R33,
   * Administrar): "Cortesía en Edición X · ticket N".
   */
  courtesyLabels?: Record<string, string>;
  /** Acciones de cada jugada (Administrar). Sin esto no hay columna de acciones. */
  renderActions?: (row: IPollaBetListItem) => ReactNode;
  selection?: BetsSelection;
  /** Botón para copiar el número de ticket (pasador y superiores). */
  canCopyTicket?: boolean;
  /** Estado de la edición de cada jugada: con la edición terminada, "No ganó". */
  editionStatusOf?: (editionId: string) => POLLA_EDITION_STATUS | undefined;
}

const CopyTicketButton = ({ ticketNumber }: { ticketNumber: string }) => (
  <Button
    type="button"
    size="icon"
    variant="ghost"
    className="size-7 shrink-0"
    title="Copiar número de ticket"
    aria-label={`Copiar el ticket ${ticketNumber}`}
    onClick={async () => {
      try {
        await navigator.clipboard.writeText(ticketNumber);
        toast.success('Número de ticket copiado');
      } catch {
        toast.error('No se pudo copiar el número de ticket');
      }
    }}
  >
    <Copy className="size-3.5" />
  </Button>
);

/**
 * Fecha y hora de carga, estado de juego (Jugando / Ganadora / No ganó) y, a
 * quien lo cobra, si está en Debe (R10). Para todos los roles.
 */
const BetStatus = ({
  row,
  courtesyLabel,
  editionStatus,
}: {
  row: IPollaBetListItem;
  courtesyLabel?: string;
  editionStatus?: POLLA_EDITION_STATUS;
}) => {
  const game = pollaBetGameStatus(row, editionStatus);

  return (
    <span className="flex flex-wrap items-center gap-1">
      <span className="text-xs tabular-nums text-muted-foreground" title="Cargado">
        {fmtDateTime(row.created_at)}
      </span>
      {game === 'WON' && (
        <Badge variant="success">
          {POLLA_BET_GAME_STATUS_LABEL.WON} {fmtDate(row.hit_date)}
        </Badge>
      )}
      {game === 'PLAYING' && (
        <Badge variant="secondary">{POLLA_BET_GAME_STATUS_LABEL.PLAYING}</Badge>
      )}
      {game === 'LOST' && <Badge variant="outline">{POLLA_BET_GAME_STATUS_LABEL.LOST}</Badge>}
      {isPublicPollaBet(row) && row.is_mine && <Badge variant="outline">Mía</Badge>}
      {/* Solo llega a quien lo cobra (pasador y staff); el jugador no lo ve. */}
      {row.payment_status === POLLA_PAYMENT_STATUS.OWED && (
        <Badge variant="destructive">Debe</Badge>
      )}
      {row.is_free && <Badge variant="outline">Sin cargo</Badge>}
      {courtesyLabel && (
        <Badge
          variant="secondary"
          className="whitespace-normal text-left"
          title="Ya se repitió sin cargo: una sola cortesía por ticket"
        >
          <Gift className="mr-1 h-3 w-3 shrink-0" />
          {courtesyLabel}
        </Badge>
      )}
    </span>
  );
};

interface RowProps {
  row: IPollaBetListItem;
  /** `undefined` si la fila no se puede elegir. */
  selected?: boolean;
  onToggle?: (betId: string, checked: boolean) => void;
  courtesyLabel?: string;
  editionStatus?: POLLA_EDITION_STATUS;
  canCopyTicket: boolean;
  renderActions?: (row: IPollaBetListItem) => ReactNode;
}

const SelectBox = ({
  row,
  selected,
  onToggle,
  className,
}: Pick<RowProps, 'row' | 'selected' | 'onToggle'> & { className?: string }) =>
  selected !== undefined && onToggle ? (
    <Checkbox
      checked={selected}
      onCheckedChange={(checked) => onToggle(row.polla_bet_id, checked === true)}
      aria-label={`Elegir el ticket ${row.ticket_number}`}
      className={className}
    />
  ) : null;

/** Tarjeta de mobile. Memoizada: cargar otra página no re-renderiza las que ya estaban. */
const BetCard = memo(function BetCard({
  row,
  selected,
  onToggle,
  courtesyLabel,
  editionStatus,
  canCopyTicket,
  renderActions,
}: RowProps) {
  return (
    <li className="rounded-md border bg-card p-3 text-card-foreground">
      <div className="flex items-start justify-between gap-2">
        <SelectBox row={row} selected={selected} onToggle={onToggle} className="mt-1" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
            <span className="truncate">{row.ticket_number}</span>
            {canCopyTicket && <CopyTicketButton ticketNumber={row.ticket_number} />}
          </p>
          <p className="truncate text-sm">
            {row.group_name && <span className="text-muted-foreground">{row.group_name} · </span>}
            {cashierLabel(row)}
            {clientLabel(row) && <span className="font-semibold"> · {clientLabel(row)}</span>}
          </p>
        </div>
        <Badge variant="success" className="shrink-0 text-sm tabular-nums">
          {row.hits}
        </Badge>
      </div>

      <div className="mt-2">
        <BetNumbers numbers={row.numbers} hitDates={row.hit_dates} />
      </div>

      <div className="mt-2 flex items-center justify-between gap-2">
        <BetStatus row={row} courtesyLabel={courtesyLabel} editionStatus={editionStatus} />
        {renderActions && <div className="flex gap-1">{renderActions(row)}</div>}
      </div>
    </li>
  );
});

/** Fila de la planilla de desktop. Memoizada como `BetCard`. */
const BetRow = memo(function BetRow({
  row,
  selected,
  onToggle,
  courtesyLabel,
  editionStatus,
  canCopyTicket,
  renderActions,
  withSelection,
}: RowProps & { withSelection: boolean }) {
  return (
    <TableRow>
      {withSelection && (
        <TableCell>
          <SelectBox row={row} selected={selected} onToggle={onToggle} />
        </TableCell>
      )}
      <TableCell className="font-mono text-xs">
        <span className="flex items-center gap-1 whitespace-nowrap">
          {row.ticket_number}
          {canCopyTicket && <CopyTicketButton ticketNumber={row.ticket_number} />}
        </span>
      </TableCell>
      <TableCell>{row.group_name ?? ''}</TableCell>
      <TableCell>{cashierLabel(row)}</TableCell>
      <TableCell className="font-medium">{clientLabel(row)}</TableCell>
      <TableCell className="text-center">
        <Badge variant="success" className="tabular-nums">
          {row.hits}
        </Badge>
      </TableCell>
      {SLOTS.map((slot) => {
        const hitDate = row.hit_dates?.[slot] ?? null;
        return (
          <TableCell
            key={slot}
            title={hitTitle(hitDate)}
            className={cn(
              'border-l text-center font-mono text-sm tabular-nums',
              hitDate && betNumberClass(true)
            )}
          >
            {row.numbers[slot]}
          </TableCell>
        );
      })}
      <TableCell>
        <BetStatus row={row} courtesyLabel={courtesyLabel} editionStatus={editionStatus} />
      </TableCell>
      {renderActions && (
        <TableCell>
          <div className="flex justify-end gap-1">{renderActions(row)}</div>
        </TableCell>
      )}
    </TableRow>
  );
});

/**
 * Listado de jugadas de Jugadas y Administrar jugadas: tarjetas en mobile y
 * planilla en desktop, con scroll infinito. Las acciones y la selección solo
 * aparecen si la pantalla las pasa.
 *
 * Se monta solo la variante del viewport: antes se renderizaban las dos y CSS
 * ocultaba una, con el doble de nodos por página cargada.
 */
export const BetsList = ({
  rows,
  totalCount,
  isFetching,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  courtesyLabels = {},
  renderActions,
  selection,
  canCopyTicket = false,
  editionStatusOf,
}: BetsListProps) => {
  const isDesktop = useIsDesktop();

  if (rows.length === 0) {
    return isFetching ? <LoadingState /> : <EmptyState message="No hay jugadas para mostrar" />;
  }

  const rowProps = (row: IPollaBetListItem): RowProps => ({
    row,
    selected: selection?.canSelect(row) ? selection.selected.has(row.polla_bet_id) : undefined,
    onToggle: selection?.onToggle,
    courtesyLabel: courtesyLabels[row.polla_bet_id],
    editionStatus: row.edition_status ?? editionStatusOf?.(row.polla_edition_id),
    canCopyTicket,
    renderActions,
  });

  return (
    <InfiniteList
      totalCount={totalCount}
      loadedCount={rows.length}
      hasNextPage={hasNextPage}
      isFetchingNextPage={isFetchingNextPage}
      fetchNextPage={fetchNextPage}
    >
      {isDesktop ? (
        // Desktop: planilla con un casillero por número; los acertados en amarillo.
        <div className="rounded-md border bg-card text-card-foreground">
          <Table>
            <TableHeader>
              <TableRow>
                {selection && <TableHead className="w-8" />}
                <TableHead>Ticket</TableHead>
                <TableHead>Coord</TableHead>
                <TableHead>Pasador</TableHead>
                <TableHead>Cliente</TableHead>
                <TableHead className="text-center">Aciertos</TableHead>
                {SLOTS.map((slot) => (
                  <TableHead key={slot} className="w-10 text-center">
                    {slot + 1}
                  </TableHead>
                ))}
                <TableHead>Estado</TableHead>
                {renderActions && <TableHead className="text-right">Acciones</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <BetRow key={row.polla_bet_id} {...rowProps(row)} withSelection={!!selection} />
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        // Mobile: tarjetas. Una tabla de 16 columnas en 320px obliga a scrollear de
        // costado para leer una sola jugada.
        <ul className="flex flex-col gap-2">
          {rows.map((row) => (
            <BetCard key={row.polla_bet_id} {...rowProps(row)} />
          ))}
        </ul>
      )}
    </InfiniteList>
  );
};
