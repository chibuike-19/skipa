// CartBar (canvas C-Shopper · CartBar, SH-F03): item count and running total, a secondary button
// (scan another, or open the cart) and Pay. Pay is off when the cart is empty, over the limit,
// offline or switched off, and locked while prices are checked so a double tap sends once (PY-01).
// The total row carries `data-cart-total` and Pay `data-cart-pay` for the first-visit tour.
import type { ReactNode } from 'react';

import { Button } from './Button.tsx';
import { cx } from './cx.ts';
import { Icon, type Glyph } from './Icon.tsx';

export type CartBarState = 'default' | 'empty' | 'limit' | 'offline' | 'checking' | 'off';

export interface CartBarProps {
  state?: CartBarState;
  /** "13 items" */
  countLabel: string;
  /** "₦31,300" */
  total: string;
  /** "Pay ₦31,300", "Scan an item to start", "Pay at the till today" */
  payLabel: string;
  checkingLabel: string;
  onPay: () => void;
  /** The square button beside Pay. */
  secondary: { glyph: Glyph; label: string; onClick: () => void };
  /** Tapping the count and total (opens the cart from the scanner). */
  onSummary?: () => void;
  summaryLabel?: string;
  /** Limit or offline notice, shown above the total in those states. */
  notice?: string;
  /** "Powered by Skipa" (BR-08). */
  footer?: ReactNode;
  className?: string;
}

export function CartBar({
  state = 'default',
  countLabel,
  total,
  payLabel,
  checkingLabel,
  onPay,
  secondary,
  onSummary,
  summaryLabel,
  notice,
  footer,
  className,
}: CartBarProps) {
  const payDisabled =
    state === 'empty' || state === 'limit' || state === 'offline' || state === 'off';
  const summary = (
    <>
      <span className="t-body text-secondary">{countLabel}</span>
      <span className="t-money-lg">{total}</span>
    </>
  );
  return (
    <footer
      className={cx(
        'sk flex flex-col gap-3 rounded-t-xl bg-surface px-4 pt-4 pb-1 font-ui text-primary shadow-3',
        className,
      )}
    >
      {notice !== undefined && (state === 'limit' || state === 'offline') && (
        <div
          role={state === 'limit' ? 'alert' : 'status'}
          className={cx(
            'flex gap-[10px] rounded-md p-3',
            state === 'limit'
              ? 'bg-status-warning-bg text-status-warning-text'
              : 'bg-status-info-bg text-status-info-text',
          )}
        >
          <span className="flex-none">
            <Icon glyph={state === 'limit' ? 'alert' : 'offline'} size={20} />
          </span>
          <span className="t-caption font-semibold">{notice}</span>
        </div>
      )}
      {onSummary === undefined ? (
        <div data-cart-total className="flex items-baseline justify-between">
          {summary}
        </div>
      ) : (
        <button
          type="button"
          data-cart-total
          aria-label={
            summaryLabel === undefined ? undefined : `${summaryLabel}: ${countLabel}, ${total}`
          }
          onClick={onSummary}
          className="-mx-2 flex cursor-pointer items-baseline justify-between rounded-md border-0 bg-transparent px-2 py-1 text-primary outline-none hover:bg-sunken focus-visible:shadow-focus"
        >
          {summary}
        </button>
      )}
      <div className="grid grid-cols-[56px_minmax(0,1fr)] gap-2">
        <Button
          variant="secondary"
          size="lg"
          icon={secondary.glyph}
          iconOnly
          label={secondary.label}
          onClick={secondary.onClick}
        />
        <Button
          data-cart-pay
          size="lg"
          full
          label={payLabel}
          loading={state === 'checking'}
          loadingLabel={checkingLabel}
          disabled={payDisabled}
          onClick={onPay}
        />
      </div>
      {footer !== undefined && (
        <div className="t-caption flex h-[28px] items-center justify-center gap-[6px] text-muted">
          {footer}
        </div>
      )}
    </footer>
  );
}
