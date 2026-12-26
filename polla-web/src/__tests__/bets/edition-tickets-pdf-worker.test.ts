import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EditionTicketsPdfParams } from '@/functions/editionTicketsPDF';

const mainThread = vi.hoisted(() => ({
  makeEditionTicketsPdf: vi.fn(async () => ({
    blob: new Blob(['hilo principal']),
    fileName: 'principal.pdf',
  })),
}));
vi.mock('@/functions/editionTicketsPDF', () => mainThread);

import { buildEditionTicketsPdf } from '@/functions/buildEditionTicketsPdf';

const params = {
  rows: [],
  edition: { polla_edition_id: 'e1' },
  title: 'Nacional · Nocturna',
} as unknown as EditionTicketsPdfParams;

type Behavior = 'ok' | 'fail' | 'load-error' | 'message-error';

/** Worker de mentira: contesta en el próximo tick como lo haría el de verdad. */
class FakeWorker {
  static last: FakeWorker | undefined;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { preventDefault: () => void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  posted: unknown[] = [];
  terminated = false;

  constructor(private behavior: Behavior) {
    FakeWorker.last = this;
  }

  postMessage(data: unknown) {
    this.posted.push(data);
    queueMicrotask(() => {
      if (this.behavior === 'ok') {
        this.onmessage?.({
          data: { ok: true, blob: new Blob(['worker']), fileName: 'worker.pdf' },
        });
      } else if (this.behavior === 'fail') {
        this.onmessage?.({ data: { ok: false, message: 'autoTable explotó' } });
      } else if (this.behavior === 'load-error') {
        this.onerror?.({ preventDefault: () => {} });
      } else {
        this.onmessageerror?.();
      }
    });
  }

  terminate() {
    this.terminated = true;
  }
}

const factory = (behavior: Behavior) => () => new FakeWorker(behavior) as unknown as Worker;

afterEach(() => {
  mainThread.makeEditionTicketsPdf.mockClear();
  FakeWorker.last = undefined;
});

describe('buildEditionTicketsPdf', () => {
  it('arma el PDF en el worker y lo cierra al terminar', async () => {
    const result = await buildEditionTicketsPdf(params, factory('ok'));

    expect(result.fileName).toBe('worker.pdf');
    expect(await result.blob.text()).toBe('worker');
    expect(FakeWorker.last?.posted).toEqual([params]);
    expect(FakeWorker.last?.terminated).toBe(true);
    expect(mainThread.makeEditionTicketsPdf).not.toHaveBeenCalled();
  });

  it('si el PDF falla dentro del worker, avisa el error sin rehacerlo en el hilo principal', async () => {
    await expect(buildEditionTicketsPdf(params, factory('fail'))).rejects.toThrow(
      'autoTable explotó'
    );
    expect(FakeWorker.last?.terminated).toBe(true);
    expect(mainThread.makeEditionTicketsPdf).not.toHaveBeenCalled();
  });

  it('si el worker no carga, lo arma en el hilo principal', async () => {
    const result = await buildEditionTicketsPdf(params, factory('load-error'));

    expect(result.fileName).toBe('principal.pdf');
    expect(FakeWorker.last?.terminated).toBe(true);
    expect(mainThread.makeEditionTicketsPdf).toHaveBeenCalledWith(params);
  });

  it('si la respuesta del worker no se puede leer, lo arma en el hilo principal', async () => {
    const result = await buildEditionTicketsPdf(params, factory('message-error'));

    expect(result.fileName).toBe('principal.pdf');
    expect(mainThread.makeEditionTicketsPdf).toHaveBeenCalledWith(params);
  });

  it('sin soporte de workers, lo arma en el hilo principal', async () => {
    const result = await buildEditionTicketsPdf(params, () => {
      throw new ReferenceError('Worker is not defined');
    });

    expect(result.fileName).toBe('principal.pdf');
    expect(mainThread.makeEditionTicketsPdf).toHaveBeenCalledWith(params);
  });
});
