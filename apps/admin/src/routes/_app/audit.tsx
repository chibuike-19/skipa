// Audit log (Admin-A10, SA-Audit; RB-04, SA-07): every privileged action by anyone, newest first,
// with who, what, before and after, and why. Filters (period, store, kind of action) are in the URL.
// "Export (logged)" exports the same period and store through the API, so the export is itself in
// the log. Skipa team rows are highlighted.
//
// Not shown, for want of contract fields (progress log, gap 100): free-text search, each entry's
// store (rows carry a branch, not a store) and its IP.
import {
  Button,
  Feedback,
  SelectField,
  SkeletonTable,
  State,
  Table,
  type TableColumn,
} from '@skipa/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';

import { describeError, ErrorScreen } from '../../errors.tsx';
import {
  AUDIT_KINDS,
  AUDIT_PERIODS,
  auditQuery,
  describeChange,
  ExportFailed,
  humanise,
  isAuditKind,
  isAuditPeriod,
  isSkipaTeam,
  subjectOf,
  useAuditExport,
  type AuditEntry,
  type AuditKind,
  type AuditPeriod,
} from '../../features/audit/audit.ts';
import { storesQuery } from '../../features/stores/stores.ts';
import { en } from '../../i18n/en.ts';
import { naira, watDay, watTime } from '../../lib/format.ts';

const t = en.audit;

function when(iso: string, now: Date) {
  const d = new Date(iso);
  return watDay(d) === watDay(now) ? watTime(d) : `${watDay(d)}, ${watTime(d)}`;
}

function Audit() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const filter = {
    period: search.period ?? 'week',
    organisationId: search.store ?? null,
    kind: search.kind ?? null,
  };
  const stores = useQuery(storesQuery({ q: '', status: null }));
  const list = useInfiniteQuery(auditQuery(filter));
  const exporting = useAuditExport();
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  const now = new Date();
  const filtered = search.store !== undefined || search.kind !== undefined;

  /** Change some filters, keeping the rest as they are in the URL now. */
  const go = (patch: Search) => {
    void navigate({
      from: '/audit',
      to: '/audit',
      search: (prev: Search): Search => {
        const next = { ...prev, ...patch };
        return {
          ...(next.period === undefined || next.period === 'week' ? {} : { period: next.period }),
          ...(next.store === undefined ? {} : { store: next.store }),
          ...(next.kind === undefined ? {} : { kind: next.kind }),
        };
      },
      replace: true,
    });
  };

  const columns: TableColumn<AuditEntry>[] = [
    {
      id: 'when',
      header: t.columns.when,
      cell: (e) => <span className="whitespace-nowrap">{when(e.occurredAt, now)}</span>,
    },
    {
      id: 'who',
      header: t.columns.who,
      cell: (e) => (
        <span className="flex flex-col">
          <b className="t-d-label">{e.actorName}</b>
          <span className="t-d-caption text-muted">
            {(en.roles as Record<string, string>)[e.actorRole] ?? humanise(e.actorRole)}
          </span>
        </span>
      ),
    },
    {
      id: 'action',
      header: t.columns.action,
      cell: (e) => {
        const subject = subjectOf(e);
        return (
          <span className="flex max-w-[240px] flex-col whitespace-normal">
            <span className="font-semibold">{t.actions[e.action] ?? humanise(e.action)}</span>
            {subject !== null && (
              <code className="font-mono text-[12px] text-muted">{subject}</code>
            )}
          </span>
        );
      },
    },
    {
      id: 'change',
      header: t.columns.change,
      cell: (e) => {
        const c = describeChange(
          e.before,
          e.after,
          naira,
          t,
          e.action.startsWith('platform_settings.'),
        );
        return (
          <span className="inline-block max-w-[260px] whitespace-normal">
            {c.before === null ? c.after : t.arrow(c.before, c.after)}
          </span>
        );
      },
    },
    {
      id: 'reason',
      header: t.columns.reason,
      cell: (e) => (
        <span className="inline-block max-w-[220px] whitespace-normal text-secondary">
          {e.reason ?? '—'}
        </span>
      ),
    },
  ];

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{t.title}</h1>
          <span className="t-d-body text-secondary">{t.sub}</span>
        </div>
        <Button
          variant="secondary"
          size="sm"
          icon="download"
          label={exporting.isPending ? t.exporting : t.export}
          loading={exporting.isPending}
          onClick={() => {
            exporting.mutate(filter);
          }}
        />
      </div>
      {exporting.isSuccess && (
        <Feedback kind="toast" tone="success" title={t.exported(exporting.data.rows)} />
      )}
      {exporting.isError && (
        <Feedback
          kind="alert"
          tone="error"
          title={
            exporting.error instanceof ExportFailed
              ? t.exportFailed
              : describeError(exporting.error).body
          }
        />
      )}
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-[repeat(3,minmax(0,220px))]">
        <SelectField
          label={t.period}
          value={filter.period}
          onChange={(e) => {
            go({ period: isAuditPeriod(e.target.value) ? e.target.value : 'week' });
          }}
        >
          {AUDIT_PERIODS.map((p) => (
            <option key={p} value={p}>
              {t.periods[p]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t.store}
          value={search.store ?? ''}
          onChange={(e) => {
            go({ store: e.target.value === '' ? undefined : e.target.value });
          }}
        >
          <option value="">{t.allStores}</option>
          {(stores.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t.kind}
          value={search.kind ?? ''}
          onChange={(e) => {
            go({ kind: isAuditKind(e.target.value) ? e.target.value : undefined });
          }}
        >
          <option value="">{t.allKinds}</option>
          {(Object.keys(AUDIT_KINDS) as AuditKind[]).map((k) => (
            <option key={k} value={k}>
              {t.kinds[k]}
            </option>
          ))}
        </SelectField>
      </div>
      {list.isError ? (
        <ErrorScreen
          error={list.error}
          onRetry={() => void list.refetch()}
          onHome={() => void navigate({ to: '/' })}
        />
      ) : list.isPending ? (
        <SkeletonTable label={t.loading} rows={8} />
      ) : (
        <Table
          caption={t.caption}
          rows={rows}
          rowKey={(e) => e.id}
          minWidth={980}
          rowTone={(e) => (isSkipaTeam(e) ? 'new' : undefined)}
          footer={
            <div className="flex items-center justify-between gap-3">
              <span className="t-d-caption text-muted">{t.shown(rows.length)}</span>
              {list.hasNextPage && (
                <Button
                  variant="secondary"
                  size="sm"
                  label={t.more}
                  loading={list.isFetchingNextPage}
                  onClick={() => void list.fetchNextPage()}
                />
              )}
            </div>
          }
          empty={
            filtered ? (
              <State
                art="inbox"
                title={t.noMatch}
                body={t.noMatchBody}
                action={{
                  label: t.clear,
                  variant: 'secondary',
                  onClick: () => {
                    go({ store: undefined, kind: undefined });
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
      <span className="t-d-caption text-muted">{t.note}</span>
    </main>
  );
}

interface Search {
  period?: AuditPeriod | undefined;
  store?: string | undefined;
  kind?: AuditKind | undefined;
}

const ID = /^[0-9a-f-]{36}$/;

export const Route = createFileRoute('/_app/audit')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(isAuditPeriod(s.period) && s.period !== 'week' ? { period: s.period } : {}),
    ...(typeof s.store === 'string' && ID.test(s.store) ? { store: s.store } : {}),
    ...(isAuditKind(s.kind) ? { kind: s.kind } : {}),
  }),
  component: Audit,
});
