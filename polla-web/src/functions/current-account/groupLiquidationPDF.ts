import dayjs from 'dayjs';
import { liquidationZipEntries } from '@helper/functions/liquidationZip';
import type { CellInput } from 'jspdf-autotable';
import {
  GroupLiquidationSheet,
  groupLiquidationLabel,
  groupLiquidationPaidMark,
  groupLiquidationRows,
} from '@/lib/groupLiquidation';
import { groupLiquidationImageLines } from '@/lib/liquidationImageLines';
import { groupLiquidationFileName, zipRootFolder } from '@/lib/liquidationZip';
import { yieldToMain } from '@/lib/yieldToMain';
import { downloadPdfBlob, shareFile } from '../printPdf';
import type { LiquidationFormat, PreparedLiquidation } from './liquidationDelivery';
import { renderLiquidationImage } from './liquidationImage';
import {
  PdfDoc,
  addFooterPageNumbers,
  getPDFDeps,
  gridTableOptions,
  lastTableY,
} from './pdf-shared';

/**
 * Hoja de liquidación de un grupo en una edición (A4 vertical, una por grupo):
 * lo que dejaron los pasadores, los gastos, el total y lo que va al admin y al
 * capitalista. Al liquidar se bajan todas juntas en un ZIP.
 */

const FONT = 11;
const MARGIN = { left: 14, right: 14 };

/** Hoja de un grupo: encabezado con organización y edición, y la tabla de renglones. */
export async function buildGroupLiquidationPDF(sheet: GroupLiquidationSheet) {
  const { jsPDF, autoTable } = await getPDFDeps();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as PdfDoc;
  const pageWidth = doc.internal.pageSize.getWidth();
  const width = pageWidth - MARGIN.left - MARGIN.right;

  doc.setProperties({
    title: groupLiquidationFileName(sheet.group, sheet.date, 'pdf', sheet.special),
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(sheet.orgName, MARGIN.left, 16);
  doc.text(`Edición ${sheet.editionTitle}`, pageWidth - MARGIN.right, 16, { align: 'right' });
  doc.setFontSize(12);
  doc.text(`Liquidación ${groupLiquidationLabel(sheet.group)}`, MARGIN.left, 24);
  doc.text(dayjs(sheet.date).format('DD/MM/YYYY'), pageWidth - MARGIN.right, 24, {
    align: 'right',
  });
  doc.setFont('helvetica', 'normal');

  const body: CellInput[][] = groupLiquidationRows(sheet.account).map((row) => [
    row.label,
    { content: row.value, styles: { halign: 'right' } },
  ]);
  autoTable(doc, {
    ...gridTableOptions({
      fontSize: FONT,
      cellPadding: 2,
      margin: MARGIN,
      width,
      columnStyles: { 0: { cellWidth: width - 50 }, 1: { cellWidth: 50 } },
    }),
    body,
    startY: 32,
  });

  const paidMark = groupLiquidationPaidMark(sheet.account);
  if (paidMark) {
    const finalY = lastTableY(doc, 32);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text(paidMark, MARGIN.left + width / 2, finalY + 12, { align: 'center' });
    doc.setFont('helvetica', 'normal');
  }

  addFooterPageNumbers(doc);
  return doc;
}

/**
 * Ruta de cada hoja dentro del ZIP: `raíz/polla_Grupo N - Nombre DD-MM-YYYY.ext`, sin
 * carpetas por grupo. Ordenadas por número de grupo; las sin número, al final.
 */
export const groupLiquidationZipEntries = (
  sheets: GroupLiquidationSheet[],
  zipName: string,
  ext: 'pdf' | 'png'
) => {
  const byNumber = [...sheets].sort(
    (a, b) =>
      (a.group.number ?? Number.POSITIVE_INFINITY) - (b.group.number ?? Number.POSITIVE_INFINITY)
  );
  return liquidationZipEntries(
    byNumber.map((sheet) => ({
      sheet,
      fileName: groupLiquidationFileName(sheet.group, sheet.date, ext, sheet.special),
    })),
    zipRootFolder(zipName)
  ).map(({ path, item }) => ({ path, item: item.sheet }));
};

/**
 * Un archivo por grupo (PDF o imagen) con su ruta en el ZIP;
 * `deliverLiquidation` lo entrega. Devuelve null si no hay hojas (no arma un
 * ZIP vacío).
 */
export async function prepareGroupLiquidations(params: {
  sheets: GroupLiquidationSheet[];
  zipName: string;
  format: LiquidationFormat;
  /** Grupos (hojas) ya preparados. */
  onProgress?: (done: number, total: number) => void;
}): Promise<PreparedLiquidation | null> {
  if (params.sheets.length === 0) return null;

  const entries = groupLiquidationZipEntries(
    params.sheets,
    params.zipName,
    params.format === 'image' ? 'png' : 'pdf'
  );
  const files: PreparedLiquidation['files'] = [];
  for (const [index, { path, item }] of entries.entries()) {
    const blob =
      params.format === 'image'
        ? await renderLiquidationImage(groupLiquidationImageLines(item))
        : (await buildGroupLiquidationPDF(item)).output('blob');
    files.push({ path, blob });
    params.onProgress?.(index + 1, entries.length);
    // Deja pintar el avance antes de la hoja siguiente.
    await yieldToMain();
  }
  return { zipName: params.zipName, format: params.format, files };
}

/** Una sola hoja: baja el PDF suelto, sin ZIP. */
export async function downloadGroupLiquidationPDF(sheet: GroupLiquidationSheet) {
  const doc = await buildGroupLiquidationPDF(sheet);
  downloadPdfBlob(
    doc.output('blob'),
    groupLiquidationFileName(sheet.group, sheet.date, 'pdf', sheet.special)
  );
}

/**
 * La misma hoja para "Imprimir": en el celular abre la hoja de compartir (si no
 * se puede, la baja; cancelar no hace nada) y en la computadora la baja.
 */
export async function shareGroupLiquidationPDF(sheet: GroupLiquidationSheet) {
  const doc = await buildGroupLiquidationPDF(sheet);
  await shareFile(
    doc.output('blob'),
    groupLiquidationFileName(sheet.group, sheet.date, 'pdf', sheet.special),
    undefined,
    'application/pdf'
  );
}
