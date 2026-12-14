import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

import { IBetEntityFront } from '@helper/types/bet.type';
import toast from 'react-hot-toast';
import { Copy, Check, Loader2 } from 'lucide-react';
import { useState, useMemo, useEffect, memo, useCallback } from 'react';
import { cn } from '@/lib/utils';
import { useSearchParams } from 'react-router-dom';
import { useInfiniteBets } from '@/hooks/fetchs/plays/useInfiniteBets';
import { betTypeAndPlaceLabel } from '@helper/functions/betTypeDictionary';
import { formatBetNumber } from '@helper/functions/formatBetNumber';
import { useInfiniteScroll } from '@/hooks/useInfiniteScroll';
import { Skeleton } from '@/components/ui/skeleton';
import { useIsMobile } from '@/hooks/use-mobile';

type Props = {
  onTotalsUpdate?: (totalAmount?: number, totalPrize?: number) => void;
};

const currency = (n?: number | string) =>
  typeof n === 'number'
    ? n.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 })
    : (n ?? '');

const PlaysAndHitsTable: React.FC<Props> = ({ onTotalsUpdate }) => {
  const [searchParams] = useSearchParams();
  // Una sola variante en el DOM: antes se renderizaban la tabla y las tarjetas y CSS ocultaba
  // una, con el doble de nodos por página cargada (INP mobile).
  const isMobile = useIsMobile();
  const schedule_id = searchParams.get('schedule_id');
  const date = searchParams.get('date');
  const lottery_id = searchParams.get('lottery_id');
  const cashier_id = searchParams.get('cashier_id');
  const grouped = searchParams.get('grouped');
  const winners = searchParams.get('winners');
  const quatern = searchParams.get('quatern');
  const tern = searchParams.get('tern');
  const group_id = searchParams.get('group_id');
  const min_amount_param = searchParams.get('min_amount');
  const min_amount = min_amount_param ? Math.max(0, parseFloat(min_amount_param) || 0) : undefined;

  // Fallback a hoy para que la query nunca quede disabled durante la transición
  // cuando el sidebar navega a /plays-and-hits sin params y el header aún no re-seteó el date
  const effectiveDate = date || new Date().toISOString().split('T')[0];

  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading } = useInfiniteBets({
    schedule_id,
    date: effectiveDate,
    cashier_id,
    lottery_id,
    grouped,
    quatern,
    tern,
    winners,
    limit: 50,
    group_id,
    min_amount,
  });

  const bets = useMemo(() => {
    return data?.pages.flatMap((p) => p.data) ?? [];
  }, [data]);

  const toFinite = (v: unknown, def = 0) => {
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
    return Number.isFinite(n) ? n : def;
  };

  // Contenedor scrolleable — useState (no useRef) para que el re-render
  // dispare la creación del IntersectionObserver con el elemento correcto
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);

  // Hook centralizado de infinite scroll - carga cuando faltan 15 filas para el final
  const { setTriggerRef, triggerIndex } = useInfiniteScroll({
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    root: scrollRoot,
    offsetFromEnd: 30,
    totalItems: bets.length,
  });

  // Actualizar totales cuando cambian los datos (grouped o individual)
  useEffect(() => {
    const agg = data?.pages?.[0]?.aggregates;
    onTotalsUpdate?.(toFinite(agg?.totalAmount, 0), toFinite(agg?.totalPrize, 0));
  }, [data, onTotalsUpdate]);

  // Mientras carga se muestra la misma tabla con filas de relleno, no un spinner
  // centrado: así el encabezado no se mueve y las filas entran en su lugar (CLS).
  return (
    // 👇 Este es el root del scroll + el ref usado en el IO
    <div
      ref={setScrollRoot}
      className="flex-1 min-h-40 max-h-full overflow-y-auto overflow-x-hidden w-full"
      aria-busy={isLoading}
    >
      {/* ===== DESKTOP/TABLET ===== */}
      {!isMobile && (
        <div className="overflow-x-auto w-full">
          <Table className="w-full min-w-[900px]">
            <TableCaption className={!isLoading && !bets?.length ? '' : 'hidden'}>
              No se encontraron jugadas
            </TableCaption>

            <TableHeader className="sticky top-0 bg-background z-10">
              <TableRow className="bg-[#06081322] h-11">
                <TableHead className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base">
                  Jugada
                </TableHead>
                <TableHead className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base">
                  Monto
                </TableHead>
                <TableHead className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base">
                  Tipo
                </TableHead>
                <TableHead className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base">
                  Turno
                </TableHead>
                <TableHead className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base">
                  Quiniela
                </TableHead>
                <TableHead className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base">
                  Aciertos
                </TableHead>
                <TableHead className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base">
                  $ Aciertos
                </TableHead>
                <TableHead className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base font-semibold">
                  Ticket
                </TableHead>
                <TableHead className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base">
                  Usuario
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <SkeletonRowsDesktop />}
              {bets?.map((bet: IBetEntityFront, index: number) => (
                <BetRowDesktop
                  key={bet?.bet_id ?? `row-${index}`}
                  bet={bet}
                  triggerRef={index === triggerIndex ? setTriggerRef : undefined}
                />
              ))}

              {isFetchingNextPage && (
                <TableRow>
                  <TableCell colSpan={9} className="text-center p-4">
                    <div className="flex items-center justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-primary mr-2" />
                      <span className="text-sm text-muted-foreground">Cargando más jugadas...</span>
                    </div>
                  </TableCell>
                </TableRow>
              )}

              {!hasNextPage && bets.length > 0 && (
                <TableRow>
                  <TableCell colSpan={9} className="text-center p-4">
                    <span className="text-sm text-muted-foreground">
                      No hay más jugadas ({bets.length} total)
                    </span>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {/* ===== MOBILE ===== */}
      {isMobile && (
        <div className="space-y-3 p-2">
          {isLoading && <SkeletonCardsMobile />}
          {!isLoading && (!bets || bets.length === 0) && (
            <p className="text-center text-sm text-muted-foreground">No se encontraron jugadas</p>
          )}

          {bets?.map((bet, index) => (
            <BetRowMobile
              key={bet?.bet_id ?? `row-mobile-${index}`}
              bet={bet}
              triggerRef={index === triggerIndex ? setTriggerRef : undefined}
            />
          ))}

          {isFetchingNextPage && (
            <div className="flex items-center justify-center p-4">
              <Loader2 className="w-5 h-5 animate-spin text-primary mr-2" />
              <span className="text-sm text-muted-foreground">Cargando más jugadas...</span>
            </div>
          )}

          {!hasNextPage && bets.length > 0 && (
            <div className="flex items-center justify-center p-4">
              <span className="text-sm text-muted-foreground">
                No hay más jugadas ({bets.length} total)
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const SKELETON_ROWS = Array.from({ length: 10 }, (_, i) => i);
const SKELETON_CARDS = Array.from({ length: 3 }, (_, i) => i);

/** Filas de relleno con el alto de una fila real, mientras carga la primera página. */
const SkeletonRowsDesktop = memo(function SkeletonRowsDesktop() {
  return SKELETON_ROWS.map((i) => (
    <TableRow key={i} className="h-[49px]">
      <TableCell colSpan={9} className="px-2 sm:px-3">
        <Skeleton className="h-4 w-full" />
      </TableCell>
    </TableRow>
  ));
});

/** Tarjetas de relleno con el alto aproximado de `BetRowMobile`. */
const SkeletonCardsMobile = memo(function SkeletonCardsMobile() {
  return SKELETON_CARDS.map((i) => <Skeleton key={i} className="h-[236px] rounded-xl" />);
});

/** Subcomponente para fila label → valor */
const Field = memo<{
  label: string;
  value?: string;
}>(function Field({ label, value = '-' }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs font-medium text-blue-200/80 uppercase tracking-wide">{label}</span>
      <span className="text-sm font-semibold text-white truncate">{value}</span>
    </div>
  );
});
/** Componente para copiar número de ticket */
const CopyableTicket = memo<{
  ticketNumber?: string;
  isMobile?: boolean;
}>(function CopyableTicket({ ticketNumber, isMobile = false }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(async () => {
    if (!ticketNumber) return;

    try {
      await navigator.clipboard.writeText(ticketNumber);
      setCopied(true);
      toast.success('Número de ticket copiado', {
        duration: 2000,
        position: 'top-center',
      });

      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      toast.error('Error al copiar el ticket');
    }
  }, [ticketNumber]);

  if (isMobile) {
    return (
      <button
        onClick={handleCopy}
        className={cn(
          'w-full flex items-center justify-between gap-2 px-4 py-3 rounded-lg transition-all',
          'bg-primary/10 hover:bg-primary/20 border border-primary/30',
          'active:scale-95'
        )}
      >
        <span className="text-base font-bold text-primary">{ticketNumber || '-'}</span>
        {copied ? (
          <Check className="w-5 h-5 text-green-500" />
        ) : (
          <Copy className="w-5 h-5 text-primary" />
        )}
      </button>
    );
  }

  return (
    <button
      onClick={handleCopy}
      className={cn(
        'group flex items-center gap-2 px-2 py-1 rounded transition-all',
        'hover:bg-primary/20 active:scale-95',
        'text-sm md:text-base lg:text-lg font-bold'
      )}
    >
      <span className="text-primary">{ticketNumber || '-'}</span>
      {copied ? (
        <Check className="w-4 h-4 text-green-500" />
      ) : (
        <Copy className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" />
      )}
    </button>
  );
});

/** Fila desktop memoizada */
const BetRowDesktop = memo<{
  bet: IBetEntityFront;
  triggerRef?: (node: HTMLTableRowElement | null) => void;
}>(
  function BetRowDesktop({ bet, triggerRef }) {
    return (
      <TableRow ref={triggerRef}>
        <TableCell className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base lg:text-lg font-semibold">
          {formatBetNumber(bet.number, bet.bet_type)}
          {`${bet?.with ? ` - ${bet.with}` : ''}`}
        </TableCell>
        <TableCell className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base lg:text-lg">
          {currency(bet.amount)}
        </TableCell>
        <TableCell className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base lg:text-lg">
          {betTypeAndPlaceLabel(bet.bet_type, bet.place, bet.position)}
        </TableCell>
        <TableCell className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base lg:text-lg">
          {bet.schedule?.name}
        </TableCell>
        <TableCell className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base lg:text-lg">
          {bet.lottery?.name}
        </TableCell>
        <TableCell className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base lg:text-lg">
          {bet.hits}
        </TableCell>
        <TableCell className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base lg:text-lg">
          {currency(bet.prize)}
        </TableCell>
        <TableCell className="px-2 sm:px-3">
          <CopyableTicket ticketNumber={bet.ticket_number} />
        </TableCell>
        <TableCell className="px-2 sm:px-3 whitespace-nowrap text-sm md:text-base lg:text-lg max-w-[150px] truncate">
          {bet.cashier_name}
        </TableCell>
      </TableRow>
    );
  },
  (prev, next) => {
    // Sin bet_id estable, siempre re-renderizar (evita datos stale en modo agrupado)
    if (!prev.bet.bet_id || !next.bet.bet_id) return false;
    return prev.bet.bet_id === next.bet.bet_id && prev.triggerRef === next.triggerRef;
  }
);

/** Fila mobile memoizada */
const BetRowMobile = memo<{
  bet: IBetEntityFront;
  triggerRef?: (node: HTMLDivElement | null) => void;
}>(
  function BetRowMobile({ bet, triggerRef }) {
    return (
      <div
        ref={triggerRef}
        // content-visibility: el navegador no pinta las tarjetas fuera de pantalla; el alto
        // reservado (236px, el de SkeletonCardsMobile) mantiene estable la barra de scroll.
        className="rounded-xl border border-white/10 bg-[#0d1124] p-4 text-white shadow-sm [content-visibility:auto] [contain-intrinsic-size:auto_236px]"
      >
        <div className="flex justify-between items-start mb-3 pb-3 border-b border-white/10">
          <div>
            <span className="text-xs font-medium text-blue-200/80 uppercase tracking-wide">
              Jugada
            </span>
            <p className="text-lg font-bold text-white">
              {formatBetNumber(bet.number, bet.bet_type)}
              {`${bet?.with ? ` - ${bet.with}` : ''}`}
            </p>
          </div>
          <div className="text-right">
            <span className="text-xs font-medium text-blue-200/80 uppercase tracking-wide">
              Monto
            </span>
            <p className="text-lg font-bold text-primary">{currency(bet.amount)}</p>
          </div>
        </div>

        {/* Grid de información */}
        <div className="grid grid-cols-3 gap-x-4 gap-y-3 mb-3">
          <Field label="Tipo" value={betTypeAndPlaceLabel(bet.bet_type, bet.place, bet.position)} />
          <Field label="Aciertos" value={String(bet.hits ?? 0)} />
          <Field label="Turno" value={bet.schedule?.name} />
          <Field label="Quiniela" value={bet.lottery?.name} />
          <Field label="Premio" value={currency(bet.prize)} />
          <Field label="Usuario" value={bet.cashier_name} />
        </div>

        {/* Ticket destacado y clickeable */}
        <div className="mt-3 pt-3 border-t border-white/10">
          <span className="text-xs font-medium text-blue-200/80 uppercase tracking-wide block mb-2">
            Número de Ticket
          </span>
          <CopyableTicket ticketNumber={bet.ticket_number} isMobile />
        </div>
      </div>
    );
  },
  (prev, next) => {
    // Sin bet_id estable, siempre re-renderizar (evita datos stale en modo agrupado)
    if (!prev.bet.bet_id || !next.bet.bet_id) return false;
    return prev.bet.bet_id === next.bet.bet_id && prev.triggerRef === next.triggerRef;
  }
);

export default PlaysAndHitsTable;
