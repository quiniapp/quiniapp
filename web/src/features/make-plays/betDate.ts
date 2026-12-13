import { dateRegex } from '@helper/functions/dateRegex';
import { dayParseToString } from '@helper/functions/dayDictionary';
import { DayKey } from '@helper/types/schedule-lottery.type';
import { IScheduleEntityFront } from '@helper/types/schedule.type';
import { USER_TYPE } from '@helper/types/user.type';
import dayjs from 'dayjs';

/**
 * Fecha con la que se carga la jugada: roles no-cajero pueden backdatear via query
 * param `date`. Cajeros y valores inválidos/futuros caen a hoy (el server re-valida igual).
 */
export const resolveBetDate = (
  rawDate: string | null,
  userType: USER_TYPE | undefined,
  today: string
): string => {
  if (userType === USER_TYPE.CASHIER) return today;
  if (rawDate && dateRegex.test(rawDate) && !dayjs(rawDate).isAfter(today, 'day')) return rawDate;
  return today;
};

/** Día de la semana de la fecha: define qué turnos y loterías se pueden jugar. */
export const betDayKey = (date: string): DayKey => dayParseToString[dayjs(date).day()];

/** Saca de la selección los turnos que el día no tiene. Sin cambios devuelve el mismo Map. */
export const keepAvailableSchedules = (
  selected: Map<string, IScheduleEntityFront>,
  available: IScheduleEntityFront[]
): Map<string, IScheduleEntityFront> => {
  const availableIds = new Set(available.map((s) => s.schedule_id));
  const kept = new Map([...selected].filter(([id]) => availableIds.has(id)));
  return kept.size === selected.size ? selected : kept;
};
