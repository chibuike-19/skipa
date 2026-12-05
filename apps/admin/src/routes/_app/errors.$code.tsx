// One error code across stores (SA-Errors "detail"; ER-11): how many, where, which releases, what
// people saw (the catalogue's plain message with a reference, ER-07/08) and what the code means.
// The events themselves (breadcrumbs, device, request) are in GlitchTip, linked from here.
//
// Not shown, for want of contract fields (progress log, gap 97): the single event (request ID,
// session, device, screen, breadcrumbs), the same request in the backend and Paystack logs, a
// likely cause, and "Mark resolved".
import { Icon, SkeletonTable, State, Table } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';

import { ErrorScreen } from '../../errors.tsx';
import {
  codeDetail,
  errorDefinition,
  errorsQuery,
  isErrorPeriod,
  safeUrl,
  type ErrorPeriod,
} from '../../features/ops/ops.ts';
import { SeverityChip } from '../../features/ops/SeverityChip.tsx';
import { en } from '../../i18n/en.ts';
import { age, useMinute, watTime } from '../../lib/format.ts';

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

function ErrorCode() {
  const navigate = useNavigate();
  const { code } = Route.useParams();
  const { period = 'day' } = Route.useSearch();
  const now = useMinute();
  const module = code.split('-')[0] ?? code;
  const list = useQuery(errorsQuery({ period, module }));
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
          <div className="flex min-w-0 flex-col gap-[10px]">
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
