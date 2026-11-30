// Need help on every store and pay screen (SH-F08, NT-01, HP-01–09). The frame that shows a screen
// hosts the overlay, so it opens in that store's brand and knows the screen, the branch and the
// order. Screens inside the frame open it straight at "Message store support" with useHelp().
import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import type { en } from '../../i18n/en.ts';

// Loaded the first time someone opens it, so it adds nothing to the screens' first load.
const HelpOverlay = lazy(() =>
  import('./HelpOverlay.tsx').then((m) => ({ default: m.HelpOverlay })),
);

export type HelpScreen = keyof typeof en.help.screens;

export interface HelpTarget {
  screen: HelpScreen;
  /** The store the shopper is at, or the receipt's; none on Skipa home. */
  store?: { branchId: string; storeName: string; branchName: string } | null;
  order?: { id: string; number?: string; status?: string; totalKobo?: number } | null;
}

type Mode = 'chat' | 'form';

const Ctx = createContext<{ open: (mode?: Mode) => void } | null>(null);

/** Open Need help from inside a frame; a no-op where there is none. */
export function useHelp(): { open: (mode?: Mode) => void } {
  return useContext(Ctx) ?? { open: () => undefined };
}

export function HelpHost({
  target,
  children,
}: {
  target: HelpTarget | undefined;
  children: (open: (mode?: Mode) => void) => ReactNode;
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const open = useCallback((m: Mode = 'chat') => {
    setMode(m);
  }, []);
  const value = useMemo(() => ({ open }), [open]);
  if (target === undefined) return <>{children(() => undefined)}</>;
  return (
    <Ctx.Provider value={value}>
      {children(open)}
      {mode !== null && (
        <Suspense fallback={null}>
          <HelpOverlay
            key={mode}
            target={target}
            initialMode={mode}
            onClose={() => {
              setMode(null);
            }}
          />
        </Suspense>
      )}
    </Ctx.Provider>
  );
}
