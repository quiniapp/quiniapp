type SchedulerWithYield = { yield?: () => Promise<void> };

/**
 * Cede el hilo principal para que el navegador pinte antes de seguir. En un handler de
 * click, lo que corre después del `await` ya no cuenta para el INP de esa interacción:
 * el botón muestra su respuesta y el trabajo pesado (re-render de la tabla, mutación) va
 * en una tarea aparte. `scheduler.yield()` donde existe; si no, un `setTimeout(0)`.
 */
export function yieldToMain(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: SchedulerWithYield }).scheduler;
  if (typeof scheduler?.yield === 'function') return scheduler.yield();
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Envuelve un handler para que corra después de ceder el hilo (ver `yieldToMain`). */
export function afterYield<A extends unknown[]>(fn: (...args: A) => void) {
  return async (...args: A): Promise<void> => {
    await yieldToMain();
    fn(...args);
  };
}
