// Paystack checkout (SH-17, NF-07): the transaction the API started is resumed in Paystack's own
// inline window with its access code. Its callbacks only move the screen along: success goes to
// "Confirming", never to a receipt (brief §2: payment truth comes from the server). If the window
// can't load (blocked, offline, script refused), the shopper gets the redirect fallback (Q09).
// Loaded only when Pay is tapped, so Paystack's script stays off every other screen.

export interface PaystackHandlers {
  onSuccess: (reference: string) => void;
  onCancel: () => void;
  onError: (message: string) => void;
}

export interface PaystackStart {
  accessCode: string;
  amountKobo: number;
  reference: string;
}

/** Paystack shows its window within this, or the redirect fallback is offered. */
export const PAYSTACK_LOAD_MS = 15_000;

export async function openPaystack(
  start: PaystackStart,
  handlers: PaystackHandlers,
): Promise<void> {
  // Mocks: a stand-in window, compiled out of real builds.
  if (import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === 'true') {
    const { openMockPaystack } = await import('./paystack-mock.ts');
    openMockPaystack(start, handlers);
    return;
  }
  const { default: PaystackPop } = await import('@paystack/inline-js');
  let loaded = false;
  const timer = setTimeout(() => {
    if (!loaded) handlers.onError('Paystack did not load');
  }, PAYSTACK_LOAD_MS);
  new PaystackPop().resumeTransaction(start.accessCode, {
    onLoad: () => {
      loaded = true;
      clearTimeout(timer);
    },
    onSuccess: (tx) => {
      clearTimeout(timer);
      handlers.onSuccess(tx.reference);
    },
    onCancel: () => {
      clearTimeout(timer);
      handlers.onCancel();
    },
    onError: (e) => {
      clearTimeout(timer);
      handlers.onError(e.message);
    },
  });
}
