// Receipt (canvas C-Pay · Receipt, SH-F05 05.1/05.3, SH-20, SH-23): the status band, the exit QR,
// the receipt number, what to do next, and the summary. The band and QR use status colours, never
// the store's (BR-06). Expired and used codes are faded and crossed so nobody tries them at exit.
import type { ReactNode } from 'react';

import { cx } from './cx.ts';
import { ExitQr } from './ExitQr.tsx';
import { Icon, type Glyph } from './Icon.tsx';

export type ReceiptState = 'valid' | 'expiring' | 'expired' | 'used' | 'refunded';

const BAND: Record<ReceiptState, { cls: string; glyph: Glyph }> = {
  valid: { cls: 'bg-status-success text-status-on-success', glyph: 'check-circle' },
  expiring: { cls: 'bg-status-warning text-status-on-warning', glyph: 'clock' },
  expired: { cls: 'bg-status-error text-status-on-error', glyph: 'x-circle' },
  used: { cls: 'bg-status-error text-status-on-error', glyph: 'x-circle' },
  refunded: { cls: 'bg-inverse text-inverse', glyph: 'refund' },
};

export interface ReceiptRow {
  label: string;
  value: ReactNode;
}

export interface ReceiptCardProps {
  state: ReceiptState;
  /** "Paid · valid for exit" */
  band: string;
  /** "Until 15:06" */
  bandRight?: string;
  receiptNumber: string;
  /** Exit token; null when the API sent none (e.g. after exit). */
  qrPayload: string | null;
  qrLabel: string;
  instruction: string;
  rows: ReceiptRow[];
  totalLabel: string;
  total: string;
  className?: string;
}

export function ReceiptCard({
  state,
  band,
  bandRight,
  receiptNumber,
  qrPayload,
  qrLabel,
  instruction,
  rows,
  totalLabel,
  total,
  className,
}: ReceiptCardProps) {
  const invalid = state === 'expired' || state === 'used' || state === 'refunded';
  const b = BAND[state];
  return (
    <article
      aria-label={receiptNumber}
      className={cx(
        'sk flex flex-col overflow-hidden rounded-lg bg-surface font-ui text-primary shadow-2',
        className,
      )}
    >
      <div role="status" className={cx('flex items-center justify-between gap-3 px-5 py-4', b.cls)}>
        <span className="t-label inline-flex items-center gap-2">
          <Icon glyph={b.glyph} size={20} />
          {band}
        </span>
        {bandRight !== undefined && <span className="t-micro">{bandRight}</span>}
      </div>
      <div className="flex flex-col items-center gap-3 px-5 pt-5 pb-4">
        {qrPayload !== null && (
          <div className="relative">
            <ExitQr value={qrPayload} label={qrLabel} invalid={invalid} />
            {invalid && (
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="flex size-[72px] items-center justify-center rounded-full bg-status-error text-status-on-error">
                  <Icon glyph="close" size={40} />
                </span>
              </span>
            )}
          </div>
        )}
        <span className="t-ref text-[18px]/[24px]">{receiptNumber}</span>
        <span className="t-body text-center text-secondary">{instruction}</span>
      </div>
      <div
        aria-hidden
        className="h-[12px] bg-[radial-gradient(circle_at_6px_6px,var(--color-bg-page)_5px,transparent_5.5px)] bg-size-[16px_12px] bg-repeat-x"
      />
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 px-5 pt-3 pb-5">
        {rows.map((r) => (
          <div key={r.label} className="contents">
            <dt className="t-caption text-muted">{r.label}</dt>
            <dd className="t-body m-0 text-right">{r.value}</dd>
          </div>
        ))}
        <div className="col-span-2 flex items-baseline justify-between gap-4 border-t border-subtle pt-2">
          <dt className="t-body-strong">{totalLabel}</dt>
          <dd className="t-money-lg m-0 text-right">{total}</dd>
        </div>
      </dl>
    </article>
  );
}
