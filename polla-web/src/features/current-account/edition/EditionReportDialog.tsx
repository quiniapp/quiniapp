import { useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { toast } from 'react-hot-toast';
import { IPollaGroupEntityFront } from '@helper/polla/types/catalog.type';
import {
  IPollaEditionAccountListItem,
  IPollaEditionAccountRow,
  isPollaSpecialEdition,
  pollaEditionTitle,
} from '@helper/polla/types/game.type';
import { useDrawCatalogs } from '@/hooks/fetchs/useCatalogs';
import { useEditionAccountList } from '@/hooks/fetchs/usePollaData';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  downloadDailyAccountsPDF,
  downloadDailySummaryPDF,
} from '@/functions/current-account/accountTablePDF';
import {
  type LiquidationFormat,
  preparingLabel,
} from '@/functions/current-account/liquidationDelivery';
import {
  type LiquidationSlipSheet,
  prepareLiquidationSlips,
} from '@/functions/current-account/liquidationSlipPDF';
import { editionZipFolder, liquidationZipName } from '@/lib/liquidationZip';
import {
  printDailyTotalsTicket,
  printRangeTotalsTicket,
  printSubtotalsDayTicket,
  printSubtotalsRangeTicket,
} from '@/functions/current-account/totalsTicket';
import {
  editionAccountView,
  editionFileTag,
  editionLiquidationDate,
  hasEditionMovement,
  reportEditionsInRange,
} from '@/lib/editionAccount';
import { groupFileLabel, pollaDailyReportName, pollaDailyReportTitle } from '@/lib/exportNames';
import { todayIso } from '@/lib/dates';
import { MOBILE_CHECKBOX, MOBILE_FIELD } from '@/lib/mobileForm';
import { cn } from '@/lib/utils';
import {
  fetchEditionAccounts,
  fetchEditionTotals,
  fetchExpenses,
  fetchOrganizationName,
} from '../fetchers';
import { ALL_GROUPS } from '../format';
import { CashierPickDialog } from '../dialogs/ExportLiquidationsDialog';
import {
  LiquidationFormatToggle,
  exportActionLabel,
  useLiquidationDelivery,
} from '../dialogs/LiquidationFormat';
import { DateField, GroupSelect, ModeToggle } from '../dialogs/shared';
import { EditionExpensesEditor } from './EditionExpensesEditor';
import { useCashierCode } from './useCashierCode';

/** Qué reporte arma el diálogo. `liquidation` es "Exportar liquidación" (hojas por pasador). */
export type EditionReportKind = 'daily' | 'collections' | 'summary' | 'subtotals' | 'liquidation';

type Scope = 'one' | 'many';

const COPY: Record<EditionReportKind, { title: string; description: string; action: string }> = {
  daily: {
    title: 'Exportar diario',
    description: 'Planilla con la cuenta de cada pasador en la edición, o un renglón por edición.',
    action: 'Generar PDF',
  },
  liquidation: {
    title: 'Exportar liquidación',
    description:
      'Una hoja por pasador, en un ZIP. Con varias ediciones van las hojas de los pasadores con movimiento de cada una, en una carpeta por edición.',
    action: 'Exportar',
  },
  collections: {
    title: 'Exportar cobros y pagos',
    description: 'Ticket con lo que cobraste y pagaste a cada pasador y los gastos de la edición.',
    action: 'Generar ticket',
  },
  summary: {
    title: 'Resumen cuenta corriente',
    description:
      'Planilla de la edición (por pasador, si elegís un grupo) o un renglón por cada edición elegida.',
    action: 'Generar PDF',
  },
  subtotals: {
    title: 'Exportar subtotales',
    description:
      'Ticket con el subtotal de cada pasador en la edición, o de cada edición elegida, con el % del capitalista.',
    action: 'Generar ticket',
  },
};

const SCOPE_OPTIONS = [
  ['one', 'Una edición'],
  ['many', 'Varias ediciones'],
] as const;

interface EditionReportDialogProps {
  kind: EditionReportKind;
  /** La edición abierta en el detalle. */
  edition: IPollaEditionAccountListItem;
  /** Su título (`pollaEditionTitle`): encabezado y nombre de los archivos. */
  title: string;
  groups: IPollaGroupEntityFront[];
  organizationId: string | null;
  onClose: () => void;
}

/**
 * Los reportes de la cuenta corriente por edición. "Una edición" usa la
 * abierta en el detalle; "Varias ediciones" lista con casillas las que
 * empiezan entre Desde y Hasta, sin las de carga abierta, y arma un renglón
 * por edición.
 */
export const EditionReportDialog = ({
  kind,
  edition: item,
  title,
  groups,
  organizationId,
  onClose,
}: EditionReportDialogProps) => {
  const { edition } = item;
  const { cashierCode, groupById } = useCashierCode();
  const catalogs = useDrawCatalogs(organizationId);

  const today = todayIso();
  const [scope, setScope] = useState<Scope>('one');
  const [from, setFrom] = useState(() => {
    const monthStart = dayjs(edition.start_date).startOf('month').format('YYYY-MM-DD');
    return monthStart < today ? monthStart : today;
  });
  const [to, setTo] = useState(today);
  // Las ediciones que empiezan en el rango, sin contadores (hasta 200).
  const { data: list } = useEditionAccountList({
    polla_organization_id: organizationId ?? undefined,
    from,
    to,
    counts: false,
    limit: 200,
  });
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [groupId, setGroupId] = useState(ALL_GROUPS);
  const [percentage, setPercentage] = useState('50');
  const [printing, setPrinting] = useState(false);
  const [picking, setPicking] = useState<IPollaEditionAccountRow[] | null>(null);
  const [format, setFormat] = useState<LiquidationFormat>('pdf');
  const delivery = useLiquidationDelivery();

  const effectiveGroupId = groupId === ALL_GROUPS ? null : groupId;
  const groupName = groups.find((g) => g.polla_group_id === effectiveGroupId)?.name;
  // Filtro de grupo para el nombre del ZIP (solo si el grupo elegido está en el catálogo).
  const selectedGroup = effectiveGroupId ? groupById.get(effectiveGroupId) : undefined;
  const zipGroupFilter = selectedGroup ? { number: selectedGroup.number } : undefined;
  // "Polla semanal" o "Polla plus" en el nombre del parte diario y del ZIP.
  const special = isPollaSpecialEdition(edition);
  const copy = COPY[kind];
  const many = scope === 'many';
  const editionId = edition.polla_edition_id;
  const hasExpenses = !many && (kind === 'collections' || kind === 'subtotals');
  const hasPercentage = (kind === 'collections' && many) || kind === 'subtotals';
  // También en Exportar liquidación: opcional, "Todos los grupos" por defecto.
  const hasGroup = groups.length > 0;

  // Sin las de carga abierta: ni en la lista ni en lo que se exporta.
  const inRange = useMemo(
    () => reportEditionsInRange(list?.data ?? [], from, to),
    [list, from, to]
  );
  const checked = inRange.filter((entry) => !unchecked.has(entry.edition.polla_edition_id));
  const toggle = (id: string, on: boolean) =>
    setUnchecked((prev) => {
      const next = new Set(prev);
      if (on) next.delete(id);
      else next.add(id);
      return next;
    });

  const titleOf = (entry: IPollaEditionAccountListItem) =>
    pollaEditionTitle(entry.edition, catalogs);

  /** Un ZIP con las hojas de los pasadores con movimiento de cada edición tildada, sin pedir la lista. */
  const exportManySlips = async () => {
    const sheets: LiquidationSlipSheet[] = [];
    for (const entry of checked) {
      const entryTitle = titleOf(entry);
      const accounts = await fetchEditionAccounts(entry.edition.polla_edition_id, {
        polla_group_id: effectiveGroupId,
      });
      // Cada edición con la fecha de su liquidación.
      const date = editionLiquidationDate(accounts, entry.liquidated_at);
      for (const row of accounts.filter(hasEditionMovement)) {
        sheets.push({
          account: editionAccountView(row, entry.edition),
          cashierCode: cashierCode(row),
          group: row.polla_group_id ? groupById.get(row.polla_group_id) : undefined,
          date,
          edition: {
            key: entry.edition.polla_edition_id,
            folder: editionZipFolder(entry.edition.start_date, entryTitle),
          },
          headerLabel: entryTitle,
        });
      }
    }
    if (sheets.length === 0) {
      toast.error('Ninguna edición tiene pasadores con movimiento');
      return false;
    }
    return delivery.run((onProgress) =>
      prepareLiquidationSlips({
        onProgress,
        sheets,
        zipName: liquidationZipName({ kind: 'range', from, to }, zipGroupFilter),
        format,
      })
    );
  };

  const printOne = async () => {
    const accounts = await fetchEditionAccounts(editionId, { polla_group_id: effectiveGroupId });
    if (!accounts.length) {
      toast.error('Sin datos para esa edición');
      return false;
    }
    if (kind === 'liquidation') {
      setPicking(accounts);
      return false;
    }

    const views = accounts.map((row) => editionAccountView(row, edition));
    const fileTag = editionFileTag(title);
    const date = edition.end_date;

    if (kind === 'daily' || kind === 'summary') {
      return downloadDailyAccountsPDF({
        date,
        rows: views,
        title: kind === 'summary' ? 'Resumen Cuenta Corriente' : pollaDailyReportTitle({ special }),
        groupName,
        periodText: title,
        fileTag,
        // El parte diario lleva la fecha de la liquidación de la edición.
        fileName:
          kind === 'daily'
            ? pollaDailyReportName({
                special,
                date: editionLiquidationDate(accounts, item.liquidated_at),
                group: groupFileLabel(selectedGroup ?? (groupName ? { name: groupName } : null)),
              })
            : undefined,
      });
    }

    const orgName = await fetchOrganizationName(organizationId);
    const expenses = (
      await fetchExpenses({
        polla_edition_id: editionId,
        polla_group_id: effectiveGroupId,
        polla_organization_id: organizationId,
      })
    ).map((e) => ({ nombre: e.name, monto: Number(e.amount) }));

    if (kind === 'collections') {
      return printDailyTotalsTicket({
        data: views,
        date,
        orgName,
        groupName,
        expenses,
        periodText: title,
        fileTag,
      });
    }
    return printSubtotalsDayTicket({
      data: views,
      date,
      orgName,
      groupName,
      expenses,
      percentage: Number(percentage) || 0,
      periodText: title,
      fileTag,
    });
  };

  const printMany = async () => {
    if (from > to) {
      toast.error('La fecha desde tiene que ser anterior a la fecha hasta');
      return false;
    }
    if (checked.length === 0) {
      toast.error('Elegí al menos una edición');
      return false;
    }
    if (kind === 'liquidation') return exportManySlips();

    // Cada renglón lleva el título de su edición: dos que empiezan el mismo
    // día (la regular y la especial) no se confunden.
    const titles = new Map(
      checked.map((entry) => [entry.edition.polla_edition_id, titleOf(entry)])
    );
    const totals = (
      await fetchEditionTotals(
        checked.map((entry) => entry.edition.polla_edition_id),
        effectiveGroupId,
        organizationId
      )
    ).map((row) => ({ ...row, label: titles.get(row.polla_edition_id) }));
    if (!totals.length) {
      toast.error('Sin datos para esas ediciones');
      return false;
    }

    if (kind === 'daily' || kind === 'summary') {
      return downloadDailySummaryPDF({
        from,
        to,
        totals,
        groupName,
        ...(kind === 'daily' && {
          title: pollaDailyReportTitle({}),
          fileName: pollaDailyReportName({
            date: from,
            to,
            group: groupFileLabel(selectedGroup ?? (groupName ? { name: groupName } : null)),
          }),
        }),
      });
    }
    const orgName = await fetchOrganizationName(organizationId);
    if (kind === 'collections') {
      return printRangeTotalsTicket({
        dailyTotals: totals,
        date_from: from,
        date_to: to,
        percentage: Number(percentage) || 0,
        orgName,
        groupName,
      });
    }
    return printSubtotalsRangeTicket({
      dailySummary: totals,
      date_from: from,
      date_to: to,
      orgName,
      groupName,
      percentage: Number(percentage) || 0,
    });
  };

  const handlePrint = async () => {
    try {
      setPrinting(true);
      const done = many ? await printMany() : await printOne();
      if (done) onClose();
    } catch (error) {
      console.error(error);
      toast.error('No se pudo generar el reporte');
    } finally {
      setPrinting(false);
    }
  };

  const handleExportPicked = async (selected: IPollaEditionAccountRow[]) => {
    try {
      setPrinting(true);
      // La fecha de la liquidación sale de todos los pasadores de la edición.
      const date = editionLiquidationDate(picking ?? selected, item.liquidated_at);
      const done = await delivery.run((onProgress) =>
        prepareLiquidationSlips({
          onProgress,
          sheets: selected.map((row) => ({
            account: editionAccountView(row, edition),
            cashierCode: cashierCode(row),
            group: row.polla_group_id ? groupById.get(row.polla_group_id) : undefined,
            date,
            headerLabel: title,
          })),
          zipName: liquidationZipName({ kind: 'edition', date, special }, zipGroupFilter),
          format,
          special,
        })
      );
      if (done) onClose();
    } catch (error) {
      console.error(error);
      toast.error('No se pudieron exportar las liquidaciones');
    } finally {
      setPrinting(false);
    }
  };

  // Lo ya preparado deja de valer si cambia lo que se exportaría.
  const { reset: resetDelivery } = delivery;
  useEffect(
    () => resetDelivery(),
    [format, scope, from, to, groupId, unchecked, picking, resetDelivery]
  );

  /** Reintenta compartir las imágenes ya preparadas (el navegador pidió un toque nuevo). */
  const handleShare = () =>
    void delivery.retry().then((done) => {
      if (done) onClose();
    });

  if (picking) {
    return (
      <CashierPickDialog
        title="Exportar liquidación"
        description="Se descarga un ZIP con un archivo por pasador (PDF o imagen), en carpetas por grupo. Los que no tienen movimiento en la edición vienen sin tildar."
        items={picking}
        idOf={(row) => row.polla_user_id}
        labelOf={(row) => {
          const code = cashierCode(row);
          return `${code ? `${code} · ` : ''}${row.user_name}`;
        }}
        totalOf={(row) => row.total}
        hasMovement={hasEditionMovement}
        actionLabel={exportActionLabel}
        busyLabel="Exportando…"
        busy={printing || delivery.busy}
        progress={delivery.progress}
        format={format}
        onFormatChange={setFormat}
        onSelectionChange={delivery.reset}
        pendingShare={delivery.pending ? handleShare : undefined}
        onConfirm={handleExportPicked}
        onClose={onClose}
      />
    );
  }

  /** Mientras se genera no se cambia lo que se exporta ni se cierra. */
  const working = printing || delivery.busy;

  return (
    <Dialog open onOpenChange={(next) => !next && !working && onClose()}>
      <DialogContent mobileFull className="max-h-[90vh] max-w-[95vw] sm:max-w-[480px]">
        <DialogHeader className="shrink-0">
          <DialogTitle className="max-md:pr-8">{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>

        <DialogBody className="-m-1 flex flex-col gap-4 p-1">
          <ModeToggle<Scope>
            id="edition-report-scope"
            value={scope}
            onChange={setScope}
            options={SCOPE_OPTIONS}
            disabled={working}
          />
          {kind === 'liquidation' && (
            <LiquidationFormatToggle value={format} onChange={setFormat} disabled={working} />
          )}
          {hasGroup && (
            <GroupSelect groups={groups} value={groupId} onChange={setGroupId} disabled={working} />
          )}

          {many ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <DateField
                  id="edition-report-from"
                  label="Desde"
                  value={from}
                  onChange={setFrom}
                  disabled={working}
                />
                <DateField
                  id="edition-report-to"
                  label="Hasta"
                  value={to}
                  onChange={setTo}
                  disabled={working}
                />
              </div>
              {inRange.length === 0 ? (
                <p className="text-sm text-muted-foreground">No hay ediciones en ese rango.</p>
              ) : (
                <ul
                  className="max-h-48 shrink-0 overflow-y-auto rounded-md border p-2"
                  aria-label="Ediciones"
                >
                  {inRange.map((entry) => {
                    const id = entry.edition.polla_edition_id;
                    return (
                      <li key={id} className="flex items-center gap-2 py-1 max-md:py-0">
                        <Checkbox
                          className={MOBILE_CHECKBOX}
                          id={`edition-pick-${id}`}
                          checked={!unchecked.has(id)}
                          onCheckedChange={(on) => toggle(id, on === true)}
                          disabled={working}
                        />
                        <Label
                          htmlFor={`edition-pick-${id}`}
                          className="min-w-0 flex-1 cursor-pointer font-normal max-md:min-h-11"
                        >
                          {/* `truncate` no dibuja "…" en el Label, que es flex. */}
                          <span className="min-w-0 truncate">{titleOf(entry)}</span>
                        </Label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{title}</p>
          )}

          {hasPercentage && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="edition-report-percentage">Porcentaje del capitalista</Label>
              <Input
                id="edition-report-percentage"
                inputMode="decimal"
                className={cn('w-28', MOBILE_FIELD)}
                value={percentage}
                onChange={(e) => setPercentage(e.target.value.replace(/[^\d.]/g, ''))}
              />
            </div>
          )}

          {hasExpenses && (
            <EditionExpensesEditor
              editionId={editionId}
              groupId={effectiveGroupId}
              organizationId={organizationId}
            />
          )}
        </DialogBody>

        <DialogFooter className="shrink-0">
          <Button type="button" variant="outline" onClick={onClose} disabled={working}>
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={delivery.pending ? handleShare : handlePrint}
            disabled={working}
          >
            {working
              ? preparingLabel(delivery.progress, 'Generando…')
              : delivery.pending
                ? 'Compartir'
                : copy.action}
          </Button>
          <span role="status" aria-live="polite" className="sr-only">
            {delivery.progress ? preparingLabel(delivery.progress, 'Generando…') : ''}
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
