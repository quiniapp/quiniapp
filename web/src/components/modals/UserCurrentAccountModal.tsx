import Modal from './custom-modal';
import { Flex, FlexCol } from '../flex';

import { FormProvider, useForm } from 'react-hook-form';
import { ICurrentAccountEntityFront } from '@helper/types/current_account.type';
import { USER_TYPE } from '@helper/types/user.type';
import dayjs from 'dayjs';
import LabelInputForm from '../molecules/LabelInputForm';
import { useBets } from '@/hooks/fetchs/plays/useBets';
import { useTickets } from '@/hooks/fetchs/tickets/useTickets';

import { IconButton } from '../button/IconButton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import SkeletonList from '../skeletons/skeleton-list';
import { Text } from '../atoms/Text';
import { ITicketEntityFront } from '@helper/types/ticket.type';
import { IBetEntityFront } from '@helper/types/bet.type';
import { betPlaceDictionary } from '@helper/functions/betPlaceDictionary';
import { useUpdateCurrentAcoountByUser } from '@/hooks/mutations/current-account/useUpdateCurrentAccoutnByUser';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { useRef, useState } from 'react';
import { useGetUserByNumber } from '@/hooks/fetchs/users/useUsersByNumber';
import { useIsMobile } from '@/hooks/use-mobile';

interface UserCurrentAccountModalProps {
  isOpen: boolean;
  onClose: VoidFunction;
  currentAccount?: ICurrentAccountEntityFront;
}

const FORM_ID = 'user-liquidation-form';

const UserLiquidationDialog = ({
  onClose,
  currentAccount,
}: Omit<UserCurrentAccountModalProps, 'isOpen'>) => {
  const isMobile = useIsMobile();
  const [calcLeave, setCalcLeave] = useState<boolean>(false);
  const [leaveInSubtotal, setLeaveInSubtotal] = useState<boolean>(false);
  const methods = useForm<ICurrentAccountEntityFront>({
    values: currentAccount
      ? { ...currentAccount }
      : {
          current_account_id: '',
          user_id: '',
          user_name: '',
          user_number: 0,
          group_id: null,
          is_liquidated: false,
          pass: 0, //sp
          successes: 0, // sp
          claims: 0, // sp
          subtotal: 0, // sp
          previous_balance: 0, // sp
          collections: 0, // sp
          paid: 0, // sp
          total: 0, // sp
          drag: 0, // sp
          leave: 0, //deje
          date: '',
          cashier_commission: 0,
          bills: 0,
          revenue: 0, //deja
          previous_drag: 0,
        },
    mode: 'onChange',
  });
  const { data: cashier } = useGetUserByNumber(currentAccount?.user_number);
  const { handleSubmit, setValue, getValues } = methods;
  const { data: bets, isLoading: isLoadingBets } = useBets({
    date: currentAccount?.date ?? '',
    cashier_id: currentAccount?.user_id ?? '',
    winners: 'true',
  });
  const { data: tickets, isLoading: isLoadingTickets } = useTickets({
    user_id: currentAccount?.user_id,
    date: currentAccount?.date,
  });

  const { mutate, isPending } = useUpdateCurrentAcoountByUser();
  // `isPending` llega recién en el render siguiente: el ref frena un segundo toque inmediato
  const sending = useRef(false);
  const onSubmit = (values: ICurrentAccountEntityFront) => {
    if (sending.current) return;
    sending.current = true;
    mutate(
      {
        date: currentAccount?.date ?? '',
        current_account_id: currentAccount?.current_account_id ?? '',
        updateCurrentAccount: values,
        leave: calcLeave,
        leaveInSubtotal: calcLeave && leaveInSubtotal,
      },
      {
        // Con error queda abierto, con lo escrito; el aviso lo da el hook
        onSuccess: onClose,
        onSettled: () => {
          sending.current = false;
        },
      }
    );
  };
  /** Mientras envía no se cierra: si falla, se perdería lo escrito. */
  const handleClose = () => {
    if (!isPending) onClose();
  };
  const handleCalcLeave = (enable: boolean) => {
    if (enable) {
      setValue('leave', 0);
      setLeaveInSubtotal(false);
    } else {
      const feePlus = cashier?.user_type === USER_TYPE.CASHIER ? cashier.fee_plus : 0;
      setValue('leave', (getValues('drag') * feePlus) / 100);
    }
    setCalcLeave(!enable);
  };

  // En celular van fijos al pie, fuera del form (por eso `form`); en desktop, al final del form.
  const actions = (
    <Flex className="justify-center gap-2 md:mt-6 flex-col sm:flex-row w-full md:px-4">
      <IconButton
        label={isPending ? 'Generando…' : 'Generar Liquidación'}
        type="submit"
        form={FORM_ID}
        variant="success"
        disabled={isPending}
        className="w-full uppercase max-md:min-h-11"
      />
      <IconButton
        label="Cancelar"
        type="button"
        onClick={handleClose}
        disabled={isPending}
        variant="destructive"
        className="w-full max-md:min-h-11"
      />
    </Flex>
  );

  return (
    <Modal
      title={`Liquidar ${currentAccount?.user_name}-${currentAccount?.user_number} del día ${dayjs(currentAccount?.date).format('DD-MM-YYYY')}`}
      isOpen
      onClose={handleClose}
      mobileFull
      footer={isMobile ? actions : undefined}
      // md: en desktop scrollea el modal entero (el cuerpo no tiene scroll propio)
      className="flex flex-col items-center !max-w-[95vw] sm:!max-w-[90vw] md:!max-w-[980px] w-full m-auto bg-[#060813] pt-4 sm:pt-6 md:pt-[36px] md:overflow-y-auto md:[&>[data-slot=dialog-body]]:flex-none md:[&>[data-slot=dialog-body]]:overflow-visible"
    >
      <FormProvider {...methods}>
        {/* md:w-fit: en desktop el form mide lo que su contenido, centrado */}
        <form
          id={FORM_ID}
          onSubmit={(e) => void handleSubmit(onSubmit)(e)}
          className="w-full md:mx-auto md:w-fit md:max-w-full"
        >
          <fieldset
            disabled={isPending}
            className="min-w-0 max-md:grid max-md:grid-cols-2 max-md:items-end max-md:gap-x-2 md:flex md:justify-center md:gap-3 max-md:[&_input]:h-11 max-md:[&_input]:text-base"
          >
            <FlexCol className="items-between pt-2 max-md:contents [&>div]:max-md:flex-col [&>div]:max-md:items-stretch">
              <LabelInputForm<ICurrentAccountEntityFront> name="pass" label="Pase" type="number" />
              <LabelInputForm<ICurrentAccountEntityFront>
                name="cashier_commission"
                label={`Comisión`}
                type="number"
                readOnly
              />
              <LabelInputForm<ICurrentAccountEntityFront>
                name="successes"
                label="Aciertos"
                type="number"
              />
              <LabelInputForm<ICurrentAccountEntityFront>
                name="claims"
                label="Reclamos"
                type="number"
              />
              <LabelInputForm<ICurrentAccountEntityFront>
                name="bills"
                label="Gastos"
                type="number"
              />
              <LabelInputForm<ICurrentAccountEntityFront>
                name="revenue"
                label="Deja"
                type="number"
              />
            </FlexCol>

            <FlexCol className="items-between pt-2 max-md:contents [&>div]:max-md:flex-col [&>div]:max-md:items-stretch">
              <LabelInputForm<ICurrentAccountEntityFront>
                name="previous_balance"
                label="Saldo Anterior"
                type="number"
              />
              <LabelInputForm<ICurrentAccountEntityFront>
                name="collections"
                label="Cobro al pasador"
                type="number"
              />
              <LabelInputForm<ICurrentAccountEntityFront>
                name="paid"
                label="Pago al pasador"
                type="number"
              />
              <LabelInputForm<ICurrentAccountEntityFront>
                name="previous_drag"
                label="Arrastre anterior"
                type="number"
              />
              <LabelInputForm<ICurrentAccountEntityFront>
                name="drag"
                label="Arrastre nuevo"
                type="number"
              />
              <Flex className="items-center gap-1 sm:gap-3 px-1 py-1 max-md:col-span-2 max-md:!flex-row max-md:!items-center">
                <Checkbox
                  id="liquidate-leave"
                  checked={calcLeave}
                  onClick={() => handleCalcLeave(calcLeave)}
                  className="border-white bg-white"
                />
                <Label
                  htmlFor="liquidate-leave"
                  className="max-md:flex max-md:min-h-11 max-md:flex-1 max-md:items-center max-md:pl-2"
                >
                  Liquidar deje
                </Label>
              </Flex>
              {calcLeave && (
                <Flex className="items-center gap-1 sm:gap-3 ml-4 max-md:col-span-2 max-md:!flex-row max-md:!items-center">
                  <Checkbox
                    id="leave-in-subtotal"
                    checked={leaveInSubtotal}
                    onClick={() => setLeaveInSubtotal((v) => !v)}
                  />
                  <Label
                    htmlFor="leave-in-subtotal"
                    className="text-white/80 text-sm max-md:flex max-md:min-h-11 max-md:flex-1 max-md:items-center max-md:pl-2"
                  >
                    Descontar del subtotal
                  </Label>
                </Flex>
              )}
              <LabelInputForm<ICurrentAccountEntityFront> name="leave" label="Deje" type="number" />
            </FlexCol>
          </fieldset>

          <Flex className="gap-1 md:gap-3 flex-col md:flex-row mt-2">
            <FlexCol className="flex-1 min-w-0">
              <span className="text-nowrap text-sm mb-1">Tickets a liquidar</span>
              <div className="md:h-60 md:overflow-y-auto">
                <Table className="overflow-hidden">
                  <TableHeader className="border overflow-hidden">
                    <TableRow>
                      <TableHead>Número </TableHead>
                      <TableHead>Monto </TableHead>
                    </TableRow>
                  </TableHeader>

                  <TableBody className="border">
                    {isLoadingTickets ? (
                      <TableRow>
                        <TableCell colSpan={3}>
                          <SkeletonList />
                        </TableCell>
                      </TableRow>
                    ) : tickets?.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={14} className="text-center">
                          <FlexCol className="items-center justify-center gap-1">
                            <Text size="lg" weight="semibold">
                              No se encontraron tickets
                            </Text>
                          </FlexCol>
                        </TableCell>
                      </TableRow>
                    ) : (
                      tickets?.map((ticket: ITicketEntityFront) => (
                        <TableRow key={ticket.ticket_id}>
                          <TableCell>{ticket.ticket_number}</TableCell>
                          <TableCell>{ticket.total}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </FlexCol>
            <FlexCol className="flex-1 min-w-0">
              <span className="text-nowrap text-sm mb-1">Aciertos a liquidar</span>
              <div className="md:h-60 md:overflow-y-auto overflow-x-auto">
                <Table className="overflow-hidden">
                  <TableHeader className="border overflow-hidden">
                    <TableRow>
                      <TableHead>Jugada </TableHead>
                      <TableHead>Monto</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Quiniela </TableHead>
                      <TableHead>Turno</TableHead>
                      <TableHead>Aciertos</TableHead>
                      <TableHead>Premio</TableHead>
                    </TableRow>
                  </TableHeader>

                  <TableBody className="border">
                    {isLoadingBets ? (
                      <TableRow>
                        <TableCell colSpan={3}>
                          <SkeletonList />
                        </TableCell>
                      </TableRow>
                    ) : bets?.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={14} className="text-center">
                          <FlexCol className="items-center justify-center gap-1">
                            <Text size="lg" weight="semibold">
                              No se encontraron jugadas ganadoras
                            </Text>
                          </FlexCol>
                        </TableCell>
                      </TableRow>
                    ) : (
                      bets?.map((bet: IBetEntityFront) => (
                        <TableRow key={bet.ticket_id}>
                          <TableCell>{bet.number}</TableCell>
                          <TableCell>{bet.amount}</TableCell>
                          <TableCell>{betPlaceDictionary[bet.place]}</TableCell>
                          <TableCell>{bet.lottery.name}</TableCell>
                          <TableCell>{bet.schedule.name}</TableCell>
                          <TableCell>{bet.hits}</TableCell>
                          <TableCell>{bet.prize}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </FlexCol>
          </Flex>
          {!isMobile && actions}
        </form>
      </FormProvider>
    </Modal>
  );
};

// El contenido se monta al abrir: cada apertura arranca con los datos de la cuenta
const UserCurrentAccountModal = ({ isOpen, ...props }: UserCurrentAccountModalProps) =>
  isOpen ? <UserLiquidationDialog {...props} /> : null;

export default UserCurrentAccountModal;
