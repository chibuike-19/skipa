// A confirmation shown for 5 s after a change ("Store updated.").
import { useEffect, useState } from 'react';

export function useFlash(): [string | null, (message: string) => void] {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (message === null) return;
    const t = setTimeout(() => {
      setMessage(null);
    }, 5_000);
    return () => {
      clearTimeout(t);
    };
  }, [message]);
  return [message, setMessage];
}
