import { describe, expect, it } from 'vitest';
import { USER_TYPE } from '@helper/types/user.type';
import { IScheduleEntityFront } from '@helper/types/schedule.type';
import { betDayKey, keepAvailableSchedules, resolveBetDate } from '@/features/make-plays/betDate';

// Domingo: no hay turnos ni loterías.
const SUNDAY = '2026-12-13';
const SATURDAY = '2026-12-12';

describe('resolveBetDate', () => {
  it('sin fecha en la URL → hoy', () => {
    expect(resolveBetDate(null, USER_TYPE.OWNER, SUNDAY)).toBe(SUNDAY);
  });
  it('un rol no-cajero puede elegir una fecha pasada', () => {
    expect(resolveBetDate(SATURDAY, USER_TYPE.OWNER, SUNDAY)).toBe(SATURDAY);
  });
  it('el cajero siempre carga con la fecha de hoy', () => {
    expect(resolveBetDate(SATURDAY, USER_TYPE.CASHIER, SUNDAY)).toBe(SUNDAY);
  });
  it('una fecha futura cae a hoy', () => {
    expect(resolveBetDate('2026-12-14', USER_TYPE.OWNER, SUNDAY)).toBe(SUNDAY);
  });
  it('una fecha con formato inválido cae a hoy', () => {
    expect(resolveBetDate('12/12/2026', USER_TYPE.OWNER, SUNDAY)).toBe(SUNDAY);
  });
});

describe('betDayKey', () => {
  it('abierta un domingo con la fecha del sábado, el día es sábado', () => {
    expect(betDayKey(resolveBetDate(SATURDAY, USER_TYPE.OWNER, SUNDAY))).toBe('SATURDAY');
  });
  it('sin elegir fecha, el día es el de hoy', () => {
    expect(betDayKey(resolveBetDate(null, USER_TYPE.OWNER, SUNDAY))).toBe('SUNDAY');
  });
});

describe('keepAvailableSchedules', () => {
  const schedule = (schedule_id: string) => ({ schedule_id }) as IScheduleEntityFront;
  const selected = new Map([
    ['previa', schedule('previa')],
    ['nocturna', schedule('nocturna')],
  ]);

  it('saca los turnos que el día elegido no tiene', () => {
    expect([...keepAvailableSchedules(selected, [schedule('nocturna')]).keys()]).toEqual([
      'nocturna',
    ]);
  });
  it('si están todos devuelve el mismo Map, para no re-renderizar', () => {
    expect(keepAvailableSchedules(selected, [...selected.values()])).toBe(selected);
  });
});
