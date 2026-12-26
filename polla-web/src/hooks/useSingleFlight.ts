import { useState } from 'react';
import { createSingleFlight } from '@/functions/singleFlight';

/** `[busy, run]`: ver `createSingleFlight`. */
export const useSingleFlight = () => {
  const [busy, setBusy] = useState(false);
  const [run] = useState(() => createSingleFlight(setBusy));
  return [busy, run] as const;
};
