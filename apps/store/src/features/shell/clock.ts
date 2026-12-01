// The time pages show (subtitle clock, how long things have waited), refreshed every 30 s.
import { useEffect, useState } from 'react';

export function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => {
      setNow(new Date());
    }, 30_000);
    return () => {
      clearInterval(t);
    };
  }, []);
  return now;
}
