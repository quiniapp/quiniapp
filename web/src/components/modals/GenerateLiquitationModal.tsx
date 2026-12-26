import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table';
import SkeletonList from '../skeletons/skeleton-list';
import { Flex, FlexCol } from '../flex';
import { Text } from '../atoms/Text';
import { ICurrentAccountEntityFront } from '@helper/types/current_account.type';
import { IconButton } from '../button/IconButton';
import Modal from './custom-modal';
import { useSearchParams } from 'react-router-dom';
import { useGetCurrentAccount } from '@/hooks/fetchs/current-account/useGetCurrentAccount';
import { useMemo, useRef, useState } from 'react';
import { Input } from '../ui/input';
import { useBulkUpdateCurrentAccount } from '@/hooks/mutations/current-account/useBulkUpdateCurrentAccount';
import dayjs from 'dayjs';
import toast from 'react-hot-toast';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { useCurrentAccountGroupId } from '@/features/current-account/groupScope';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import {
  LiquidationInputKey,
  RawLiquidationInputs,
  buildLiquidationPayload,
  isInvalidAmount,
} from '@/lib/liquidationInputs';
import { currency } from '@/lib/currency';

interface GenerateLiquitationModalProps {
  isOpen: boolean;
  onClose: VoidFunction;
}

const INPUTS: { key: LiquidationInputKey; label: string }[] = [
  { key: 'claims', label: 'Reclamos' },
  { key: 'collections', label: 'Cobros' },
  { key: 'paid', label: 'Pagos' },
];

/** Lo que el navegador no puede leer como número (p. ej. "1-2") llega vacío en `value`. */
const BAD_INPUT = 'NaN';

const LiquidationDialog = ({ onClose }: { onClose: VoidFunction }) => {
  const [calcLeave, setCalcLeave] = useState<boolean>(false);
  const [leaveInSubtotal, setLeaveInSubtotal] = useState<boolean>(false);
  const [inputs, setInputs] = useState<RawLiquidationInputs>({});
  const [searchParams] = useSearchParams();
  const groupId = useCurrentAccountGroupId();
  const { data, isLoading, isPending, isError } = useGetCurrentAccount(
    searchParams.get('date'),
    groupId
  );
  const { mutate, isPending: isGenerating } = useBulkUpdateCurrentAccount();
  // `isGenerating` llega recién en el render siguiente: el ref frena un segundo toque inmediato
  const sending = useRef(false);
  const isMobile = useIsMobile();

  const date = data?.[0]?.date;
  const loading = isLoading || isPending;

  const handleGenerate = () => {
    if (sending.current) return;
    const { payload, invalid } = buildLiquidationPayload(inputs);
    if (invalid.length > 0) {
      const names = data
        ?.filter((account) => invalid.includes(account.current_account_id))
        .map((account) => account.user_name)
        .join(', ');
      toast.error(`Monto inválido en: ${names}`);
      return;
    }
    sending.current = true;
    mutate(
      {
        updateCurrentAccount: payload,
        date: date ?? '',
        leave: calcLeave,
        leaveInSubtotal: calcLeave && leaveInSubtotal,
      },
      {
        // Con cuentas fallidas o un error queda abierto; los avisos los da el hook
        onSuccess: ({ failed }) => {
          if (failed.length === 0) onClose();
        },
        onSettled: () => {
          sending.current = false;
        },
      }
    );
  };

  /** Mientras envía no se cierra: se perdería el resultado. */
  const handleClose = () => {
    if (!isGenerating) onClose();
  };

  const totals = useMemo(() => {
    return data?.reduce(
      (currAcc, item) => {
        currAcc.pass += item.pass || 0;
        currAcc.successes += item.successes || 0;
        currAcc.claims += item.claims || 0;
        currAcc.subtotal += item.subtotal || 0;
        currAcc.previous_balance += item.previous_balance || 0;
        currAcc.collections += item.collections || 0;
        currAcc.paid += item.paid || 0;
        currAcc.total += item.total || 0;
        currAcc.drag += item.drag || 0;
        currAcc.leave += item.leave || 0;
        return currAcc;
      },
      {
        pass: 0,
        successes: 0,
        claims: 0,
        subtotal: 0,
        previous_balance: 0,
        collections: 0,
        paid: 0,
        total: 0,
        drag: 0,
        leave: 0,
      }
    );
  }, [data]);

  /** El campo de un monto, el mismo en la tabla y en la tarjeta. */
  const amountInput = (
    account: ICurrentAccountEntityFront,
    { key, label }: (typeof INPUTS)[number],
    className?: string
  ) => {
    const id = account.current_account_id;
    const text = inputs[id]?.[key] ?? String(Math.floor(account[key]));
    return (
      <Input
        className={cn('text-white', className)}
        type="number"
        disabled={isGenerating}
        aria-label={`${label} de ${account.user_name}`}
        aria-invalid={isInvalidAmount(text) || undefined}
        value={text === BAD_INPUT ? '' : text}
        // `onInput` y no `onChange`: avisa aunque `value` siga vacío
        onInput={(e) => {
          const { value, validity } = e.currentTarget;
          const next = validity.badInput ? BAD_INPUT : value;
          setInputs((prev) => ({ ...prev, [id]: { ...prev[id], [key]: next } }));
        }}
      />
    );
  };

  const emptyMessage = (
    <Text size="lg" weight="semibold" className="py-8 text-center">
      {isError ? 'No se pudieron cargar las cuentas' : 'No hay cuentas para liquidar'}
    </Text>
  );

  return (
    <Modal
      title={`Generar liquidaciones${date ? ` del día ${dayjs(date).format('DD-MM-YYYY')}` : ''}`}
      isOpen
      onClose={handleClose}
      mobileFull
      className="items-center md:!max-w-[980px] w-full m-auto bg-[#060813] md:pt-[36px]"
      footer={
        <FlexCol className="w-full gap-2 md:px-7">
          {!!data?.length && (
            <Flex className="justify-between font-semibold tabular-nums md:hidden">
              {/* "actual": no cambia con lo que se escribe */}
              <span>Total actual</span>
              <span>{currency.format(totals?.total || 0)}</span>
            </Flex>
          )}
          <Flex className="gap-2 sm:gap-3 flex-col sm:flex-row w-full">
            <IconButton
              label={isGenerating ? 'Generando…' : 'Generar liquidaciones'}
              variant="default"
              onClick={handleGenerate}
              disabled={isGenerating || !data?.length}
              className="w-full uppercase max-md:h-11"
            />
            <IconButton
              label="Cancelar"
              variant="destructive"
              onClick={handleClose}
              disabled={isGenerating}
              className="w-full max-md:h-11"
            />
          </Flex>
        </FlexCol>
      }
    >
      <FlexCol className="max-md:items-center gap-1 sm:gap-3">
        <Flex className="flex-col gap-1 sm:gap-2">
          <Flex
            className="gap-1 sm:gap-3 cursor-pointer max-md:min-h-11 max-md:items-center"
            onClick={() => {
              if (isGenerating) return;
              setCalcLeave((prev) => {
                if (prev) setLeaveInSubtotal(false);
                return !prev;
              });
            }}
          >
            <Checkbox checked={calcLeave} disabled={isGenerating} />
            <Label>Liquidar todos los dejes</Label>
          </Flex>
          {calcLeave && (
            <Flex
              className="gap-1 sm:gap-3 ml-4 cursor-pointer max-md:min-h-11 max-md:items-center"
              onClick={() => !isGenerating && setLeaveInSubtotal((v) => !v)}
            >
              <Checkbox checked={leaveInSubtotal} disabled={isGenerating} />
              <Label className="text-white/80 text-sm">Descontar del subtotal</Label>
            </Flex>
          )}
        </Flex>
        {isMobile ? (
          loading ? (
            <div className="w-full">
              <SkeletonList />
            </div>
          ) : !data?.length ? (
            emptyMessage
          ) : (
            <ul className="flex w-full flex-col gap-2" aria-label="Cuentas a liquidar">
              {data.map((account) => (
                <li key={account.current_account_id} className="rounded-md border p-3">
                  <div className="flex items-start gap-2">
                    <span className="min-w-0 flex-1 break-words font-medium">
                      {account.user_number} · {account.user_name}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">
                      Total {currency.format(account.total || 0)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                    Pase {currency.format(account.pass || 0)} · Aciertos{' '}
                    {currency.format(account.successes || 0)} · Subtotal{' '}
                    {currency.format(account.subtotal || 0)} · Saldo ant.{' '}
                    {currency.format(account.previous_balance || 0)}
                  </p>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {INPUTS.map((input) => (
                      <label key={input.key} className="flex min-w-0 flex-col gap-1 text-xs">
                        {input.label}
                        {amountInput(account, input, 'h-11 px-2 text-base')}
                      </label>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : (
          <div className="overflow-x-auto w-full md:px-3">
            <Table className="overflow-hidden rounded-sm min-w-[800px]">
              <TableHeader className="border overflow-hidden rounded-sm">
                <TableRow>
                  <TableHead> Numero </TableHead>
                  <TableHead> Nombre </TableHead>
                  <TableHead> Pase </TableHead>
                  <TableHead> Aciertos </TableHead>
                  <TableHead> Reclamos </TableHead>
                  <TableHead> Subtotal </TableHead>
                  <TableHead> Saldo Anterior </TableHead>
                  <TableHead> Cobros </TableHead>
                  <TableHead> Pagos </TableHead>
                  <TableHead> Total </TableHead>
                  <TableHead> Arrastre </TableHead>
                  <TableHead> Deje </TableHead>
                </TableRow>
              </TableHeader>

              <TableBody className="border">
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={14}>
                      <SkeletonList />
                    </TableCell>
                  </TableRow>
                ) : !data?.length ? (
                  <TableRow>
                    <TableCell colSpan={14}>{emptyMessage}</TableCell>
                  </TableRow>
                ) : (
                  data.map((account) => (
                    <TableRow key={account.current_account_id}>
                      <TableCell>{account.user_number}</TableCell>
                      <TableCell>
                        {/* Un nombre largo baja de renglón y no empuja las columnas de la derecha;
                            uno corto ocupa lo mismo que sin el tope */}
                        <span className="block w-max max-w-[160px] whitespace-normal [overflow-wrap:anywhere]">
                          {account.user_name}
                        </span>
                      </TableCell>
                      <TableCell>{Math.floor(account.pass)}</TableCell>
                      <TableCell>{Math.floor(account.successes)}</TableCell>
                      <TableCell>{amountInput(account, INPUTS[0])}</TableCell>
                      <TableCell>{Math.floor(account.subtotal)}</TableCell>
                      <TableCell>{Math.floor(account.previous_balance)}</TableCell>
                      <TableCell>{amountInput(account, INPUTS[1])}</TableCell>
                      <TableCell>{amountInput(account, INPUTS[2])}</TableCell>
                      <TableCell>{Math.floor(account.total)}</TableCell>
                      <TableCell>{Math.floor(account.drag)}</TableCell>
                      <TableCell>{Math.floor(account.leave)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>

              <TableFooter className="border">
                <TableRow>
                  <TableCell>Total</TableCell>
                  <TableCell></TableCell>
                  <TableCell>${totals?.pass}</TableCell>
                  <TableCell>${totals?.successes}</TableCell>
                  <TableCell>${totals?.claims}</TableCell>
                  <TableCell>${totals?.subtotal.toFixed(2)}</TableCell>
                  <TableCell>${totals?.previous_balance.toFixed(2)}</TableCell>
                  <TableCell>${totals?.collections.toFixed(2)}</TableCell>
                  <TableCell>${totals?.paid.toFixed(2)}</TableCell>
                  <TableCell>${totals?.total.toFixed(2)}</TableCell>
                  <TableCell>${totals?.drag.toFixed(2)}</TableCell>
                  <TableCell>${totals?.leave.toFixed(2)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        )}
      </FlexCol>
    </Modal>
  );
};

// El contenido se monta al abrir: cada apertura arranca sin lo escrito antes
const GenerateLiquitationModal = ({ isOpen, onClose }: GenerateLiquitationModalProps) =>
  isOpen ? <LiquidationDialog onClose={onClose} /> : null;

export default GenerateLiquitationModal;
