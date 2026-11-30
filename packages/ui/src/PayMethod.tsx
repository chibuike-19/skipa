// PayMethod (canvas C-Pay · PayMethod, SH-17, PY-11): card, bank transfer or USSD as large radio
// cards. Pay screens use Skipa's fixed colours in every store (BR-06), never the store brand.
// Radix RadioGroup gives arrow-key movement and one tab stop.
import * as Radio from '@radix-ui/react-radio-group';
import { useId } from 'react';

import { cx } from './cx.ts';
import { Icon, type Glyph } from './Icon.tsx';

export type PayChannel = 'card' | 'bank_transfer' | 'ussd';

export interface PayMethodOption {
  value: PayChannel;
  title: string;
  description: string;
  /** Switched off at this store (PY-11): shown, not choosable. */
  disabled?: boolean;
}

const GLYPH: Record<PayChannel, Glyph> = { card: 'card', bank_transfer: 'transfer', ussd: 'ussd' };

export interface PayMethodProps {
  value: PayChannel | null;
  onChange: (value: PayChannel) => void;
  options: PayMethodOption[];
  legend: string;
  note: string;
  className?: string;
}

export function PayMethod({ value, onChange, options, legend, note, className }: PayMethodProps) {
  const legendId = useId();
  return (
    // Skipa's colours in every store (BR-06), whatever wraps it.
    <div
      data-brand="skipa"
      className={cx('sk flex flex-col gap-2 font-ui text-primary', className)}
    >
      <span id={legendId} className="t-label pb-2">
        {legend}
      </span>
      <Radio.Root
        aria-labelledby={legendId}
        value={value ?? ''}
        onValueChange={(v) => {
          onChange(v as PayChannel);
        }}
        className="flex flex-col gap-2"
      >
        {options.map((o) => {
          const on = value === o.value && o.disabled !== true;
          return (
            <Radio.Item
              key={o.value}
              value={o.value}
              disabled={o.disabled === true}
              className={cx(
                'flex min-h-[72px] w-full cursor-pointer items-center gap-3 rounded-lg px-4 py-3 text-left outline-none focus-visible:shadow-focus disabled:cursor-not-allowed',
                on
                  ? 'border-2 border-skipa-primary bg-surface'
                  : 'border-[1.5px] border-default bg-surface',
                o.disabled === true && 'bg-(--sand-100)',
              )}
            >
              <span
                className={cx(
                  'flex size-[44px] flex-none items-center justify-center rounded-md',
                  on
                    ? 'bg-skipa-primary text-skipa-on-primary'
                    : o.disabled === true
                      ? 'bg-sunken text-disabled'
                      : 'bg-sunken text-primary',
                )}
              >
                <Icon glyph={GLYPH[o.value]} size={24} />
              </span>
              <span className="flex flex-1 flex-col gap-[2px]">
                <span className={cx('t-body-strong', o.disabled === true && 'text-disabled')}>
                  {o.title}
                </span>
                <span className="t-caption text-muted">{o.description}</span>
              </span>
              <span
                aria-hidden
                className={cx(
                  'flex size-[24px] flex-none items-center justify-center rounded-full border-2 bg-(--white)',
                  on
                    ? 'border-skipa-primary'
                    : o.disabled === true
                      ? 'border-(--sand-400)'
                      : 'border-strong',
                )}
              >
                {on && <span className="size-[10px] rounded-full bg-skipa-primary" />}
              </span>
            </Radio.Item>
          );
        })}
      </Radio.Root>
      <span className="t-caption flex items-center gap-[6px] pt-1 text-muted">
        <Icon glyph="lock" size={16} />
        {note}
      </span>
    </div>
  );
}
