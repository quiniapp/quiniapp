/**
 * Una tarea a la vez: mientras corre una, las llamadas siguientes (un segundo
 * toque) no hacen nada. `onBusyChange` avisa para deshabilitar el botón.
 */
export const createSingleFlight = (onBusyChange: (busy: boolean) => void) => {
  let busy = false;
  return async (task: () => Promise<unknown>) => {
    if (busy) return;
    busy = true;
    onBusyChange(true);
    try {
      await task();
    } finally {
      busy = false;
      onBusyChange(false);
    }
  };
};
