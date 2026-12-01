// ExitResult (canvas C-Exit · ExitResult, Exit-F02/F03, EX-02, EX-03, 6.2): the result of a receipt
// check, read at arm's length several times a minute. Each result differs four ways: colour,
// lightness, a 64 px icon and a 40 px word (64 px on a tablet), plus the reason. Mismatch adds
// diagonal stripes so it can't be confused with invalid. Fixed exit colours, never a store's
// (BR-06), and nothing animates (NF-30). Below the band, every item on the receipt, flagged first.
import { Icon, type Glyph } from './Icon.tsx';
import { cx } from './cx.ts';

export type ExitResultKind = 'clear' | 'flagged' | 'large' | 'random' | 'mismatch' | 'invalid';

export interface ExitResultItem {
  name: string;
  quantity: number;
  /** Why it is flagged ("Alcoholic drinks"); flagged rows come first and are tinted. */
  flagReason?: string | null;
  /** The line total, formatted ("₦19,600"), on the right as on the canvas. */
  total?: string;
}

export interface ExitResultProps {
  kind: ExitResultKind;
  /** The chip: "Not flagged", "Flagged · large basket", "Invalid"… */
  tag: string;
  /** The big word: "Clear to exit", "Check 2 items", "Already used"… */
  title: string;
  /** The reason and what to do: "Let the shopper through." */
  detail: string;
  /** "19 items", "Paid 14:36" */
  facts?: string[];
  /** The receipt number, set in the reference style. */
  reference?: string;
  /** "All items on this receipt" */
  listTitle: string;
  /** "2 flagged · 8 lines", or "No paid items to show" when there are none. */
  listSummary: string;
  items: ExitResultItem[];
  /** "Start check", "Enter weight", "Scan next receipt"… */
  action?: { label: string; onClick: () => void };
  className?: string;
}

const BAND: Record<ExitResultKind, string> = {
  clear: 'bg-exit-clear text-exit-on-clear',
  flagged: 'bg-exit-flagged text-exit-on-flagged',
  large: 'bg-exit-flagged text-exit-on-flagged',
  random: 'bg-exit-flagged text-exit-on-flagged',
  mismatch: 'bg-exit-mismatch bg-(image:--pattern-exit-mismatch) text-exit-on-mismatch',
  invalid: 'bg-exit-invalid text-exit-on-invalid',
};

const GLYPH: Record<ExitResultKind, Glyph> = {
  clear: 'check',
  flagged: 'flag',
  large: 'scale',
  random: 'refresh',
  mismatch: 'alert',
  invalid: 'close',
};

/** Yellow results carry dark text, so their chip and icon disc are inverted. */
const isLight = (kind: ExitResultKind) =>
  kind === 'flagged' || kind === 'large' || kind === 'random';

const DISC: Record<ExitResultKind, string> = {
  clear: 'bg-(--white) text-exit-clear',
  flagged: 'bg-(--ink) text-(--exit-yellow)',
  large: 'bg-(--ink) text-(--exit-yellow)',
  random: 'bg-(--ink) text-(--exit-yellow)',
  mismatch: 'bg-(--white) text-exit-mismatch',
  invalid: 'bg-(--white) text-exit-invalid',
};

const ACTION: Record<ExitResultKind, string> = {
  clear: 'bg-exit-clear',
  flagged: 'bg-(--ink)',
  large: 'bg-(--ink)',
  random: 'bg-(--ink)',
  mismatch: 'bg-exit-mismatch',
  invalid: 'bg-(--ink)',
};

export function ExitResult({
  kind,
  tag,
  title,
  detail,
  facts = [],
  reference,
  listTitle,
  listSummary,
  items,
  action,
  className,
}: ExitResultProps) {
  // Flagged first (C-Exit: "flagged ones first and marked").
  const sorted = [
    ...items.filter((i) => (i.flagReason ?? '') !== ''),
    ...items.filter((i) => (i.flagReason ?? '') === ''),
  ];
  return (
    // data-brand="skipa": exit mode is never a store's brand, whatever wraps it (BR-06).
    <section
      data-brand="skipa"
      data-exit-result={kind}
      className={cx(
        'sk @container flex min-h-0 flex-1 flex-col bg-surface font-ui text-primary',
        className,
      )}
    >
      <div
        role="status"
        aria-live="assertive"
        className={cx(
          'flex min-h-[42%] shrink-0 flex-col justify-between gap-[10px] p-4 @min-[700px]:px-8 @min-[700px]:py-6',
          BAND[kind],
        )}
      >
        <span
          className={cx(
            't-label inline-flex items-center gap-2 self-start rounded-pill px-3 py-1',
            // A dark tint on every band: a white one fails contrast on green and orange (axe).
            isLight(kind) ? 'bg-(--ink)/12' : 'bg-(--ink)/20',
          )}
        >
          {tag}
        </span>
        <div className="flex items-center gap-[14px]">
          <span
            aria-hidden
            className={cx(
              'flex size-[64px] flex-none items-center justify-center rounded-full @min-[700px]:size-[96px]',
              DISC[kind],
            )}
          >
            <Icon glyph={GLYPH[kind]} size={40} />
          </span>
          <h1 className="m-0 font-display text-[32px]/[36px] font-extrabold tracking-[-0.02em] @min-[360px]:text-[40px]/[44px] @min-[700px]:text-[64px]/[68px]">
            {title}
          </h1>
        </div>
        <p className="t-body-strong m-0 @min-[700px]:text-[22px]/[28px]">{detail}</p>
        {(facts.length > 0 || reference !== undefined) && (
          <p className="t-label m-0 flex flex-wrap gap-4">
            {facts.map((f) => (
              <span key={f}>{f}</span>
            ))}
            {reference !== undefined && (
              <span className="t-ref text-[14px]/[20px]">{reference}</span>
            )}
          </p>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-baseline justify-between gap-3 border-b border-subtle px-4 pt-3 pb-2 @min-[700px]:px-8">
          <h2 className="t-label m-0">{listTitle}</h2>
          <span className="t-caption text-muted">{listSummary}</span>
        </div>
        {/* A long receipt scrolls; the region is focusable so it scrolls from the keyboard too. */}
        <div
          role="region"
          aria-label={listTitle}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- axe scrollable-region-focusable
          tabIndex={0}
          className="min-h-0 flex-1 overflow-y-auto outline-none focus-visible:shadow-focus"
        >
          <ul className="m-0 list-none p-0">
            {sorted.map((item, i) => {
              const reason = item.flagReason ?? '';
              return (
                <li
                  // Names can repeat on a receipt; the position keeps keys unique.
                  key={`${String(i)}-${item.name}`}
                  className={cx(
                    'flex min-h-[48px] items-center gap-[10px] border-b border-subtle px-4 py-[6px] @min-[700px]:px-8',
                    reason !== '' && 'bg-exit-flagged-subtle',
                  )}
                >
                  <span className="t-money-sm min-w-[28px] flex-none text-secondary">
                    ×{item.quantity}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                    <span className="t-body-strong">{item.name}</span>
                    {reason !== '' && (
                      <span className="t-micro inline-flex items-center gap-1 self-start rounded-pill border border-(--exit-yellow) bg-exit-flagged-bg px-2 py-[2px] text-(--ink)">
                        <Icon glyph="flag" size={12} />
                        {reason}
                      </span>
                    )}
                  </span>
                  {item.total !== undefined && (
                    <span className="t-money-sm flex-none">{item.total}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
        {action !== undefined && (
          <div className="border-t border-subtle px-4 pt-3 pb-4 @min-[700px]:px-8">
            <button
              type="button"
              onClick={action.onClick}
              className={cx(
                'h-[56px] w-full cursor-pointer rounded-pill border-0 text-[18px]/[24px] font-bold text-(--white) outline-none focus-visible:shadow-focus @min-[700px]:h-[72px] @min-[700px]:text-[22px]/[28px]',
                ACTION[kind],
              )}
            >
              {action.label}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
