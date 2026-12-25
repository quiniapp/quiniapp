import Box from '@/components/box';
import { Button } from '@/components/ui/button';
import HeaderSection from '@/components/header-section';
import { FileText, FileDown, CreditCard, BarChart2, List, RefreshCw, Wallet } from 'lucide-react';
import SettlementPayrollTable from '@/components/settlement-payroll-table';

import IsRoleCashier from '@/components/is-role-cashier';
import { useCalculateCurrentAccount } from '@/hooks/mutations/current-account/useCalculateCurrentAccount';

import toast from 'react-hot-toast';
import { USER_TYPE } from '@helper/types/user.type';
import CurrentAcoountByUserTable from './CurrentAcoountByUserTable';
import React, { Suspense, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { LoadingState } from '@/components/molecules/LoadingState';
import { useCurrentAccountDate } from './useCurrentAccountDate';
import { useCurrentAccountGroupId } from './groupScope';
import { exportDiario } from './handlers/exportDiario';
import { exportLiquidacion, loadLiquidationAccounts } from './handlers/exportLiquidacion';
import { PageWrapper } from '@/components/wrapper/PageWrapper';
import { useGroups } from '@/hooks/fetchs/organization/useGroups';
import type { ICurrentAccountEntityFront } from '@helper/types/current_account.type';
import MoreActions from '@/components/more-actions';
import type { LiquidationFormat } from '@/lib/liquidationZip';
import { useIsMobile } from '@/hooks/use-mobile';

const CurrentAccountContent = () => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<boolean>(false);
  const [openPrintTotals, setOpenPrintTotals] = useState<boolean>(false);
  const [printTotalsKey, setPrintTotalsKey] = useState(0);
  const [openDailySummary, setOpenDailySummary] = useState<boolean>(false);
  const [dailySummaryKey, setDailySummaryKey] = useState(0);
  const [openSubtotals, setOpenSubtotals] = useState<boolean>(false);
  const [subtotalsKey, setSubtotalsKey] = useState(0);
  const { role, organizationId } = useAuth();
  // Las carpetas por grupo del ZIP de liquidaciones.
  const { data: groups } = useGroups(organizationId, role);
  const { mutate: calculateCurrentAccount } = useCalculateCurrentAccount();
  const [printing, setPrinting] = useState(false);
  // Cuentas del modal de "Exportar liquidación" (abierto si no es null).
  const [exportAccounts, setExportAccounts] = useState<ICurrentAccountEntityFront[] | null>(null);
  // Pasadores ya armados de la exportación en curso.
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const group_id = useCurrentAccountGroupId();
  // La URL siempre lleva la fecha (la última liquidación o hoy); null mientras se resuelve.
  // El pasador no la espera: su tabla pide la última cuenta liquidada sin fecha.
  const date = useCurrentAccountDate(group_id, role !== USER_TYPE.CASHIER);
  const isMobile = useIsMobile();

  const handleUpdateCurrentAccount = () => {
    calculateCurrentAccount(date, {
      onSuccess: () => {
        toast.success('Cuenta corriente actualizada correctamente');
      },
      onError: () => {
        toast.error('Error al actualizar la cuenta corriente');
      },
    });
  };

  const handleGenerateLiquidation = () => {
    setOpen(true);
  };
  // Primero se eligen los pasadores (vienen tildados los que tuvieron movimiento).
  const handlePrintLiquidationCashier = async () => {
    setPrinting(true);
    const accounts = await loadLiquidationAccounts(queryClient, date);
    setPrinting(false);
    if (accounts) setExportAccounts(accounts);
  };
  const handleExportPicked = async (
    selected: ICurrentAccountEntityFront[],
    format: LiquidationFormat
  ) => {
    setPrinting(true);
    setExportProgress({ done: 0, total: selected.length });
    const done = await exportLiquidacion(queryClient, selected, date, groups ?? [], {
      format,
      onProgress: (ready, total) => setExportProgress({ done: ready, total }),
    });
    setExportProgress(null);
    setPrinting(false);
    if (done) setExportAccounts(null);
  };
  const handlePrintDiaryLiquidation = () => exportDiario(queryClient, date, setPrinting);

  if (role === USER_TYPE.CASHIER) return <CurrentAcoountByUserTable />;
  if (!date) return <LoadingState />;

  // Los mismos botones en las dos cabeceras; cambia el orden y cuáles quedan a la vista.
  const diaryButton = (
    <Button
      onClick={handlePrintDiaryLiquidation}
      disabled={printing}
      className="gap-2 max-md:min-h-11"
    >
      <FileText className="h-4 w-4" /> Exportar Diario
    </Button>
  );
  const liquidationButton = (
    <Button
      variant="outline"
      onClick={handlePrintLiquidationCashier}
      disabled={printing}
      className="gap-2 max-md:min-h-11"
    >
      <FileDown className="h-4 w-4" /> Exportar Liquidación
    </Button>
  );
  const totalsButton = (
    <Button
      variant={'outline'}
      onClick={() => {
        setPrintTotalsKey((k) => k + 1);
        setOpenPrintTotals(true);
      }}
      disabled={printing}
      className="gap-2 max-md:min-h-11"
    >
      <CreditCard className="h-4 w-4" /> Exportar Cobros y Pagos
    </Button>
  );
  const summaryButton = (
    <Button
      variant={'outline'}
      onClick={() => {
        setDailySummaryKey((k) => k + 1);
        setOpenDailySummary(true);
      }}
      disabled={printing}
      className="gap-2 max-md:min-h-11"
    >
      <BarChart2 className="h-4 w-4" /> Resumen Cuenta Corriente
    </Button>
  );
  const subtotalsButton = (
    <Button
      variant={'outline'}
      onClick={() => {
        setSubtotalsKey((k) => k + 1);
        setOpenSubtotals(true);
      }}
      disabled={printing}
      className="gap-2 max-md:min-h-11"
    >
      <List className="h-4 w-4" /> Exportar Subtotales
    </Button>
  );
  const generateButton = role !== USER_TYPE.ADMIN && (
    <Button
      variant={'outline'}
      onClick={handleGenerateLiquidation}
      className="gap-2 max-md:min-h-11"
    >
      <Wallet className="h-4 w-4" /> Generar Liquidación
    </Button>
  );
  const updateButton = (
    <Button
      variant={'outline'}
      onClick={handleUpdateCurrentAccount}
      className="gap-2 w-full max-md:min-h-11"
    >
      <RefreshCw className="h-4 w-4" /> Actualizar
    </Button>
  );

  return (
    <PageWrapper>
      <HeaderSection title={'Cuenta Corriente'}>
        <IsRoleCashier role={role}>
          <Box className={'flex flex-col gap-2 max-md:w-full'}>
            {isMobile ? (
              <>
                {generateButton}
                {liquidationButton}
                {updateButton}
                <MoreActions>
                  {diaryButton}
                  {totalsButton}
                  {summaryButton}
                  {subtotalsButton}
                </MoreActions>
              </>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {diaryButton}
                  {liquidationButton}
                  {totalsButton}
                  {summaryButton}
                  {subtotalsButton}
                  {generateButton}
                </div>
                {updateButton}
              </>
            )}
          </Box>
        </IsRoleCashier>
      </HeaderSection>
      <SettlementPayrollTable />
      <Suspense>
        <GenerateLiquitationModal isOpen={open} onClose={() => setOpen(false)} />
      </Suspense>
      {exportAccounts && (
        <Suspense>
          <ExportLiquidationsDialog
            accounts={exportAccounts}
            groups={groups ?? []}
            exporting={printing}
            progress={exportProgress}
            onExport={handleExportPicked}
            onClose={() => setExportAccounts(null)}
          />
        </Suspense>
      )}
      <Suspense>
        <PrintTotalsModal
          key={printTotalsKey}
          isOpen={openPrintTotals}
          onClose={() => setOpenPrintTotals(false)}
          initialDate={date}
          initialGroupId={group_id}
        />
      </Suspense>
      <Suspense>
        <PrintDailySummaryModal
          key={dailySummaryKey}
          isOpen={openDailySummary}
          onClose={() => setOpenDailySummary(false)}
          initialDate={date}
          initialGroupId={group_id}
        />
      </Suspense>
      <Suspense>
        <PrintSubtotalsModal
          key={subtotalsKey}
          isOpen={openSubtotals}
          onClose={() => setOpenSubtotals(false)}
          initialDate={date}
          initialGroupId={group_id}
        />
      </Suspense>
    </PageWrapper>
  );
};

export default CurrentAccountContent;

const GenerateLiquitationModal = React.lazy(
  () => import('../../components/modals/GenerateLiquitationModal')
);

const PrintTotalsModal = React.lazy(() => import('../../components/modals/PrintTotalsModal'));

const PrintDailySummaryModal = React.lazy(
  () => import('../../components/modals/PrintDailySummaryModal')
);

const PrintSubtotalsModal = React.lazy(() => import('../../components/modals/PrintSubtotalsModal'));

const ExportLiquidationsDialog = React.lazy(() => import('./dialogs/ExportLiquidationsDialog'));
