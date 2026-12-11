import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { fetchLatestCurrentAccount } from '@/hooks/fetchs/current-account/fetchLatestCurrentAccount';
import { currentAccountKey } from '@/hooks/fetchs/current-account/useGetCurrentAccount';
import { resolveCurrentAccountDate, type LatestDateState } from './resolveDate';

/**
 * Deja la fecha de la Cta Cte en la URL (`?date=`). Si no viene, la completa con
 * la última liquidación (o hoy). Devuelve la fecha de la URL; `null` mientras se resuelve.
 *
 * La última fecha llega junto con sus cuentas (`?date=latest`): se guardan en la caché de
 * la tabla, que arranca sin pedirlas de nuevo.
 */
export function useCurrentAccountDate(groupId: string | null, enabled = true): string | null {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const date = searchParams.get('date');
  const { isPending, isFetching, isError, data } = useQuery<string | null>({
    queryKey: ['currentAccountLatest', groupId ?? ''],
    queryFn: async () => {
      const latest = await fetchLatestCurrentAccount(groupId);
      if (latest.date && latest.rows) {
        queryClient.setQueryData(currentAccountKey(latest.date, groupId), latest.rows);
      }
      return latest.date;
    },
    enabled: enabled && !date,
    // Sin cache entre montajes: liquidar o actualizar crea una fecha nueva y una copia vieja
    // se escribiría en la URL antes del refetch.
    gcTime: 0,
    staleTime: 0,
    retry: 1,
  });

  // Mientras hay una búsqueda en curso (aunque haya un valor en caché de antes) se espera
  // la fecha fresca: si no, podría escribirse en la URL una última liquidación vieja.
  const latest: LatestDateState =
    isPending || isFetching
      ? { status: 'pending' }
      : isError
        ? { status: 'error' }
        : { status: 'success', date: data ?? null };
  const resolved = resolveCurrentAccountDate(date, latest, dayjs().format('YYYY-MM-DD'));

  useEffect(() => {
    if (!enabled || date || !resolved) return;
    const params = new URLSearchParams(searchParams);
    params.set('date', resolved);
    setSearchParams(params, { replace: true });
  }, [enabled, date, resolved, searchParams, setSearchParams]);

  return date ?? null;
}
