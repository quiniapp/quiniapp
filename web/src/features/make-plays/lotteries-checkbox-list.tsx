import { ILotteryEntityFront } from '@helper/types/lottery.type';
import LotteriesCheckboxListDesktop from './lotteries-checkbox-list-desktop';
import LotteriesCheckboxListMobile from './lotteries-checkbox-list-mobile';
import { useMediaQuery } from '@/hooks/useMediaQuery';

interface ILotteriesCheckboxListProps {
  lotteries: ILotteryEntityFront[];
  setLotteries: (lottery: ILotteryEntityFront) => void;
  checkedLotteries: Map<string, ILotteryEntityFront>;
}

const LotteriesCheckboxList = ({
  lotteries,
  setLotteries,
  checkedLotteries,
}: ILotteriesCheckboxListProps) => {
  // Una sola variante montada (breakpoint `sm`): antes las dos se renderizaban en cada
  // cambio de selección y CSS ocultaba una.
  const isDesktop = useMediaQuery('(min-width: 640px)');
  // El <div> de cada rama es el mismo que envolvía a cada variante, para no cambiar el layout.
  return isDesktop ? (
    <div>
      {/* Desktop / Tablet: con CheckboxSection */}
      <LotteriesCheckboxListDesktop
        lotteries={lotteries}
        setLotteries={setLotteries}
        checkedLotteries={checkedLotteries}
      />
    </div>
  ) : (
    <div>
      {/* Mobile: desplegable, sin CheckboxSection para ahorrar espacio */}
      <LotteriesCheckboxListMobile
        lotteries={lotteries}
        setLotteries={setLotteries}
        checkedLotteries={checkedLotteries}
      />
    </div>
  );
};

export default LotteriesCheckboxList;
