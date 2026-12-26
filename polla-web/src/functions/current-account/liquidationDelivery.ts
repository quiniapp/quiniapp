import { looseFileNames, shouldZipImages, zipFiles } from '@/lib/liquidationZip';
import { isMobileDevice, shareFile } from '../printPdf';
import { shareFiles } from '../shareFiles';

/**
 * Entrega de las liquidaciones exportadas. PDF, o imagen en la computadora: un
 * ZIP. Imagen en el celular: las imágenes sueltas por la hoja de compartir (si
 * el navegador no puede, o son demasiadas, el ZIP).
 */

export type LiquidationFormat = 'pdf' | 'image';

export interface PreparedLiquidation {
  zipName: string;
  format: LiquidationFormat;
  /** `path` es la ruta dentro del ZIP. */
  files: { path: string; blob: Blob }[];
}

export type DeliveryResult = 'shared' | 'downloaded' | 'blocked' | 'cancelled';

/** Aviso de lo entregado (siempre que se descarga es el ZIP); null si no se entregó. */
export const deliveryMessage = (result: DeliveryResult) =>
  result === 'shared'
    ? 'Liquidaciones compartidas'
    : result === 'downloaded'
      ? 'ZIP descargado: buscalo en Descargas'
      : null;

/** Archivos ya preparados de los elegidos (pasadores o grupos). */
export interface PreparingProgress {
  done: number;
  total: number;
}

/** "Preparando 3 de 23…"; con uno solo queda `fallback` (solo parpadearía). */
export const preparingLabel = (progress: PreparingProgress | null, fallback: string) =>
  progress && progress.total > 1 ? `Preparando ${progress.done} de ${progress.total}…` : fallback;

const shareZip = async ({ files, zipName }: PreparedLiquidation, isAbandoned?: () => boolean) => {
  const zip = await zipFiles(
    await Promise.all(
      files.map(async ({ path, blob }) => ({
        path,
        data: new Uint8Array(await blob.arrayBuffer()),
      }))
    )
  );
  // Armar el ZIP tarda: la pantalla pudo cerrarse mientras tanto.
  if (isAbandoned?.()) return 'cancelled';
  return shareFile(zip, zipName, undefined, 'application/zip');
};

/**
 * `'blocked'`: el navegador pidió un toque nuevo para compartir (Safari lo
 * exige si pasó mucho desde el toque original): hay que reintentar con
 * `deliverLiquidation` sin preparar de nuevo. Con `retry` (ya es un toque nuevo) un
 * segundo bloqueo es definitivo: se entrega el ZIP en vez de volver a `blocked`.
 * Si `isAbandoned` (se cerró la pantalla) no abre la hoja ni descarga.
 */
export const deliverLiquidation = async (
  prepared: PreparedLiquidation,
  { retry = false, isAbandoned }: { retry?: boolean; isAbandoned?: () => boolean } = {}
): Promise<DeliveryResult> => {
  if (isAbandoned?.()) return 'cancelled';
  if (prepared.format === 'image' && isMobileDevice()) {
    const names = looseFileNames(prepared.files.map((f) => f.path));
    const files = prepared.files.map((f, i) => new File([f.blob], names[i], { type: 'image/png' }));
    if (!shouldZipImages(files) && navigator.canShare?.({ files })) {
      // Sin bajar las imágenes una por una: si falla, el ZIP.
      const result = await shareFiles(files, { fallbackDownload: false });
      if (result === 'blocked' && !retry) return 'blocked';
      if (result === 'cancelled' || result === 'shared') return result;
    }
  }
  return shareZip(prepared, isAbandoned);
};
