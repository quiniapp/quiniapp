import type { EditionTicketsPdfReply } from './buildEditionTicketsPdf';
import { type EditionTicketsPdfParams, makeEditionTicketsPdf } from './editionTicketsPDF';

/**
 * Web Worker del PDF de tickets de la edición (`buildEditionTicketsPdf`):
 * recibe los parámetros, arma el PDF y devuelve el Blob. Un worker por PDF.
 */
addEventListener('message', async (event: MessageEvent<EditionTicketsPdfParams>) => {
  let reply: EditionTicketsPdfReply;
  try {
    reply = { ok: true, ...(await makeEditionTicketsPdf(event.data)) };
  } catch (error) {
    reply = { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  postMessage(reply);
});
