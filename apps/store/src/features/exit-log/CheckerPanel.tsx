// One checker set against the branch (SD-Exit "checker" state, EX-08), shown when the log is
// narrowed to a checker: their checks, mismatch rate, median flagged check and how often they
// weighed a large basket, each beside the branch's figure, then their fastest flagged checks.
// The signal's own figures come first (the API counts them over its window); where it sends none,
// the period's figures from the log's summary are shown. Signals, not proof.
import { cx } from '@skipa/ui';

import { en } from '../../i18n/en.ts';
import {
  bps,
  percent,
  type CheckerSignal,
  type ExitCheck,
  type ExitLogFigures,
} from './exitLog.ts';
import { whyFlagged } from './ExitLogTable.tsx';

const x = en.exitLog;
const p = x.panel;
const FASTEST = 4;

interface Figure {
  label: string;
  value: string;
  branch: string | null;
  /** Worse than the branch in the way a signal looks for. */
  stands: boolean;
}

function figures(
  signal: CheckerSignal | undefined,
  mine: ExitLogFigures,
  branch: ExitLogFigures,
  checkers: number,
): Figure[] {
  const m = signal?.metrics ?? {};
  const out: Figure[] = [
    {
      label: p.checks,
      value: String(mine.checks),
      branch: p.branchAvg(String(Math.round(branch.checks / Math.max(1, checkers)))),
      stands: false,
    },
  ];

  const rate = m.mismatchRateBps ?? mine.mismatchRateBps;
  const branchRate = m.branchMismatchRateBps ?? branch.mismatchRateBps;
  if (rate !== null)
    out.push({
      label: p.mismatchRate,
      value: bps(rate),
      branch: branchRate === null ? null : p.branch(bps(branchRate)),
      stands: branchRate !== null && rate < branchRate / 2,
    });

  const flaggedS =
    m.medianDurationMs === undefined
      ? mine.medianFlaggedCheckSeconds
      : Math.round(m.medianDurationMs / 1000);
  const branchS = branch.medianFlaggedCheckSeconds;
  if (flaggedS !== null)
    out.push({
      label: p.medianFlagged,
      value: x.seconds(flaggedS),
      branch: branchS === null ? null : p.branch(x.seconds(branchS)),
      stands: branchS !== null && flaggedS < branchS / 2,
    });

  if (m.largeBaskets !== undefined && m.largeBaskets > 0) {
    const weighedShare = (m.largeBaskets - (m.notWeighed ?? 0)) / m.largeBaskets;
    out.push({
      label: p.weighed,
      value: percent(weighedShare),
      branch: p.weighedOf(m.largeBaskets),
      stands: weighedShare < 0.9,
    });
  }
  return out;
}

export function CheckerPanel({
  name,
  period,
  signal,
  mine,
  branch,
  checkers,
  fastest,
}: {
  name: string;
  period: string;
  signal: CheckerSignal | undefined;
  mine: ExitLogFigures;
  branch: ExitLogFigures;
  /** How many checkers the branch's figures cover. */
  checkers: number;
  /** Their quickest finished flagged checks, quickest first. */
  fastest: readonly ExitCheck[];
}) {
  return (
    <section
      aria-labelledby="checker-panel-title"
      className="flex flex-col gap-4 rounded-lg border border-subtle bg-surface px-6 py-5"
    >
      <div className="flex flex-col gap-1">
        <span className="t-d-caption text-muted">{p.kicker(period)}</span>
        <h2 id="checker-panel-title" className="t-d-h2 m-0">
          {p.title(name)}
        </h2>
      </div>
      <dl className="m-0 grid grid-cols-2 gap-[10px] xl:grid-cols-4">
        {figures(signal, mine, branch, checkers).map((f) => (
          <div key={f.label} className="flex flex-col rounded-md bg-sunken px-[14px] py-3">
            <dt className="t-d-caption text-secondary">{f.label}</dt>
            <dd className="m-0 flex flex-col">
              <b className={cx('t-d-h3', f.stands && 'text-status-error-text')}>{f.value}</b>
              {f.branch !== null && <span className="t-d-caption text-muted">{f.branch}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-2">
        <h3 className="t-d-label m-0">{p.fastest}</h3>
        {fastest.length === 0 ? (
          <p className="t-d-body m-0 text-secondary">{p.noFlagged}</p>
        ) : (
          <ol className="m-0 flex list-none flex-col rounded-md border border-subtle p-0">
            {fastest.slice(0, FASTEST).map((c) => (
              <li
                key={c.id}
                className="flex justify-between gap-3 border-b border-subtle px-[14px] py-[10px] last:border-b-0"
              >
                <span className="t-ref text-[13px]">{c.receiptNumber ?? x.none}</span>
                <span className="t-d-body flex-1">{whyFlagged(c)}</span>
                <b className="t-d-label text-status-error-text">
                  {x.seconds(Math.round((c.durationMs ?? 0) / 1000))}
                </b>
              </li>
            ))}
          </ol>
        )}
      </div>
      <p className="t-d-caption m-0 text-muted">{p.note}</p>
    </section>
  );
}
