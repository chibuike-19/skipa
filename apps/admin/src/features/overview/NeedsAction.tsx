// Needs action (SA-Overview, SA-06): open critical and high platform alerts, most urgent first (the
// API's order), each with its next step. Tone follows severity; the button follows where the
// alert's link goes. Critical ones show their age in red.
import { Button, cx, Icon, State, type Glyph } from '@skipa/ui';
import { useNavigate } from '@tanstack/react-router';

import { en } from '../../i18n/en.ts';
import { age } from '../../lib/format.ts';
import type { Alert } from './overview.ts';

const TONE = {
  error: { bar: 'bg-status-error', disc: 'bg-status-error-bg text-status-error-text' },
  warning: { bar: 'bg-status-warning', disc: 'bg-status-warning-bg text-status-warning-text' },
  mismatch: { bar: 'bg-exit-mismatch', disc: 'bg-exit-mismatch-bg text-exit-mismatch-text' },
  info: { bar: 'bg-status-info', disc: 'bg-status-info-bg text-status-info-text' },
} as const;

/** Only paths inside this app: links come from the server, never followed off-site. */
const internal = (path: string | null | undefined): string | null =>
  typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') ? path : null;

const SECTION: Record<string, { cta: string; glyph: Glyph }> = {
  disputes: { cta: en.overview.cta.disputes, glyph: 'refund' },
  stores: { cta: en.overview.cta.stores, glyph: 'refresh' },
  errors: { cta: en.overview.cta.errors, glyph: 'alert' },
  reconciliation: { cta: en.overview.cta.reconciliation, glyph: 'receipt' },
  loss: { cta: en.overview.cta.loss, glyph: 'exit' },
  support: { cta: en.overview.cta.support, glyph: 'chat' },
};

function look(a: Alert, href: string | null) {
  const section = SECTION[href?.split('/')[1] ?? ''] ?? {
    cta: en.overview.cta.open,
    glyph: 'flag',
  };
  const tone: keyof typeof TONE =
    a.severity === 'critical'
      ? 'error'
      : a.severity === 'high'
        ? 'warning'
        : a.code.startsWith('EXIT') || a.code.startsWith('LOSS')
          ? 'mismatch'
          : 'info';
  return { ...section, tone, late: a.severity === 'critical' };
}

export function NeedsAction({ alerts, now }: { alerts: Alert[]; now: Date }) {
  const navigate = useNavigate();
  const o = en.overview;
  return (
    <section
      aria-labelledby="needs-action-title"
      className="flex flex-col rounded-lg border border-subtle bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-[14px]">
        <h2 id="needs-action-title" className="t-d-h3 m-0 flex items-center gap-2">
          {o.needsAction}
          {alerts.length > 0 && (
            <span className="min-w-[22px] rounded-[11px] bg-status-error px-[6px] text-center text-[12px]/[22px] font-bold text-status-on-error">
              {alerts.length}
            </span>
          )}
        </h2>
        <span className="t-d-caption text-muted">{o.needsActionNote}</span>
      </div>
      {alerts.length === 0 ? (
        <div className="border-t border-subtle px-5 py-6">
          <State art="inbox" title={o.nothing} body={o.nothingBody} />
        </div>
      ) : (
        <ul className="m-0 list-none p-0">
          {alerts.map((a) => {
            const href = internal(a.linkPath);
            const l = look(a, href);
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
                  <span className="t-d-caption text-secondary">{a.body}</span>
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
