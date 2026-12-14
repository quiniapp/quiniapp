import { Trash2Icon, TimerReset } from 'lucide-react';

import { Flex, FlexCol } from '@/components/flex';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  useMakePlaysActions,
  useMakePlaysGate,
  useMakePlaysTicket,
} from './context/MakePlaysContext';
import { IconButton } from '@/components/button/IconButton';
import { afterYield } from '@/lib/yieldToMain';
import { useMemo } from 'react';

const ResultsOverview = () => {
  const { partialAmount, totalAmount, selectedIndexes } = useMakePlaysTicket();
  const { isEnabledCreateBet, isEnabledCreateBetByAdmin } = useMakePlaysGate();
  const { handleCreateBet, handleResetBets, handleDeleteSelectedBets, setOpenDeleteModal } =
    useMakePlaysActions();

  // Ceden el hilo antes de actuar: el botón pinta su respuesta y el re-render de la tabla o
  // la mutación quedan fuera del INP del click. Las acciones son estables: se crean una vez.
  const { onCreate, onDelete, onReset } = useMemo(
    () => ({
      onCreate: afterYield(handleCreateBet),
      onDelete: afterYield(handleDeleteSelectedBets),
      onReset: afterYield(handleResetBets),
    }),
    [handleCreateBet, handleDeleteSelectedBets, handleResetBets]
  );

  const hasSelection = selectedIndexes.length > 0;
  const isEnabled = totalAmount > 0 && isEnabledCreateBetByAdmin;
  return (
    <Flex
      className={
        'flex-col sm:flex-row gap-2 sm:gap-4 p-1 1440:p-2 items-center sticky bottom-0 bg-background z-10 border-t border-border shadow-[0_-4px_12px_rgba(0,0,0,0.3)]'
      }
    >
      <Flex
        className={'flex-col sm:flex-row justify-between gap-2 sm:gap-4 lg:gap-2 w-full sm:flex-1'}
      >
        <Flex className="gap-2 lg:gap-1.5 min-w-fit w-full sm:w-auto">
          {/* Mobile: Single row with two columns */}
          <Flex className="sm:hidden w-full justify-between items-center gap-1">
            <Flex className="w-full justify-between items-center">
              <span className="text-xs">
                Monto parcial:{' '}
                <span className="font-semibold">$ {partialAmount.toLocaleString('es-AR')}</span>
              </span>
              <IconButton
                label="*"
                icon={<TimerReset className="w-4 h-4" />}
                onClick={() => setOpenDeleteModal(true)}
                variant="outline"
                className="sm:hidden w-fit h-fit font-extrabold text-lg"
              />
            </Flex>
            <Flex className="w-full">
              <span className="text-xs">
                <span className="uppercase">Total</span>:{' '}
                <span className="font-semibold">$ {totalAmount.toLocaleString('es-AR')}</span>
              </span>
            </Flex>
          </Flex>

          {/* Desktop: Two columns layout */}
          <Flex className="hidden sm:flex gap-2 lg:gap-1.5">
            <FlexCol>
              <span className="text-sm lg:text-base whitespace-nowrap">Monto parcial</span>
              <span className="text-sm lg:text-base whitespace-nowrap">Total</span>
            </FlexCol>
            <FlexCol>
              <span className="text-sm lg:text-base font-semibold">
                $ {partialAmount.toLocaleString('es-AR')}
              </span>
              <span className="text-sm lg:text-base font-semibold">
                $ {totalAmount.toLocaleString('es-AR')}
              </span>
            </FlexCol>
          </Flex>
        </Flex>
        <FlexCol className="hidden sm:flex ">
          <RadioGroup defaultValue="option-one">
            <Flex className="items-center space-x-2">
              <RadioGroupItem value="option-one" id="option-one" />
              <Label className="text-sm lg:text-base " htmlFor="option-one">
                Imprimir
              </Label>
            </Flex>
            <Flex className="items-center space-x-2">
              <RadioGroupItem value="option-two" id="option-two" />
              <Label className="text-sm lg:text-base" htmlFor="option-two">
                Exportar
              </Label>
            </Flex>
          </RadioGroup>
        </FlexCol>
      </Flex>
      <Flex
        className={'gap-1 md:gap-2 items-center w-full sm:w-auto lg:w-auto justify-end flex-wrap'}
      >
        <IconButton
          label="Cerrar Ticket"
          onClick={onCreate}
          disabled={!isEnabled || !isEnabledCreateBet}
          className="flex-1 sm:flex-none  lg:min-w-[80px]"
        />
        <IconButton
          label="Eliminar"
          icon={<Trash2Icon className="w-4 h-4" />}
          onClick={onDelete}
          variant="destructive"
          disabled={!hasSelection}
          className="flex-1 sm:flex-none  lg:min-w-[80px]"
        />
        <IconButton
          label="Reiniciar"
          icon={<TimerReset className="w-4 h-4" />}
          onClick={onReset}
          variant="outline"
          className="flex-1 sm:flex-none  lg:min-w-[80px]"
        />
      </Flex>
    </Flex>
  );
};

export default ResultsOverview;
