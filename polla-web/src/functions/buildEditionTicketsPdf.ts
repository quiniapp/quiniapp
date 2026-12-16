import type { EditionTicketsPdfParams } from './editionTicketsPDF';

export interface EditionTicketsPdf {
  blob: Blob;
  fileName: string;
}

/** Lo que contesta `editionTicketsPdf.worker.ts`. */
export type EditionTicketsPdfReply =
  ({ ok: true } & EditionTicketsPdf) | { ok: false; message: string };

/** El worker no arrancó o su respuesta no se pudo leer: se arma en el hilo principal. */
class WorkerUnavailableError extends Error {}

const createWorker = () =>
  new Worker(new URL('./editionTicketsPdf.worker.ts', import.meta.url), { type: 'module' });

function makeInWorker(
  params: EditionTicketsPdfParams,
  create: () => Worker
): Promise<EditionTicketsPdf> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = create();
    } catch {
      reject(new WorkerUnavailableError());
      return;
    }

    const fail = (error: Error) => {
      worker.terminate();
      reject(error);
    };

    worker.onmessage = (event: MessageEvent<EditionTicketsPdfReply>) => {
      const reply = event.data;
      if (!reply.ok) {
        fail(new Error(reply.message));
        return;
      }
      worker.terminate();
      resolve({ blob: reply.blob, fileName: reply.fileName });
    };
    // No cargó el script (navegador sin module workers, chunk de un deploy
    // anterior) o se cortó al evaluarlo.
    worker.onerror = (event) => {
      event.preventDefault();
      fail(new WorkerUnavailableError());
    };
    worker.onmessageerror = () => fail(new WorkerUnavailableError());

    try {
      worker.postMessage(params);
    } catch {
      fail(new WorkerUnavailableError());
    }
  });
}

/**
 * PDF de tickets de la edición (`makeEditionTicketsPdf`) armado en un Web
 * Worker: con miles de filas, `autoTable` bloqueaba la pantalla varios segundos
 * de una sola vez. Si el worker no arranca, se arma en el hilo principal como
 * antes; si el PDF falla adentro del worker, se rechaza con ese error (rehacerlo
 * fallaría igual y bloquearía la pantalla). `create` es para los tests.
 */
export async function buildEditionTicketsPdf(
  params: EditionTicketsPdfParams,
  create: () => Worker = createWorker
): Promise<EditionTicketsPdf> {
  try {
    return await makeInWorker(params, create);
  } catch (error) {
    if (!(error instanceof WorkerUnavailableError)) throw error;
  }

  const { makeEditionTicketsPdf } = await import('./editionTicketsPDF');
  return makeEditionTicketsPdf(params);
}
