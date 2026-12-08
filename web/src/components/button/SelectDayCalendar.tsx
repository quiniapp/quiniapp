import type { ComponentProps } from 'react';
import { es } from 'react-day-picker/locale';
import { Calendar } from '@/components/ui/calendar';

/**
 * El calendario de `SelectDayToSearch`, en español. Se carga lazy junto con su
 * locale: importar `es` en `SelectDayToSearch` metía react-day-picker y
 * date-fns en la carga inicial de toda la app.
 */
export default function SelectDayCalendar(props: ComponentProps<typeof Calendar>) {
  return <Calendar locale={es} {...props} />;
}
