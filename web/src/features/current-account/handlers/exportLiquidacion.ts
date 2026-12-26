import { QueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import type { ICurrentAccountEntityFront } from '@helper/types/current_account.type';
import type { IOrganizationEntityFront } from '@helper/types/organization.type';
import { isMobileDevice } from '@/functions/isMobileDevice';
import { renderLiquidationImage } from '@/functions/liquidationImage';
import { buildUserSlipPDF } from '@/functions/printLiquidationCashier';
import { downloadFiles, shareFiles } from '@/functions/shareFiles';
import { cashierSlipImagePages } from '@/lib/liquidationImageLines';
import {
  liquidationPagePaths,
  quinielaLiquidationPdfName,
  quinielaLiquidationZipEntries,
  quinielaLiquidationZipName,
  zipFiles,
  type LiquidationFormat,
} from '@/lib/liquidationZip';
import { yieldToMain } from '@/lib/yieldToMain';
import { fetchCurrentAccountData, fetchWinningBetsForAccount } from './shared';

/**
 * Las cuentas para elegir en "Exportar liquidación" (todas: las que no tienen
 * movimiento vienen sin tildar). `null` si no hay ninguna o falló la carga.
 */
export async function loadLiquidationAccounts(
  queryClient: QueryClient,
  date: string | null
): Promise<ICurrentAccountEntityFront[] | null> {
  try {
    const accounts = await fetchCurrentAccountData(queryClient, date);
    if (!accounts?.length) {
      toast.error('No hay cuentas a liquidar.');
      return null;
    }
    return accounts;
  } catch (e) {
    console.error(e);
    toast.error('Error cargando las cuentas.');
    return null;
  }
}

/**
 * Exportar liquidación: por cada pasador elegido su PDF o sus imágenes, todo en
 * un ZIP `quiniela_liquidaciones_DD-MM-YYYY` con una carpeta por grupo. En el
 * celular se comparte; en la computadora, o si el navegador no deja compartir,
 * se descarga. True si se entregó (false si falló o se canceló el compartir).
 * Si falla un pasador no se entrega nada. `onProgress` cuenta pasadores.
 */
export async function exportLiquidacion(
  queryClient: QueryClient,
  accounts: ICurrentAccountEntityFront[],
  date: string | null,
  groups: IOrganizationEntityFront[],
  {
    format,
    onProgress,
  }: { format: LiquidationFormat; onProgress?: (done: number, total: number) => void }
): Promise<boolean> {
  try {
    // Un group_id que no es un grupo de la lista (la organización) va a "Sin grupo".
    const groupName = new Map(groups.map((group) => [group.organization_id, group.name]));
    const zipDate = date ?? accounts[0].date;
    const zipName = quinielaLiquidationZipName(zipDate);

    const sheets = accounts.map((account) => {
      const pdfName = quinielaLiquidationPdfName(
        account.user_number,
        account.user_name,
        account.date
      );
      return {
        account,
        fileName: format === 'image' ? pdfName.replace(/\.pdf$/, '.png') : pdfName,
        groupName: account.group_id ? groupName.get(account.group_id) : undefined,
        date: account.date,
      };
    });

    const entries = quinielaLiquidationZipEntries(sheets, zipName);
    const taken = new Set(entries.map((entry) => entry.path));
    const files: { path: string; data: Uint8Array }[] = [];
    for (const [index, { path, item }] of entries.entries()) {
      const bets = await fetchWinningBetsForAccount(queryClient, item.account);
      if (format === 'image') {
        const pages = cashierSlipImagePages({ account: item.account, bets });
        const paths = liquidationPagePaths(path, pages.length, taken);
        // De a una: cada canvas se libera antes de armar el siguiente.
        for (const [page, lines] of pages.entries()) {
          const blob = await renderLiquidationImage(lines);
          files.push({ path: paths[page]!, data: new Uint8Array(await blob.arrayBuffer()) });
        }
      } else {
        const { doc } = await buildUserSlipPDF({
          account: item.account,
          date: item.account.date,
          bets,
        });
        files.push({ path, data: new Uint8Array(doc.output('arraybuffer')) });
      }
      onProgress?.(index + 1, entries.length);
      // Deja pintar el avance antes del pasador siguiente.
      await yieldToMain();
    }

    const blob = await zipFiles(files);
    const file = new File([blob], zipName, { type: 'application/zip' });
    let shared = false;
    if (isMobileDevice()) {
      const result = await shareFiles([file]);
      if (result === 'cancelled') return false;
      shared = result === 'shared';
      // Safari pide un toque nuevo si armar el ZIP tardó: se descarga, como en la Polla.
      if (result === 'blocked') downloadFiles([file]);
    } else downloadFiles([file]);
    toast.success(shared ? 'ZIP compartido' : 'ZIP descargado: buscalo en Descargas');
    return true;
  } catch (e) {
    console.error(e);
    toast.error('Error exportando liquidaciones.');
    return false;
  }
}
