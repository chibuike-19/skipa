// A short confirmation after an action ("Refund approved for LK-04818"), cleared after 5 s.
import { useEffect, useState } from 'react';

export const FLASH_MS = 5_000;

/** A confirmation to show on the next screen that calls useFlash (after navigating there). */
let carried: string | null = null;
export function carryFlash(message: string): void {
  carried = message;
}

export function useFlash(): [string | null, (message: string | null) => void] {
  // Read on the first render; cleared once mounted (StrictMode may run the initialiser twice).
  const [message, setMessage] = useState<string | null>(() => carried);
  useEffect(() => {
    carried = null;
  }, []);
  useEffect(() => {
    if (message === null) return;
    const t = setTimeout(() => {
      setMessage(null);
    }, FLASH_MS);
    return () => {
      clearTimeout(t);
    };
  }, [message]);
  return [message, setMessage];
}
