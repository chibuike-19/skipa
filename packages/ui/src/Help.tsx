// Help chat pieces (canvas C-Shopper · Help, SH-F08, HP-01–09): message bubbles (the shopper's on
// the right in the store colour, Skipa help and the store's team on the left) and question chips.
// The chat log is a polite live region in the screen that uses these, so answers are announced.
import type { ReactNode } from 'react';

import { Mark } from './Brand.tsx';
import { cx } from './cx.ts';
import { Icon } from './Icon.tsx';

export interface ChatBubbleProps {
  from: 'me' | 'them';
  /** "Skipa help", "Bisi, Adunni Mart Lekki" */
  who?: string;
  /** Skipa's own answers carry its mark. */
  bot?: boolean;
  children: ReactNode;
  /** Under the text: e.g. the order and its payment state. */
  status?: ReactNode;
  className?: string;
}

export function ChatBubble({
  from,
  who,
  bot = false,
  children,
  status,
  className,
}: ChatBubbleProps) {
  const me = from === 'me';
  return (
    <div className={cx('sk flex font-ui', me ? 'justify-end' : 'justify-start', className)}>
      <div
        className={cx(
          'flex max-w-[85%] flex-col gap-[6px] px-[14px] py-3',
          me
            ? 'rounded-[16px_16px_4px_16px] bg-brand-primary text-brand-on-primary'
            : 'rounded-[16px_16px_16px_4px] border border-subtle bg-surface text-primary',
        )}
      >
        {!me && who !== undefined && (
          <span className="t-micro flex items-center gap-[6px] text-muted">
            {bot && <Mark size={16} label="" />}
            {who}
          </span>
        )}
        <span className="t-body whitespace-pre-line">{children}</span>
        {status !== undefined && (
          <span className="t-micro inline-flex items-center gap-[6px] self-start rounded-pill bg-status-pending-bg px-[10px] py-[3px] text-status-pending-text">
            <Icon glyph="clock" size={14} />
            {status}
          </span>
        )}
      </div>
    </div>
  );
}

export interface QuestionChipsProps {
  label: string;
  questions: readonly string[];
  onAsk: (question: string) => void;
  disabled?: boolean;
  className?: string;
}

export function QuestionChips({
  label,
  questions,
  onAsk,
  disabled = false,
  className,
}: QuestionChipsProps) {
  if (questions.length === 0) return null;
  return (
    <div className={cx('sk flex flex-col gap-2 font-ui', className)}>
      <span className="t-caption text-muted">{label}</span>
      <div className="flex flex-wrap gap-2">
        {questions.map((q) => (
          <button
            key={q}
            type="button"
            disabled={disabled}
            onClick={() => {
              onAsk(q);
            }}
            className="min-h-[44px] cursor-pointer rounded-pill border-[1.5px] border-brand-primary-text bg-surface px-[14px] py-[10px] text-left text-[14px]/[20px] font-semibold text-brand-primary-text outline-none focus-visible:shadow-focus disabled:cursor-not-allowed disabled:opacity-60"
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}
