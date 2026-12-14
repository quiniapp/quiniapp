import { lazy, Suspense, useEffect, useState } from 'react';
import { POLLA_USER_TYPE } from '@helper/polla/types/user.type';
import { useAuth } from '@/providers/AuthContext';
import { CashierAccountView } from './CashierAccountView';
import { AdminGroupAccountView } from './AdminGroupAccountView';
import { AccountTabs } from './dialogs/shared';
import { EditionAccountsView } from './edition/EditionAccountsView';
import { RefreshAccountButton } from './RefreshAccountButton';
import { LoadingState } from '@/components/PageHeader';

// Grupos e Historial se ven recién con un clic: van en su propio chunk y la
// pantalla (Pasadores, la pestaña por defecto) baja y pinta antes. Grupos
// sola pesaba más que todo el resto de la cuenta corriente.
const loadGroupsTab = () => import('./edition/GroupEditionAccounts');
const loadHistoryTab = () => import('./history/DailyHistoryView');
const GroupEditionAccounts = lazy(() =>
  loadGroupsTab().then((m) => ({ default: m.GroupEditionAccounts }))
);
const DailyHistoryView = lazy(() =>
  loadHistoryTab().then((m) => ({ default: m.DailyHistoryView }))
);

/** Después de pintar la pestaña por defecto, para que el clic no espere. */
const PREFETCH_TABS_MS = 2_000;

type AccountTab = 'cashiers' | 'groups' | 'history';

const ACCOUNT_TABS: { value: AccountTab; label: string }[] = [
  { value: 'cashiers', label: 'Pasadores' },
  { value: 'groups', label: 'Grupos' },
  { value: 'history', label: 'Historial por fechas' },
];

/**
 * Superadmin+ liquida por edición: a cada pasador y, con los de un grupo
 * liquidados, al grupo (comisión del admin). "Historial por fechas" es lo
 * liquidado por días, solo para consultar. El pasador ve lo suyo y el admin las
 * liquidaciones de su grupo, solo para consultar.
 */
export const CurrentAccountPage = () => {
  const { role } = useAuth();
  const [tab, setTab] = useState<AccountTab>('cashiers');
  const hasTabs = role !== POLLA_USER_TYPE.CASHIER && role !== POLLA_USER_TYPE.ADMIN;

  useEffect(() => {
    if (!hasTabs) return;
    const timer = window.setTimeout(() => {
      void loadGroupsTab();
      void loadHistoryTab();
    }, PREFETCH_TABS_MS);
    return () => window.clearTimeout(timer);
  }, [hasTabs]);

  const refreshRow = (
    <div className="flex justify-end">
      <RefreshAccountButton />
    </div>
  );

  if (role === POLLA_USER_TYPE.CASHIER) {
    return (
      <div className="flex flex-col gap-4">
        {refreshRow}
        <CashierAccountView />
      </div>
    );
  }

  if (role === POLLA_USER_TYPE.ADMIN) {
    return (
      <div className="flex flex-col gap-4">
        {refreshRow}
        <AdminGroupAccountView />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {refreshRow}
      <AccountTabs tabs={ACCOUNT_TABS} value={tab} onChange={setTab} />
      {tab === 'cashiers' && <EditionAccountsView />}
      <Suspense fallback={<LoadingState />}>
        {tab === 'groups' && <GroupEditionAccounts />}
        {tab === 'history' && <DailyHistoryView />}
      </Suspense>
    </div>
  );
};

export default CurrentAccountPage;
