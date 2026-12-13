import { DayKey } from '@helper/types/schedule-lottery.type';
import dayjs from 'dayjs';
import { useSearchParams } from 'react-router-dom';

import { useAuth } from '@/contexts/AuthContext';

import { betDayKey, resolveBetDate } from './betDate';

/** Día de la semana de la fecha elegida para la jugada (hoy si no se eligió ninguna). */
export const useBetDayKey = (): DayKey => {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  return betDayKey(
    resolveBetDate(searchParams.get('date'), user?.user_type, dayjs().format('YYYY-MM-DD'))
  );
};
