// Errors and monitoring (Admin-A09, SA-Errors; ER-09, ER-11): errors by code and store over a
// period (newest first), filtered by area, store and release; service health checked now; and the
// open platform alerts. Each code opens its detail. Filters live in the URL. Read with `admin.read`
// (support agents too).
//
// Not shown, for want of contract fields (progress log, gap 96): the error rate of sessions, change
// since a release, 30-day uptime, and errors by browser. "Open in error tool" sits on each code's
// page, since the API gives GlitchTip links per code.
import { Kpi, SelectField, SkeletonTable, State, Table, cx, type TableColumn } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';

import { ErrorScreen } from '../../errors.tsx';
import {
  ERROR_PERIODS,
  errorFigures,
  errorsQuery,
  HEALTH_ORDER,
  healthQuery,
  isErrorPeriod,
  MODULES,
  openAlertsQuery,
  type ErrorPeriod,
  type ErrorSummary,
} from '../../features/ops/ops.ts';
import { SeverityChip } from '../../features/ops/SeverityChip.tsx';
import { storesQuery } from '../../features/stores/stores.ts';
import { en } from '../../i18n/en.ts';
import { age, useMinute } from '../../lib/format.ts';
import { kpiLink } from '../../lib/kpiLink.tsx';

const t = en.monitoring;

const DOT = { ok: 'bg-status-success', warn: 'bg-status-warning', bad: 'bg-status-error' } as const;
const WORD = {
  ok: 'text-muted',
  warn: 'text-status-warning-text',
  bad: 'text-status-error-text',
} as const;

function Health() {
  const health = useQuery(healthQuery);
  const services = [...(health.data ?? [])].sort(
    (a, b) => HEALTH_ORDER[a.status] - HEALTH_ORDER[b.status],
  );
  return (
    <section
      aria-labelledby="health-title"
      className="flex flex-col gap-2 rounded-lg border border-subtle bg-surface px-[18px] py-4"
    >
      <h2 id="health-title" className="t-d-h3 m-0 mb-1">
        {t.health}
      </h2>
      {health.isPending ? (
        <span className="t-d-caption text-muted" role="status">
          {t.healthLoading}
        </span>
      ) : health.isError ? (
        <span className="t-d-caption text-status-error-text">{t.healthError}</span>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {services.map((s) => (
            <li key={s.service} className="flex flex-col gap-[2px]">
              <span className="flex items-center justify-between gap-2">
                <span className="t-d-body inline-flex items-center gap-2">
                  <span aria-hidden className={cx('size-[10px] rounded-full', DOT[s.status])} />
                  {t.services[s.service] ?? s.service}
                </span>
                <span className={cx('t-d-caption font-semibold', WORD[s.status])}>
                  {t.healthWords[s.status]}
                </span>
              </span>
              {s.detail !== undefined && s.detail !== '' && (
                <span className="t-d-caption pl-[18px] text-muted">{s.detail}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function OpenAlerts({ now }: { now: Date }) {
  const alerts = useQuery(openAlertsQuery);
  const list = alerts.data?.data ?? [];
  return (
    <section
      aria-labelledby="open-alerts-title"
      className="flex flex-col gap-2 rounded-lg border border-subtle bg-surface px-[18px] py-4"
    >
      <h2 id="open-alerts-title" className="t-d-h3 m-0 mb-1">
        {t.openAlerts}
      </h2>
      {!alerts.isPending && list.length === 0 && (
        <span className="t-d-caption text-muted">{t.noAlerts}</span>
      )}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {list.slice(0, 4).map((a) => (
          <li
            key={a.id}
            className={cx(
              'flex flex-col gap-[2px] rounded-sm px-[10px] py-2',
              a.severity === 'critical'
                ? 'bg-status-error-bg'
                : a.severity === 'high'
                  ? 'bg-status-warning-bg'
                  : 'bg-sunken',
            )}
          >
            <b className="t-d-label">
              {en.severity[a.severity]} · {a.title}
            </b>
            <span className="t-d-caption text-secondary">{t.ago(age(a.firstSeenAt, now))}</span>
          </li>
        ))}
      </ul>
      <Link to="/alerts" className="t-d-label text-primary underline-offset-2 hover:underline">
        {t.allAlerts}
      </Link>
    </section>
  );
}

function Errors() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const period = search.period ?? 'day';
  const now = useMinute();
  const stores = useQuery(storesQuery({ q: '', status: null }));
  const health = useQuery(healthQuery);
  const alerts = useQuery(openAlertsQuery);
  const list = useQuery(
    errorsQuery({
      period,
      ...(search.module === undefined ? {} : { module: search.module }),
      ...(search.store === undefined ? {} : { organisationId: search.store }),
      ...(search.release === undefined ? {} : { release: search.release }),
    }),
  );
  const rows = list.data ?? [];
  const f = errorFigures(rows);
  const k = t.figures;
  const troubled = (health.data ?? []).filter((s) => s.status !== 'ok');
  const openAlerts = alerts.data?.data ?? [];
  const filtered =
    search.module !== undefined || search.store !== undefined || search.release !== undefined;
  const releases = [
    ...new Set([...rows.map((r) => r.release), search.release].filter((r) => r !== undefined)),
  ].sort();

  const set = (patch: Partial<Search>) => {
    const next = { ...search, ...patch };
    void navigate({
      to: '/errors',
      search: {
        ...(next.period === undefined || next.period === 'day' ? {} : { period: next.period }),
        ...(next.module === undefined ? {} : { module: next.module }),
        ...(next.store === undefined ? {} : { store: next.store }),
        ...(next.release === undefined ? {} : { release: next.release }),
      },
      replace: true,
    });
  };

  const columns: TableColumn<ErrorSummary>[] = [
    {
      id: 'code',
      header: t.columns.code,
      cell: (r) => (
        <Link
          to="/errors/$code"
          params={{ code: r.code }}
          search={period === 'day' ? {} : { period }}
          aria-label={t.openCode(r.code)}
          className="t-ref text-[12px] text-primary underline-offset-2 hover:underline"
        >
          {r.code}
        </Link>
      ),
    },
    {
      id: 'what',
      header: t.columns.what,
      cell: (r) => (
        <span className="inline-block min-w-[140px] max-w-[180px] whitespace-normal">
          {r.message}
        </span>
      ),
    },
    {
      id: 'severity',
      header: t.columns.severity,
      cell: (r) => <SeverityChip severity={r.severity} />,
    },
    {
      id: 'store',
      header: t.columns.store,
      cell: (r) => (
        <span className="inline-block max-w-[130px] whitespace-normal">
          {r.storeName ?? t.noStore}
        </span>
      ),
    },
    {
      id: 'count',
      header: t.columns.count,
      align: 'right',
      cell: (r) => <b>{r.count.toLocaleString('en-NG')}</b>,
    },
    { id: 'last', header: t.columns.lastSeen, cell: (r) => age(r.lastSeenAt, now) },
  ];

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="t-d-h1 m-0">{t.title}</h1>
        <span className="t-d-body text-secondary">{t.sub}</span>
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Kpi
          renderLink={kpiLink}
          loading={list.isPending}
          loadingLabel={t.loading}
          label={k.events}
          value={f.events.toLocaleString('en-NG')}
          delta={{ text: k.eventsDetail(f.codes), glyph: 'alert', tone: 'neutral' }}
          definition={k.eventsDef}
          href="/errors"
        />
        <Kpi
          renderLink={kpiLink}
          loading={list.isPending}
          loadingLabel={t.loading}
          label={k.critical}
          value={f.critical.toLocaleString('en-NG')}
          alert={f.critical > 0}
          delta={{
            text: f.criticalCodes.length === 0 ? k.criticalNone : f.criticalCodes.join(', '),
            glyph: 'alert',
            tone: f.critical > 0 ? 'bad' : 'good',
          }}
          definition={k.criticalDef}
          href="/errors"
        />
        <Kpi
          renderLink={kpiLink}
          loading={health.isPending}
          loadingLabel={t.healthLoading}
          label={k.services}
          value={String(troubled.length)}
          alert={troubled.some((s) => s.status === 'bad')}
          delta={{
            text:
              troubled.length === 0
                ? k.servicesNone
                : k.servicesDetail(
                    troubled.map((s) => t.services[s.service] ?? s.service).join(', '),
                  ),
            glyph: troubled.length === 0 ? 'check' : 'alert',
            tone: troubled.length === 0 ? 'good' : 'bad',
          }}
          definition={k.servicesDef}
          href="/errors"
        />
        <Kpi
          renderLink={kpiLink}
          loading={alerts.isPending}
          loadingLabel={t.loading}
          label={k.alerts}
          value={String(openAlerts.length)}
          delta={{
            text: k.alertsDetail(openAlerts.filter((a) => a.severity === 'critical').length),
            glyph: 'clock',
            tone: openAlerts.some((a) => a.severity === 'critical') ? 'bad' : 'neutral',
          }}
          definition={k.alertsDef}
          href="/alerts?status=open"
        />
      </div>

      <div className="grid gap-3 md:grid-cols-4">
        <SelectField
          label={t.period}
          value={period}
          onChange={(e) => {
            set({ period: e.target.value as ErrorPeriod });
          }}
        >
          {ERROR_PERIODS.map((p) => (
            <option key={p} value={p}>
              {t.periods[p]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t.module}
          value={search.module ?? ''}
          onChange={(e) => {
            set({ module: e.target.value === '' ? undefined : e.target.value });
          }}
        >
          <option value="">{t.allModules}</option>
          {MODULES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t.store}
          value={search.store ?? ''}
          onChange={(e) => {
            set({ store: e.target.value === '' ? undefined : e.target.value });
          }}
        >
          <option value="">{t.allStores}</option>
          {(stores.data ?? []).map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t.release}
          value={search.release ?? ''}
          onChange={(e) => {
            set({ release: e.target.value === '' ? undefined : e.target.value });
          }}
        >
          <option value="">{t.allReleases}</option>
          {releases.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </SelectField>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-[10px]">
          <h2 className="t-d-h3 m-0">{t.tableTitle(t.periodWords[period])}</h2>
          {list.isError ? (
            <ErrorScreen
              error={list.error}
              onRetry={() => void list.refetch()}
              onHome={() => void navigate({ to: '/' })}
            />
          ) : list.isPending ? (
            <SkeletonTable label={t.loading} rows={6} />
          ) : (
            <Table
              caption={t.caption}
              rows={rows}
              rowKey={(r) => `${r.code}·${r.storeName ?? ''}`}
              minWidth={640}
              rowTone={(r) => (r.severity === 'critical' ? 'mismatch' : undefined)}
              empty={
                filtered ? (
                  <State
                    art="error"
                    title={t.noMatch}
                    body={t.noMatchBody}
                    action={{
                      label: t.clear,
                      variant: 'secondary',
                      onClick: () => {
                        set({ module: undefined, store: undefined, release: undefined });
                      },
                    }}
                  />
                ) : (
                  <State art="inbox" title={t.empty} body={t.emptyBody} />
                )
              }
              columns={columns}
            />
          )}
        </div>
        <aside className="flex flex-col gap-4">
          <Health />
          <OpenAlerts now={now} />
        </aside>
      </div>
    </main>
  );
}

interface Search {
  period?: ErrorPeriod;
  module?: string;
  store?: string;
  release?: string;
}

const text = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' && v.length <= 64 ? v : undefined;

export const Route = createFileRoute('/_app/errors/')({
  validateSearch: (s: Record<string, unknown>): Search => {
    const module = text(s.module);
    const store = text(s.store);
    const release = text(s.release);
    return {
      ...(isErrorPeriod(s.period) && s.period !== 'day' ? { period: s.period } : {}),
      ...(module !== undefined && MODULES.includes(module) ? { module } : {}),
      ...(store === undefined ? {} : { store }),
      ...(release === undefined ? {} : { release }),
    };
  },
  component: Errors,
});
