import { BACKEND_ROUTES } from '../../../../routes/routes.ts';
import { ICurrentAccountEntityFront } from '@helper/types/current_account.type.ts';
import { fetchWithAuth } from '@/lib/fetchWithAuth';
import { CURRENT_ACCOUNT_LATEST } from './useGetCurrentAccount';

export type LatestCurrentAccount = {
  /** Última fecha con cuenta corriente; `null` si no hay ninguna. */
  date: string | null;
  /** Cuentas de esa fecha. Falta si la API todavía no conoce `date=latest`. */
  rows?: ICurrentAccountEntityFront[];
};

const JSON_HEADERS = { 'Content-Type': 'application/json' };

/** GET /current-account/latest-date: solo la fecha. */
async function fetchLatestDate(): Promise<string | null> {
  const res = await fetchWithAuth(BACKEND_ROUTES.current_account.latest_date, {
    headers: JSON_HEADERS,
  });
  if (!res.ok) throw new Error('Error fetching latest current account date');
  const json: { data?: { date?: string | null } } = await res.json();
  return json?.data?.date ?? null;
}

/**
 * Última fecha de la Cta Cte y sus cuentas en un solo viaje (`?date=latest`). Si la API
 * todavía no lo soporta (Railway y Vercel despliegan por separado), la fecha sale de
 * /latest-date y las cuentas se piden aparte, como antes.
 */
export async function fetchLatestCurrentAccount(
  group_id?: string | null
): Promise<LatestCurrentAccount> {
  const params = new URLSearchParams({ date: CURRENT_ACCOUNT_LATEST });
  if (group_id) params.set('group_id', group_id);

  const res = await fetchWithAuth(`${BACKEND_ROUTES.current_account.base}?${params.toString()}`, {
    headers: JSON_HEADERS,
  });
  if (res.ok) {
    const json: { data?: { date?: string | null; currentAccount?: ICurrentAccountEntityFront[] } } =
      await res.json();
    if (json?.data && 'date' in json.data) {
      return { date: json.data.date ?? null, rows: json.data.currentAccount ?? [] };
    }
  }
  return { date: await fetchLatestDate() };
}
