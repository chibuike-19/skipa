// Needs action (SD-Live): exceptions before numbers, oldest first, each with what to do next.
// Rows come from the API's open alerts and clear when the thing is handled (the server resolves
// them). Tone and button follow the alert's code: exit mismatches orange, late support red,
// refunds amber, checker signals blue.
import { Button, cx, Icon, State, type Glyph } from '@skipa/ui';
import { useNavigate } from '@tanstack/react-router';

import { en } from '../../i18n/en.ts';
import { age } from '../../lib/format.ts';
import type { Alert } from './live.ts';

type Tone = 'mismatch' | 'error' | 'warning' | 'info';

const TONE: Record<Tone, { bar: string; disc: string }> = {
  mismatch: { bar: 'bg-exit-mismatch', disc: 'bg-exit-mismatch-bg text-exit-mismatch-text' },
  error: { bar: 'bg-status-error', disc: 'bg-status-error-bg text-status-error-text' },
  warning: { bar: 'bg-status-warning', disc: 'bg-status-warning-bg text-status-warning-text' },
  info: { bar: 'bg-status-info', disc: 'bg-status-info-bg text-status-info-text' },
};

function look(code: string): { tone: Tone; glyph: Glyph; cta: string; late: boolean } {
  const c = en.live.cta;
  if (code === 'EXIT-006') return { tone: 'mismatch', glyph: 'alert', cta: c.open, late: false };
  if (code.startsWith('EXIT')) return { tone: 'error', glyph: 'exit', cta: c.open, late: false };
  if (code.startsWith('SUPP')) return { tone: 'error', glyph: 'chat', cta: c.reply, late: true };
  if (code.startsWith('PAY'))
    return { tone: 'warning', glyph: 'refund', cta: c.review, late: false };
  if (code.startsWith('POS') || code.startsWith('RECON'))
    return { tone: 'error', glyph: 'refresh', cta: c.open, late: false };
  return { tone: 'info', glyph: 'flag', cta: c.view, late: false };
}

/** On All branches the row says which branch, unless the alert's own words already do. */
function withBranch(a: Alert, showBranch: boolean): string {
  const branch = a.branchName;
  if (!showBranch || typeof branch !== 'string' || a.body.includes(branch)) return a.body;
  return `${a.body} · ${branch}`;
}

/** Only paths inside this app: links come from the server, never followed off-site. */
const internal = (path: string | null | undefined): string | null =>
  typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') ? path : null;

export function NeedsAction({
  alerts,
  now,
  showBranch = false,
}: {
  alerts: Alert[];
  now: Date;
  /** All branches: each row says which branch it is about. */
  showBranch?: boolean;
}) {
  const navigate = useNavigate();
  const sorted = [...alerts].sort((a, b) => Date.parse(a.firstSeenAt) - Date.parse(b.firstSeenAt));
  return (
    <section
      aria-labelledby="needs-action-title"
      data-tour="needs-action"
      className="flex flex-col rounded-lg border border-subtle bg-surface"
    >
      <div className="flex items-center justify-between gap-3 px-5 py-[14px]">
        <h2 id="needs-action-title" className="t-d-h3 m-0 flex items-center gap-2">
          {en.live.needsAction}
          {sorted.length > 0 && (
            <span className="min-w-[22px] rounded-[11px] bg-status-error px-[6px] text-center text-[12px]/[22px] font-bold text-status-on-error">
              {sorted.length}
            </span>
          )}
        </h2>
        <span className="t-d-caption text-muted">{en.live.needsActionNote}</span>
      </div>
      {sorted.length === 0 ? (
        <div className="border-t border-subtle px-5 py-6">
          <State art="inbox" title={en.live.nothing} body={en.live.nothingBody} />
        </div>
      ) : (
        <ul className="m-0 list-none p-0">
          {sorted.map((a) => {
            const l = look(a.code);
            const href = internal(a.linkPath);
            return (
              <li
                key={a.id}
                className="grid grid-cols-[4px_32px_minmax(0,1fr)_auto_auto] items-center gap-3 border-t border-subtle py-[10px] pr-5"
              >
                <span aria-hidden className={cx('self-stretch', TONE[l.tone].bar)} />
                <span
                  aria-hidden
                  className={cx(
                    'flex size-[32px] items-center justify-center rounded-full',
                    TONE[l.tone].disc,
                  )}
                >
                  <Icon glyph={l.glyph} size={18} />
                </span>
                <span className="flex min-w-0 flex-col">
                  <b id={`alert-${a.id}`} className="t-d-label">
                    {a.title}
                  </b>
                  <span className="t-d-caption text-secondary">{withBranch(a, showBranch)}</span>
                </span>
                <span
                  className={cx(
                    't-d-caption whitespace-nowrap font-semibold',
                    l.late ? 'text-status-error-text' : 'text-muted',
                  )}
                >
                  {age(a.firstSeenAt, now)}
                </span>
                {href === null ? (
                  <span />
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    label={l.cta}
                    aria-describedby={`alert-${a.id}`}
                    onClick={() => {
                      void navigate({ to: href });
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
