// PayStatus (canvas C-Pay · PayStatus, SH-18, SH-19, PY-03, NF-05): confirming, still confirming,
// confirmed, failed, pay at the till. The words change in a polite live region, so screen readers
// hear the result. Confirmed is only ever shown when the API says Paid (brief §2).
import type { ReactNode } from 'react';

import { Button, type ButtonVariant } from './Button.tsx';
import { cx } from './cx.ts';
import { Icon, type Glyph } from './Icon.tsx';

export type PayStatusState = 'pending' | 'pending-long' | 'confirmed' | 'failed' | 'unavailable';

type Tone = 'pending' | 'success' | 'error' | 'warning';
const TONE: Record<PayStatusState, Tone> = {
  pending: 'pending',
  'pending-long': 'pending',
  confirmed: 'success',
  failed: 'error',
  unavailable: 'warning',
};
const GLYPH: Record<Tone, Glyph> = {
  pending: 'clock',
  success: 'check',
  error: 'close',
  warning: 'alert',
};
const SOLID: Record<Tone, string> = {
  pending: '',
  success: 'bg-status-success text-status-on-success',
  error: 'bg-status-error text-status-on-error',
  warning: 'bg-status-warning text-status-on-warning',
};
const CHIP: Record<Tone, string> = {
  pending: 'bg-status-pending-bg text-status-pending-text',
  success: 'bg-status-success-bg text-status-success-text',
  error: 'bg-status-error-bg text-status-error-text',
  warning: 'bg-status-warning-bg text-status-warning-text',
};

export interface PayStatusAction {
  label: string;
  onClick: () => void;
  variant?: ButtonVariant;
  icon?: Glyph;
}

export interface PayStatusProps {
  state: PayStatusState;
  /** "Confirming", "Paid", "Not paid"… */
  chip: string;
  title: string;
  /** "₦31,300" */
  amount: string;
  body: ReactNode;
  /** Pending states: "Please don't pay again…" */
  dontPayAgain?: string;
  /** "Reference for support: …" */
  reference?: ReactNode;
  primary?: PayStatusAction;
  secondary?: PayStatusAction;
  className?: string;
}

export function PayStatus({
  state,
  chip,
  title,
  amount,
  body,
  dontPayAgain,
  reference,
  primary,
  secondary,
  className,
}: PayStatusProps) {
  const tone = TONE[state];
  return (
    // data-brand="skipa": pay screens are Skipa's in every store, whatever wraps them (BR-06).
    <section
      data-brand="skipa"
      className={cx(
        'sk flex flex-1 flex-col items-center gap-5 bg-surface px-6 pt-10 pb-6 text-center font-ui text-primary',
        className,
      )}
    >
      <div className="relative flex size-[112px] items-center justify-center">
        {tone === 'pending' ? (
          <>
            <svg
              className="sk-spin absolute inset-0"
              width="112"
              height="112"
              viewBox="0 0 112 112"
              aria-hidden
            >
              <circle
                cx="56"
                cy="56"
                r="50"
                fill="none"
                className="stroke-status-pending-bg"
                strokeWidth="8"
              />
              <path
                d="M56 6a50 50 0 0 1 50 50"
                fill="none"
                className="stroke-status-pending"
                strokeWidth="8"
                strokeLinecap="round"
              />
            </svg>
            <span className="text-status-pending">
              <Icon glyph="clock" size={48} />
            </span>
          </>
        ) : (
          <span
            className={cx(
              'flex size-[112px] items-center justify-center rounded-full',
              SOLID[tone],
            )}
          >
            <Icon glyph={GLYPH[tone]} size={64} />
          </span>
        )}
      </div>
      <div aria-live="polite" className="flex flex-col items-center gap-5">
        <span
          className={cx(
            't-micro inline-flex items-center gap-[6px] rounded-pill px-3 py-1 tracking-[0.06em] uppercase',
            CHIP[tone],
          )}
        >
          <Icon glyph={GLYPH[tone]} size={14} />
          {chip}
        </span>
        <div className="flex flex-col gap-2">
          <h1 className="t-h1 m-0">{title}</h1>
          <span className="t-money-xl">{amount}</span>
          <p className="t-body-lg m-0 text-secondary">{body}</p>
        </div>
      </div>
      {dontPayAgain !== undefined && (
        <div
          role="note"
          className="flex w-full items-start gap-[10px] rounded-md bg-status-pending-bg px-4 py-[14px] text-left text-status-pending-text"
        >
          <span className="flex-none">
            <Icon glyph="alert" size={20} />
          </span>
          <span className="t-body-strong">{dontPayAgain}</span>
        </div>
      )}
      {reference !== undefined && <span className="t-caption text-muted">{reference}</span>}
      <div className="mt-auto flex w-full flex-col gap-2">
        {primary !== undefined && (
          <Button
            variant={primary.variant ?? 'pay'}
            size="lg"
            full
            label={primary.label}
            {...(primary.icon === undefined ? {} : { icon: primary.icon })}
            onClick={primary.onClick}
          />
        )}
        {secondary !== undefined && (
          <Button
            variant={secondary.variant ?? 'tertiary'}
            size="lg"
            full
            label={secondary.label}
            {...(secondary.icon === undefined ? {} : { icon: secondary.icon })}
            onClick={secondary.onClick}
          />
        )}
      </div>
    </section>
  );
}
