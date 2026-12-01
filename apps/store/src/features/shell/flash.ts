// A short confirmation after an action ("Refund approved for LK-04818"), cleared after 5 s.
import { useEffect, useState } from 'react';

export const FLASH_MS = 5_000;

export function useFlash(): [string | null, (message: string | null) => void] {
  const [message, setMessage] = useState<string | null>(null);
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
