// Whether a media query matches, kept up to date. False where there is no matchMedia (some tests).
import { useCallback, useSyncExternalStore } from 'react';

/** Phones in the dashboards: everything under Tailwind's `md`, where tablets start. */
export const PHONE = '(width < 48rem)';

export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof matchMedia === 'undefined') return () => undefined;
      const mq = matchMedia(query);
      mq.addEventListener('change', onChange);
      return () => {
        mq.removeEventListener('change', onChange);
      };
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => typeof matchMedia !== 'undefined' && matchMedia(query).matches,
    () => false,
  );
}
