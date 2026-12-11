import FillOutATicket from '@/features/make-plays/fill-out-a-ticket';
import HeaderPlayDetail from '@/features/make-plays/header-play-detail';
import ResultsOverview from './results-overview';
import PlayDetailGameTable from './play-detail-game-table';
import { PageWrapper } from '@/components/wrapper/PageWrapper';
import { MakePlaysProvider } from './provider/MakePlaysProvider';
import React, { Suspense, useEffect, useState } from 'react';
import { useMakePlaysActions, useMakePlaysModals } from './context/MakePlaysContext';

const loadResetPartialModal = () => import('../../components/modals/ResetPartialModal');
const loadClosedSchedulesModal = () => import('../../components/modals/ClosedSchedulesModal');
const loadShareTicketModal = () => import('../../components/modals/ShareTicketModal');

const ResetPartialModal = React.lazy(loadResetPartialModal);
const ClosedSchedulesModal = React.lazy(loadClosedSchedulesModal);
const ShareTicketModal = React.lazy(loadShareTicketModal);

/** `true` desde la primera vez que `open` es `true`: el modal se monta recién ahí y se queda. */
function useOpenedOnce(open: boolean): boolean {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened;
}

/**
 * Los modales leen su propio contexto: abrir o cerrar uno no re-renderiza la página. Se
 * montan la primera vez que se abren (antes se montaban cerrados, y sus chunks y el
 * fallback de Suspense competían con la primera pintura) y sus chunks se precargan en idle.
 */
const MakePlaysModals = () => {
  const { openDeleteModal, openClosedSchedulesModal, closedSchedules, ticketToShare } =
    useMakePlaysModals();
  const {
    setOpenDeleteModal,
    setPartialAmount,
    setOpenClosedSchedulesModal,
    handleConfirmClosedSchedules,
    setTicketToShare,
  } = useMakePlaysActions();
  const showReset = useOpenedOnce(openDeleteModal);
  const showClosed = useOpenedOnce(openClosedSchedulesModal);
  const showShare = useOpenedOnce(ticketToShare !== null);

  useEffect(() => {
    const preload = () => {
      void loadResetPartialModal();
      void loadClosedSchedulesModal();
      void loadShareTicketModal();
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(preload, { timeout: 5000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(preload, 2000);
    return () => window.clearTimeout(id);
  }, []);

  const handleResetPartial = () => {
    setPartialAmount(0);
    setOpenDeleteModal(false);
  };

  return (
    <Suspense fallback={null}>
      {showReset && (
        <ResetPartialModal
          isOpen={openDeleteModal}
          onClose={() => setOpenDeleteModal(false)}
          onClick={handleResetPartial}
        />
      )}
      {showClosed && (
        <ClosedSchedulesModal
          isOpen={openClosedSchedulesModal}
          onClose={() => setOpenClosedSchedulesModal(false)}
          onConfirm={handleConfirmClosedSchedules}
          closedSchedules={closedSchedules}
        />
      )}
      {showShare && (
        <ShareTicketModal ticket={ticketToShare} onClose={() => setTicketToShare(null)} />
      )}
    </Suspense>
  );
};

/** No lee ningún contexto: cada sección se re-renderiza solo cuando cambia lo que usa. */
const MakePlaysContent = () => (
  <PageWrapper>
    <HeaderPlayDetail />
    <FillOutATicket />
    <PlayDetailGameTable />
    <ResultsOverview />
    <MakePlaysModals />
  </PageWrapper>
);

const MakePlaysContentWithProvider = () => (
  <MakePlaysProvider>
    <MakePlaysContent />
  </MakePlaysProvider>
);

export default MakePlaysContentWithProvider;
