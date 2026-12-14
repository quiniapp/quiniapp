import { IScheduleEntityFront } from '@helper/types/schedule.type';
import SchedulesCheckboxListDesktop from './schedules-checkbox-list-desktop';
import SchedulesCheckboxListMobile from './schedules-checkbox-list-mobile';
import { useMediaQuery } from '@/hooks/useMediaQuery';

interface SchedulesProps {
  time: string;
  schedule_id: string;
  name: string;
}

interface SchedulesCheckboxListProps {
  schedules: SchedulesProps[];
  setSchedules: (schedule: IScheduleEntityFront) => void;
  checkedSchedules: Map<string, IScheduleEntityFront>;
}

const ScheduleCheckboxList = ({
  schedules,
  setSchedules,
  checkedSchedules,
}: SchedulesCheckboxListProps) => {
  // Una sola variante montada (breakpoint `sm`): antes las dos se renderizaban en cada
  // cambio de selección y CSS ocultaba una.
  const isDesktop = useMediaQuery('(min-width: 640px)');
  // El <div> de cada rama es el mismo que envolvía a cada variante, para no cambiar el layout.
  return isDesktop ? (
    <div>
      {/* Desktop / Tablet: con CheckboxSection y F-keys */}
      <SchedulesCheckboxListDesktop
        schedules={schedules}
        setSchedules={setSchedules}
        checkedSchedules={checkedSchedules}
      />
    </div>
  ) : (
    <div>
      {/* Mobile: desplegable, sin CheckboxSection para ahorrar espacio */}
      <SchedulesCheckboxListMobile
        schedules={schedules}
        setSchedules={setSchedules}
        checkedSchedules={checkedSchedules}
      />
    </div>
  );
};

export default ScheduleCheckboxList;
