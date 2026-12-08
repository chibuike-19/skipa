// One error code across stores (SA-Errors "detail"; ER-11): how many, where, which releases, what
// people saw (the catalogue's plain message with a reference, ER-07/08) and what the code means.
// Gap 97: the newest event (request ID, store and branch, app and release, browser, device,
// screen, role), the same request in the API logs and its Paystack calls, and "Mark resolved" in a
// release (`admin.config`), shown as back when it happens again in a later release. The steps
// before an error (breadcrumbs) stay in GlitchTip, linked from here. No "likely cause": the API
// has none.
import { hasPermission } from '@skipa/domain/rbac';
import { Button, Feedback, Icon, SkeletonTable, State, Table } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import {
  codeDetail,
  errorDefinition,
  errorsQuery,
  isErrorPeriod,
  latestErrorQuery,
  safeUrl,
  type ErrorEvent,
  type ErrorPeriod,
} from '../../features/ops/ops.ts';
import { ResolveDialog } from '../../features/ops/ResolveDialog.tsx';
import { SeverityChip } from '../../features/ops/SeverityChip.tsx';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { age, useMinute, watDate, watTime } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const t = en.errorDetail;
const m = en.monitoring;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-[18px]">
      <h2 className="t-d-h3 m-0">{title}</h2>
      {children}
    </section>
  );
}

function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="t-d-body m-0 grid grid-cols-[116px_minmax(0,1fr)] gap-x-3 gap-y-2">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="m-0 min-w-0 break-words font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function OutLink({ href, label }: { href: string | null; label: string }) {
  const safe = safeUrl(href);
  return safe === null ? (
    <span className="text-muted">{t.noLink}</span>
  ) : (
    <a
      href={safe}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
    >
      {t.openLink}
      <Icon glyph="arrow-right" size={14} />
    </a>
  );
}

function EventRows({ event }: { event: ErrorEvent }) {
  const r = t.eventRows;
  const none = t.unknown;
  return (
    <Rows
      rows={[
        [r.when, watTime(event.occurredAt)],
        [r.requestId, <span className="t-ref text-[12px]">{event.requestId ?? none}</span>],
        [
          r.store,
          event.storeName === null ? m.noStore : t.storeValue(event.storeName, event.branchName),
        ],
        [r.app, t.appValue(event.app, event.release, event.environment)],
        [r.browser, event.browser ?? none],
        [r.device, event.device ?? none],
        [r.screen, event.screen ?? none],
        [r.role, event.role === null ? none : (t.roles[event.role] ?? event.role)],
      ]}
    />
  );
}

function ErrorCode() {
  const navigate = useNavigate();
  const { code } = Route.useParams();
  const { period = 'day' } = Route.useSearch();
  const now = useMinute();
  const staff = useStaff();
  const canResolve = staff !== null && hasPermission(staff.role, 'admin.config');
  const [resolving, setResolving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [flash, show] = useFlash();
  const module = code.split('-')[0] ?? code;
  const list = useQuery(errorsQuery({ period, module }));
  const latest = useQuery(latestErrorQuery(code));
  const event = latest.data ?? null;
  const reopened = (list.data ?? []).some(
    (r) => r.code === code && r.resolution?.reopened === true,
  );
  const detail = list.data === undefined ? null : codeDetail(list.data, code);
  const def = errorDefinition(code);
  const tool = safeUrl(detail?.glitchtipUrl);
  const saw = def?.userMessage ?? null;
  const back = (
    <Link
      to="/errors"
      search={period === 'day' ? {} : { period }}
      className="t-d-caption text-muted underline-offset-2 hover:underline"
    >
      {t.crumb}
    </Link>
  );

  if (list.isError)
    return (
      <main className="flex flex-col gap-4 px-6 py-5 xl:px-10 xl:py-7">
        {back}
        <ErrorScreen
          error={list.error}
          onRetry={() => void list.refetch()}
          onHome={() => void navigate({ to: '/' })}
        />
      </main>
    );

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <span className="t-d-caption text-muted">
        {back} / {code}
      </span>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-[10px]">
            <h1 className="t-d-h1 m-0">
              {code} · {detail?.message ?? def?.meaning ?? code}
            </h1>
            {detail !== null && <SeverityChip severity={detail.severity} />}
          </div>
          {detail !== null && (
            <span className="t-d-body text-secondary">
              {t.sub(
                t.events(detail.count),
                watTime(detail.lastSeenAt),
                detail.releases.join(', '),
              )}
              {detail.mostly !== null && detail.rows.length > 1 ? t.mostly(detail.mostly) : ''}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {typeof event?.requestId === 'string' && (
            <Button
              variant="secondary"
              size="sm"
              icon="copy"
              label={copied ? t.copied : t.copyId}
              onClick={() => {
                void navigator.clipboard.writeText(event.requestId ?? '').then(() => {
                  setCopied(true);
                });
              }}
            />
          )}
          {canResolve && detail !== null && (
            <Button
              size="sm"
              icon="check"
              label={t.resolve}
              onClick={() => {
                setResolving(true);
              }}
            />
          )}
          {tool !== null && (
            <a
              href={tool}
              target="_blank"
              rel="noopener noreferrer"
              title={t.openToolHint}
              className="sk inline-flex h-[40px] items-center gap-2 rounded-pill border-[1.5px] border-brand-primary-text bg-surface px-4 font-ui text-[14px]/[20px] font-bold text-brand-primary-text hover:bg-brand-primary-subtle"
            >
              {t.openTool}
              <Icon glyph="arrow-right" size={16} />
            </a>
          )}
        </div>
      </div>
      {flash !== null && <Feedback kind="toast" tone="success" title={flash} />}
      {event !== null && event.resolution !== null && (
        <Feedback
          kind="alert"
          tone={reopened ? 'warning' : 'success'}
          title={
            reopened
              ? t.reopened(event.resolution.release)
              : t.resolved(
                  event.resolution.release,
                  watDate(event.resolution.resolvedAt),
                  event.resolution.resolvedByName,
                )
          }
          {...(event.resolution.note === null ? {} : { body: event.resolution.note })}
        />
      )}

      {list.isPending ? (
        <SkeletonTable label={m.loading} rows={3} />
      ) : detail === null ? (
        <State
          art="inbox"
          title={t.notFound(code)}
          body={t.notFoundBody(m.periodWords[period])}
          action={{
            label: t.back,
            variant: 'secondary',
            onClick: () => {
              void navigate({ to: '/errors', search: period === 'day' ? {} : { period } });
            },
          }}
        />
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
          <div className="flex min-w-0 flex-col gap-4">
            <Section title={t.event}>
              {latest.isPending ? (
                <span className="t-d-caption text-muted" role="status">
                  {t.eventLoading}
                </span>
              ) : event === null ? (
                <span className="t-d-body text-secondary">{t.eventNone}</span>
              ) : (
                <EventRows event={event} />
              )}
              <span className="t-d-caption text-muted">{t.steps}</span>
            </Section>
            <h2 className="t-d-h3 m-0">{t.where}</h2>
            <Table
              caption={t.whereCaption(code)}
              rows={detail.rows}
              rowKey={(r) => r.storeName ?? ''}
              minWidth={520}
              columns={[
                { id: 'store', header: t.columns.store, cell: (r) => r.storeName ?? m.noStore },
                {
                  id: 'count',
                  header: t.columns.count,
                  align: 'right',
                  cell: (r) => <b>{r.count.toLocaleString('en-NG')}</b>,
                },
                { id: 'release', header: t.columns.release, cell: (r) => r.release ?? '—' },
                {
                  id: 'last',
                  header: t.columns.lastSeen,
                  cell: (r) => m.ago(age(r.lastSeenAt, now)),
                },
              ]}
            />
          </div>
          <aside className="flex flex-col gap-4">
            <Section title={t.saw}>
              <p className="t-d-body m-0 rounded-md bg-sunken px-[14px] py-3">
                {saw === null ? t.sawNone : t.sawBody(saw)}
              </p>
            </Section>
            {event !== null && (
              <Section title={t.elsewhere}>
                <Rows
                  rows={[
                    [
                      t.apiLogs,
                      <OutLink href={event.logsUrl} label={`${t.apiLogs}: ${t.openLink}`} />,
                    ],
                    [
                      t.paystackLogs,
                      event.paystackLogsUrl === null ? (
                        <span className="text-muted">{t.notPayment}</span>
                      ) : (
                        <OutLink
                          href={event.paystackLogsUrl}
                          label={`${t.paystackLogs}: ${t.openLink}`}
                        />
                      ),
                    ],
                    [
                      t.errorTool,
                      <OutLink href={event.glitchtipUrl} label={`${t.errorTool}: ${t.openLink}`} />,
                    ],
                  ]}
                />
              </Section>
            )}
            {def !== undefined && (
              <Section title={t.meaning}>
                <dl className="t-d-body m-0 grid grid-cols-[136px_minmax(0,1fr)] gap-x-3 gap-y-2">
                  <dt className="text-muted">{t.meaningRows.meaning}</dt>
                  <dd className="m-0 font-medium">{def.meaning}</dd>
                  <dt className="text-muted">{t.meaningRows.severity}</dt>
                  <dd className="m-0 font-medium">{t.catalogue[def.severity] ?? def.severity}</dd>
                  <dt className="text-muted">{t.meaningRows.http}</dt>
                  <dd className="m-0 font-medium">
                    {def.http === null ? t.httpNone : t.httpStatus(def.http)}
                  </dd>
                </dl>
              </Section>
            )}
          </aside>
        </div>
      )}
      {resolving && (
        <ResolveDialog
          code={code}
          onClose={() => {
            setResolving(false);
          }}
          onDone={(message) => {
            setResolving(false);
            show(message);
          }}
        />
      )}
    </main>
  );
}

interface Search {
  period?: ErrorPeriod;
}

export const Route = createFileRoute('/_app/errors/$code')({
  validateSearch: (s: Record<string, unknown>): Search =>
    isErrorPeriod(s.period) && s.period !== 'day' ? { period: s.period } : {},
  component: ErrorCode,
});
