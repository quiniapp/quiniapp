/* eslint-disable react-refresh/only-export-components -- el selector, su hook y el texto del botón van juntos */
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { createDeliveryGuard } from '@/functions/current-account/deliveryGuard';
import {
  type LiquidationFormat,
  type PreparedLiquidation,
  type PreparingProgress,
  deliverLiquidation,
} from '@/functions/current-account/liquidationDelivery';
import { ModeToggle } from './shared';

const FORMAT_OPTIONS = [
  ['pdf', 'PDF'],
  ['image', 'Imagen'],
] as const;

/** "Formato: PDF | Imagen" de las liquidaciones que se exportan. */
export const LiquidationFormatToggle = ({
  value,
  onChange,
  id = 'liquidation-format',
  disabled,
}: {
  value: LiquidationFormat;
  onChange: (format: LiquidationFormat) => void;
  id?: string;
  /** Mientras se preparan los archivos el formato no cambia. */
  disabled?: boolean;
}) => (
  <ModeToggle<LiquidationFormat>
    id={id}
    label="Formato"
    className="max-md:[&_button]:min-h-11"
    disabled={disabled}
    value={value}
    onChange={onChange}
    options={FORMAT_OPTIONS}
  />
);

/** "Exportar 3 PDFs" / "Exportar 1 imagen". */
export const exportActionLabel = (count: number, format: LiquidationFormat) =>
  format === 'image'
    ? `Exportar ${count} ${count === 1 ? 'imagen' : 'imágenes'}`
    : `Exportar ${count} ${count === 1 ? 'PDF' : 'PDFs'}`;

/**
 * Prepara y entrega las liquidaciones. En el celular, si el navegador pide un
 * toque nuevo para compartir las imágenes (`blocked`), lo ya preparado queda en
 * `pending` y `retry` lo comparte sin volver a prepararlo. El aviso de lo
 * entregado sale de acá: quien lo usa no avisa de nuevo. `progress` es el avance
 * mientras `run` prepara los archivos. Si mientras tanto cambió lo que se
 * exporta o se cerró la pantalla, decide `createDeliveryGuard`.
 */
export const useLiquidationDelivery = () => {
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PreparedLiquidation | null>(null);
  const [progress, setProgress] = useState<PreparingProgress | null>(null);
  const [guard] = useState(createDeliveryGuard);
  useEffect(() => {
    guard.setMounted(true);
    return () => guard.setMounted(false);
  }, [guard]);

  const deliver = useCallback(
    async (
      ticket: NonNullable<ReturnType<typeof guard.start>>,
      prepared: PreparedLiquidation,
      retry = false
    ) => {
      const { isAbandoned } = ticket;
      const result = await deliverLiquidation(prepared, { retry, isAbandoned });
      const settled = ticket.settle(result, prepared);
      // Bloqueado o cancelado: queda para tocar Compartir de nuevo.
      setPending(settled.pending);
      if (settled.message) toast.success(settled.message);
      else if (result === 'blocked' && settled.pending) {
        toast('Tocá Compartir para enviar las imágenes');
      }
      return settled.delivered;
    },
    [guard]
  );

  /** Devuelve true si se entregó; false si no hay nada para exportar o quedó pendiente. */
  const run = useCallback(
    async (
      prepare: (
        onProgress: (done: number, total: number) => void
      ) => Promise<PreparedLiquidation | null>
    ) => {
      const ticket = guard.start();
      if (!ticket) return false;
      setBusy(true);
      try {
        const prepared = await prepare((done, total) => setProgress({ done, total }));
        if (!prepared) return false;
        return await deliver(ticket, prepared);
      } finally {
        guard.finish();
        setProgress(null);
        setBusy(false);
      }
    },
    [deliver, guard]
  );

  const retry = useCallback(async () => {
    if (!pending) return false;
    const ticket = guard.start();
    if (!ticket) return false;
    setBusy(true);
    try {
      // Ya es un toque nuevo: si vuelve a bloquear, se entrega el ZIP.
      return await deliver(ticket, pending, true);
    } catch (error) {
      console.error(error);
      toast.error('No se pudieron compartir las liquidaciones');
      return false;
    } finally {
      guard.finish();
      setBusy(false);
    }
  }, [deliver, guard, pending]);

  /** Descarta lo preparado (cambió el formato o lo que se exporta). */
  const reset = useCallback(() => {
    guard.invalidate();
    setPending(null);
  }, [guard]);

  return { busy, pending, progress, run, retry, reset };
};
