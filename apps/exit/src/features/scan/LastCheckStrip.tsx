// The strip under the scanner (EX-App ready): the last check and this shift's count, always in
// view. `data-exit-strip` is the tour's step 3.
import { cx } from '@skipa/ui';

import { en } from '../../i18n/en.ts';
import { watTime } from '../../lib/format.ts';
import type { LastCheck } from '../check/store.ts';
import type { ShiftSummary } from '../shift/shift.ts';

const DOT: Record<LastCheck['outcome'], string> = {
  clear: 'bg-exit-clear',
  match: 'bg-exit-clear',
  mismatch: 'bg-exit-mismatch',
  invalid: 'bg-exit-invalid',
  open: 'bg-exit-flagged',
};

export function LastCheckStrip({
  last,
  shift,
}: {
  last: LastCheck | null;
  shift: ShiftSummary | undefined;
}) {
  return (
    <div
      data-exit-strip
      className="flex flex-none items-center justify-between gap-3 border-t border-subtle bg-surface px-4 py-3 md:px-6"
    >
      <span className="flex flex-col">
        <span className="t-micro text-muted">{en.scan.lastCheck}</span>
        <span className="t-label inline-flex items-center gap-[6px]" aria-live="polite">
          {last === null ? (
            en.scan.noChecks
          ) : (
            <>
              <span aria-hidden className={cx('size-[10px] rounded-full', DOT[last.outcome])} />
              {[last.receiptNumber, en.scan.outcome[last.outcome], watTime(last.at)]
                .filter((p) => p !== null)
                .join(' · ')}
            </>
          )}
        </span>
      </span>
      <span className="flex flex-col items-end">
        <span className="t-micro text-muted">{en.scan.thisShift}</span>
        <span className="t-label">
          {shift === undefined ? '–' : en.scan.shiftCount(shift.checks, shift.flagged)}
        </span>
      </span>
    </div>
  );
}
