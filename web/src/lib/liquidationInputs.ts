/** Lo que se le manda a la API por cuenta al generar la liquidación. */
export interface editPayloadObject {
  claims?: number;
  paid?: number;
  collections?: number;
}

export type LiquidationInputKey = 'claims' | 'collections' | 'paid';

/** Lo escrito en los campos, por cuenta. Solo están los que se tocaron. */
export type RawLiquidationInputs = Record<string, Partial<Record<LiquidationInputKey, string>>>;

/** Aviso cuando la API no pudo actualizar algunas cuentas. */
export const bulkFailedMessage = (count: number) =>
  count === 1 ? 'No se pudo actualizar 1 cuenta' : `No se pudieron actualizar ${count} cuentas`;

/** Aviso de un error al guardar: el servidor pudo haber guardado antes de que se cortara. */
export const UNCONFIRMED_SAVE_MESSAGE =
  'No se pudo confirmar si se guardó. Revisá la cuenta corriente antes de repetir.';

/** Vacío es 0. */
export const isInvalidAmount = (text: string) => !Number.isFinite(Number(text));

/** Una cuenta con algún monto inválido va a `invalid` y queda fuera del `payload`. */
export function buildLiquidationPayload(raw: RawLiquidationInputs) {
  const payload = new Map<string, editPayloadObject>();
  const invalid: string[] = [];
  for (const [id, fields] of Object.entries(raw)) {
    const entries = Object.entries(fields);
    if (entries.some(([, text]) => isInvalidAmount(text))) invalid.push(id);
    else payload.set(id, Object.fromEntries(entries.map(([key, text]) => [key, Number(text)])));
  }
  return { payload, invalid };
}
