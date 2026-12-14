import React, { useEffect, useState, useMemo, useCallback } from 'react';
import dayjs from 'dayjs';
import { toast } from 'react-hot-toast';

import { ResultsContext, ResultsContextType } from '../context/ResultsContext';

import { useSchedules } from '@/hooks/fetchs/schedule/useSchedules';
import { useLotteries } from '@/hooks/fetchs/lottery/useLotteries';
import { useResults as useFetchResults } from '@/hooks/fetchs/results/useResults';
import { useUpdateResults } from '@/hooks/mutations/results/useUpdateResults.mutation';
import { useGenerateWinners } from '@/hooks/mutations/winner/useWinner';
import { useDeleteResults } from '@/hooks/mutations/results/useDeleteResults';
import { useCreateResults } from '@/hooks/mutations/results/useCreateresults.mutation';

export const ResultsProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  // ---- State
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [isOpenDeleteResult, setIsOpenDeleteResult] = useState<boolean>(false);
  const [results, setResults] = useState<string[]>(Array(20).fill(''));
  // Los inputs guardan su propio valor mientras se tipea; al reemplazar los resultados
  // (fetch o limpieza) se remontan con esta versión como parte de la key.
  const [resultsVersion, setResultsVersion] = useState(0);
  const [selectedSchedule, setSelectedSchedule] = useState<string | undefined>();
  const [scheduleWinners, setScheduleWinners] = useState<string | undefined>(undefined);
  const [selectedLottery, setSelectedLottery] = useState<string | undefined>();
  const [selectedDate, setSelectedDate] = useState<string>(dayjs().format('YYYY-MM-DD'));
  const [onEdit, setOnEdit] = useState(false);

  // ---- Refs
  const inputRefs = React.useRef<(HTMLInputElement | null)[]>([]);

  // ---- Fetch data
  const { data: fetchSchedules } = useSchedules();
  const { data: lotteries } = useLotteries();
  const { data: getResults, isSuccess } = useFetchResults({
    lottery_id: selectedLottery,
    schedule_id: selectedSchedule,
    date: selectedDate,
  });

  // ---- Mutations
  const { mutate: createResults, isPending: isPendingResults } = useCreateResults();
  const { mutate: updateResults, isPending } = useUpdateResults();
  const { mutate: generateWinners, isPending: isPendingWinners } = useGenerateWinners({
    schedule_id: scheduleWinners,
    date: selectedDate,
  });
  const { mutate: deleteResults, isPending: isPendingDeleteResults } = useDeleteResults();

  // ---- Handlers
  const handleScheduleSelect = useCallback((scheduleId: string) => {
    setSelectedSchedule(scheduleId);
  }, []);

  const handleLotterySelect = useCallback((lotteryId: string) => {
    setSelectedLottery(lotteryId);
  }, []);

  const handleGenerate = useCallback(() => {
    generateWinners(undefined, {
      onSuccess: () => {
        toast.success('Ganadores generados y cuenta corriente actualizada');
      },
      onError: (error) => {
        toast.error(`Error al generar ganadores: ${error.message}`);
      },
    });
  }, [generateWinners]);

  const handleSave = useCallback(() => {
    if (!selectedSchedule || !selectedLottery) return;

    const allLength3 = results.every((result) => result.length === 3);
    const allLength4 = results.every((result) => result.length === 4);
    if (!allLength3 && !allLength4) {
      toast.error('Todos los resultados deben tener la misma cantidad de cifras (3 o 4)');
      return;
    }

    const payload = {
      schedule_id: selectedSchedule,
      lottery_id: selectedLottery,
      results: results,
      date: selectedDate,
    };
    if (!getResults?.results?.length) {
      createResults(
        {
          createResults: payload,
        },
        {
          onSuccess: () => {
            toast.success('Resultados guardados correctamente');
          },
          onError: (error) => {
            toast.error(`Error al guardar: ${error.message}`);
          },
        }
      );
    } else {
      updateResults(
        {
          id: getResults?.results_id,
          updateResults: payload,
        },
        {
          onSuccess: () => {
            toast.success('Resultados guardados correctamente');
          },
          onError: (error) => {
            toast.error(`Error al guardar: ${error.message}`);
          },
        }
      );
    }
    setOnEdit(false);
  }, [
    selectedSchedule,
    selectedLottery,
    results,
    selectedDate,
    getResults,
    createResults,
    updateResults,
  ]);

  const handleDeleteResult = useCallback(() => {
    if (getResults?.results_id)
      deleteResults(
        {
          results_id: getResults?.results_id,
          date: selectedDate,
          lottery_id: selectedLottery ?? '',
          schedule_id: selectedSchedule ?? '',
        },
        {
          onSuccess: () => {
            toast.success('Resultados borrados correctamente');
            setIsOpenDeleteResult(false);
          },
          onError: (error) => {
            toast.error(`Error al borrar: ${error.message}`);
          },
        }
      );
  }, [getResults?.results_id, selectedDate, selectedLottery, selectedSchedule, deleteResults]);

  // ---- Derived state
  const canSave = useMemo(() => {
    if (!onEdit) return false;
    const allLength3 = results.every((r) => r.length === 3);
    const allLength4 = results.every((r) => r.length === 4);
    return allLength3 || allLength4;
  }, [onEdit, results]);

  // ---- Effects
  useEffect(() => {
    if (!isSuccess) return;
    else {
      if (getResults?.results?.length) {
        setResults(getResults.results);
      } else {
        setResults(Array(20).fill(''));
      }
      setResultsVersion((v) => v + 1);
    }
    setOnEdit(false);
  }, [
    isSuccess,
    selectedLottery,
    selectedDate,
    selectedSchedule,
    isOpenDeleteResult,
    getResults?.results,
  ]);

  const value: ResultsContextType = useMemo(
    () => ({
      // State
      results,
      resultsVersion,
      selectedSchedule,
      selectedLottery,
      selectedDate,
      scheduleWinners,
      isOpen,
      isOpenDeleteResult,
      onEdit,
      fetchSchedules,
      lotteries,
      getResults,
      isPending,
      isPendingResults,
      isPendingWinners,
      isPendingDeleteResults,
      isSuccess,
      inputRefs,
      // Setters
      setResults,
      setSelectedSchedule,
      setSelectedLottery,
      setSelectedDate,
      setScheduleWinners,
      setIsOpen,
      setIsOpenDeleteResult,
      setOnEdit,
      // Actions
      handleScheduleSelect,
      handleLotterySelect,
      handleGenerate,
      handleSave,
      handleDeleteResult,
      canSave,
    }),
    [
      results,
      resultsVersion,
      selectedSchedule,
      selectedLottery,
      selectedDate,
      scheduleWinners,
      isOpen,
      isOpenDeleteResult,
      onEdit,
      fetchSchedules,
      lotteries,
      getResults,
      isPending,
      isPendingResults,
      isPendingWinners,
      isPendingDeleteResults,
      isSuccess,
      handleScheduleSelect,
      handleLotterySelect,
      handleGenerate,
      handleSave,
      handleDeleteResult,
      canSave,
    ]
  );

  return <ResultsContext.Provider value={value}>{children}</ResultsContext.Provider>;
};
