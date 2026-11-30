// Development with mocks only (VITE_USE_MOCKS): a plain stand-in for Paystack's window, so the pay
// journey runs end to end. The mocked API decides the outcome (scenarios payment-success,
// payment-failed, payment-pending-long). Never part of a production build.
import { naira } from '../../lib/format.ts';
import type { PaystackHandlers, PaystackStart } from './paystack.ts';

export function openMockPaystack(start: PaystackStart, handlers: PaystackHandlers): void {
  const scrim = document.createElement('div');
  scrim.className =
    'sk fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 font-ui text-primary';
  const card = document.createElement('div');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Paystack (mock)');
  card.className = 'flex w-full max-w-[360px] flex-col gap-3 rounded-lg bg-surface p-5 shadow-4';
  const title = document.createElement('b');
  title.className = 't-h3';
  title.textContent = 'Paystack (mock)';
  const body = document.createElement('p');
  body.className = 't-body m-0 text-secondary';
  body.textContent = `Pay ${naira(start.amountKobo)} · ref ${start.reference}. The mocked API decides what happens next.`;
  card.append(title, body);
  const close = () => {
    scrim.remove();
  };
  const button = (label: string, run: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className =
      'min-h-[48px] cursor-pointer rounded-md border border-default bg-surface px-4 font-semibold';
    b.textContent = label;
    b.addEventListener('click', () => {
      close();
      run();
    });
    card.append(b);
  };
  button('Pay', () => {
    handlers.onSuccess(start.reference);
  });
  button('Close without paying', handlers.onCancel);
  button('Window fails to load', () => {
    handlers.onError('mock load failure');
  });
  scrim.append(card);
  document.body.append(scrim);
}
