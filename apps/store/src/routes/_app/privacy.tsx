// Data and privacy (SD-Privacy; RB-04, RB-05, RB-07, NF-16, SD-05), head office only: shopper data
// requests and their legal due dates, each time Skipa's team opened the store's data and why, the
// read-only audit log by kind of action, and every export with a link to download it again.
//
// A manager sees only the Exports tab, with the exports they made.
//
// Not built: approving deletions, reviewing files or resending links (Skipa carries requests out
// itself, so the page is read-only), and what exactly a Skipa access saw beyond its kind.
import {
  Button,
  Feedback,
  SelectField,
  SkeletonTable,
  State,
  StatusChip,
  type Status,
  Table,
  type TableColumn,
  Tabs,
} from '@skipa/ui';
import { useInfiniteQuery, useQuery, type UseInfiniteQueryResult } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';

import { describeError } from '../../errors.tsx';
import { rangeLabel } from '../../features/analytics/analytics.ts';
import { ExportButton } from '../../features/exports/ExportButton.tsx';
import { useDownloadExport } from '../../features/exports/exports.ts';
import {
  accessQuery,
  AUDIT_KINDS,
  auditQuery,
  daysLeft,
  describeValue,
  exportsListQuery,
  humanise,
  isOpen,
  receivedAt,
  requestsQuery,
  TABS,
  type AccessEntry,
  type AuditEntry,
  type AuditKind,
  type DataRequest,
  type PrivacyTab,
  type StoreExport,
} from '../../features/privacy/privacy.ts';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { en } from '../../i18n/en.ts';
import { naira, watDate, watTime } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const p = en.privacyPage;

const REQUEST_CHIP: Record<DataRequest['status'], Status> = {
  received: 'new',
  in_progress: 'in-progress',
  completed: 'resolved',
  rejected: 'declined',
};

const when = (iso: string) => `${watDate(iso)}, ${watTime(iso)}`;
const roleName = (role: string) => (en.roles as Record<string, string>)[role] ?? humanise(role);

interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

/** A paged list's table, with its loading, error, empty and "Show more" states. */
function Paged<T>({
  list,
  caption,
  columns,
  rowKey,
  empty,
  minWidth,
}: {
  list: UseInfiniteQueryResult<{ pages: Page<T>[] }>;
  caption: string;
  columns: TableColumn<T>[];
  rowKey: (row: T) => string;
  empty: ReactNode;
  minWidth: number;
}) {
  if (list.isError)
    return <Feedback kind="alert" tone="error" title={describeError(list.error).body} />;
  if (!list.isSuccess) return <SkeletonTable label={p.loading} rows={6} />;
  return (
    <Table
      caption={caption}
      columns={columns}
      rows={list.data.pages.flatMap((pg) => pg.data)}
      rowKey={rowKey}
      minWidth={minWidth}
      empty={empty}
      footer={
        list.hasNextPage ? (
          <div className="flex justify-end">
            <Button
              variant="tertiary"
              size="sm"
              label={p.loadMore}
              loading={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            />
          </div>
        ) : undefined
      }
    />
  );
}

function Intro({ children }: { children: ReactNode }) {
  return <p className="t-d-body m-0 max-w-[760px] text-secondary">{children}</p>;
}

function Requests({ now }: { now: Date }) {
  const list = useQuery(requestsQuery());
  const r = p.requests;
  const columns: TableColumn<DataRequest>[] = [
    { id: 'received', header: r.columns.received, cell: (x) => watDate(receivedAt(x)) },
    {
      id: 'shopper',
      header: r.columns.shopper,
      cell: (x) => <b>{x.shopperLabel ?? '—'}</b>,
    },
    { id: 'asked', header: r.columns.asked, cell: (x) => <b>{r.types[x.type]}</b> },
    {
      id: 'due',
      header: r.columns.due,
      cell: (x) => {
        if (!isOpen(x)) return watDate(x.dueAt);
        const days = daysLeft(x, now);
        return (
          <span className={days <= 5 ? 'font-bold text-status-error-text' : undefined}>
            {r.left(watDate(x.dueAt), days)}
          </span>
        );
      },
    },
    {
      id: 'status',
      header: r.columns.status,
      cell: (x) => (
        <StatusChip
          status={REQUEST_CHIP[x.status]}
          label={
            x.status === 'completed' && typeof x.completedAt === 'string'
              ? r.done(watDate(x.completedAt))
              : r.status[x.status]
          }
        />
      ),
    },
  ];
  return (
    <>
      <Intro>{r.intro}</Intro>
      {list.isError ? (
        <Feedback kind="alert" tone="error" title={describeError(list.error).body} />
      ) : !list.isSuccess ? (
        <SkeletonTable label={p.loading} rows={4} />
      ) : (
        <Table
          caption={r.caption}
          columns={columns}
          rows={list.data}
          rowKey={(x) => x.id}
          minWidth={780}
          empty={<State art="inbox" title={r.none.title} body={r.none.body} />}
        />
      )}
    </>
  );
}

function Access() {
  const list = useInfiniteQuery(accessQuery());
  const a = p.access;
  const columns: TableColumn<AccessEntry>[] = [
    { id: 'when', header: a.columns.when, cell: (x) => when(x.grantedAt) },
    { id: 'who', header: a.columns.who, cell: (x) => <b>{x.adminName}</b> },
    { id: 'shopper', header: a.columns.shopper, cell: (x) => x.subjectLabel ?? '—' },
    {
      id: 'what',
      header: a.columns.what,
      cell: (x) =>
        x.subjectType === undefined ? '—' : (a.subjects[x.subjectType] ?? humanise(x.subjectType)),
    },
    { id: 'reason', header: a.columns.reason, cell: (x) => x.reason },
  ];
  return (
    <>
      <Intro>{a.intro}</Intro>
      <Paged
        list={list}
        caption={a.caption}
        columns={columns}
        rowKey={(x) => x.id}
        minWidth={860}
        empty={<State art="inbox" title={a.none.title} body={a.none.body} />}
      />
    </>
  );
}

function Audit({
  kind,
  onKind,
}: {
  kind: AuditKind | undefined;
  onKind: (kind: AuditKind | undefined) => void;
}) {
  const scope = useBranchScope();
  const list = useInfiniteQuery(auditQuery(kind === undefined ? undefined : AUDIT_KINDS[kind]));
  const a = p.audit;
  const value = (v: unknown) => describeValue(v, naira, a);
  const branch = (id: string | null | undefined) =>
    id === null || id === undefined ? undefined : scope.branches.find((b) => b.id === id)?.name;
  const columns: TableColumn<AuditEntry>[] = [
    { id: 'when', header: a.columns.when, cell: (x) => when(x.occurredAt) },
    {
      id: 'who',
      header: a.columns.who,
      cell: (x) => (
        <span className="flex flex-col">
          <b>{x.actorName}</b>
          <span className="t-d-caption text-muted">{roleName(x.actorRole)}</span>
        </span>
      ),
    },
    {
      id: 'action',
      header: a.columns.action,
      cell: (x) => {
        const where = branch(x.branchId);
        const what = a.actions[x.action] ?? humanise(x.action);
        return where === undefined ? what : `${what} · ${where}`;
      },
    },
    { id: 'before', header: a.columns.before, cell: (x) => value(x.before) },
    { id: 'after', header: a.columns.after, cell: (x) => value(x.after) },
    { id: 'reason', header: a.columns.reason, cell: (x) => x.reason ?? '—' },
  ];
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Intro>{a.intro}</Intro>
        <div className="flex items-end gap-3 max-md:flex-wrap">
          <SelectField
            label={a.show}
            className="w-[200px]"
            value={kind ?? ''}
            onChange={(e) => {
              onKind(e.target.value === '' ? undefined : (e.target.value as AuditKind));
            }}
          >
            <option value="">{a.all}</option>
            {(Object.keys(AUDIT_KINDS) as AuditKind[]).map((k) => (
              <option key={k} value={k}>
                {a.kinds[k]}
              </option>
            ))}
          </SelectField>
          <ExportButton datasets={['audit_log']} period="month" />
        </div>
      </div>
      <Paged
        list={list}
        caption={a.caption}
        columns={columns}
        rowKey={(x) => x.id}
        minWidth={960}
        empty={
          kind === undefined ? (
            <State art="inbox" title={a.none.title} body={a.none.body} />
          ) : (
            <State
              art="inbox"
              title={a.noneOfKind.title}
              body={a.noneOfKind.body}
              action={{
                label: a.noneOfKind.clear,
                variant: 'secondary',
                onClick: () => {
                  onKind(undefined);
                },
              }}
            />
          )
        }
      />
    </>
  );
}

function Exports({ headOffice }: { headOffice: boolean }) {
  const scope = useBranchScope();
  const list = useInfiniteQuery(exportsListQuery());
  const download = useDownloadExport();
  const e = p.exports;
  const describe = (x: StoreExport) => {
    const dataset =
      (en.exports.datasets as Record<string, string>)[x.dataset] ?? humanise(x.dataset);
    const f = (x.filters ?? {}) as { branchId?: string; from?: string; to?: string };
    const where =
      f.branchId === undefined
        ? e.allBranches
        : (scope.branches.find((b) => b.id === f.branchId)?.name ?? e.allBranches);
    const dates =
      f.from === undefined && f.to === undefined
        ? e.allDates
        : rangeLabel(f.from ?? f.to ?? '', f.to ?? f.from ?? '');
    return `${dataset} · ${where} · ${dates}`;
  };
  const columns: TableColumn<StoreExport>[] = [
    { id: 'when', header: e.columns.when, cell: (x) => when(x.createdAt) },
    { id: 'who', header: e.columns.who, cell: (x) => <b>{x.requestedByName ?? '—'}</b> },
    { id: 'what', header: e.columns.what, cell: describe },
    {
      id: 'rows',
      header: e.columns.rows,
      align: 'right',
      cell: (x) => (
        <span className="tabular-nums">
          {typeof x.rowCount === 'number' ? x.rowCount.toLocaleString('en-NG') : '—'}
        </span>
      ),
    },
    {
      id: 'format',
      header: e.columns.format,
      cell: (x) => e.formats[x.format] ?? x.format.toUpperCase(),
    },
    {
      id: 'file',
      header: e.columns.file,
      cell: (x) =>
        x.status === 'ready' ? (
          <Button
            variant="link"
            size="sm"
            label={e.downloadAgain}
            aria-label={e.downloadFor(describe(x))}
            loading={download.isPending && download.variables === x.id}
            onClick={() => {
              download.mutate(x.id);
            }}
          />
        ) : (
          <span className={x.status === 'failed' ? 'text-status-error-text' : 'text-muted'}>
            {x.status === 'expired' ? e.expired : x.status === 'failed' ? e.failed : e.preparing}
          </span>
        ),
    },
  ];
  return (
    <>
      <Intro>{headOffice ? e.intro : e.managerIntro}</Intro>
      {download.isError && (
        <Feedback kind="alert" tone="error" title={describeError(download.error).body} />
      )}
      {download.isSuccess && (
        <span role="status" className="t-d-caption text-secondary">
          {e.saved(download.data)}
        </span>
      )}
      <Paged
        list={list}
        caption={e.caption}
        columns={columns}
        rowKey={(x) => x.id}
        minWidth={820}
        empty={<State art="inbox" title={e.none.title} body={e.none.body} />}
      />
    </>
  );
}

function Privacy() {
  const staff = useStaff();
  const navigate = useNavigate();
  const { tab = 'requests', kind } = Route.useSearch();
  const [now] = useState(() => new Date());
  const headOffice = staff?.role === 'head_office_admin';
  const requests = useQuery({ ...requestsQuery(), enabled: headOffice });
  if (staff === null) return null;

  const go = (next: { tab?: PrivacyTab; kind?: AuditKind }) => {
    void navigate({
      to: '/privacy',
      search: {
        ...(next.tab === undefined || next.tab === 'requests' ? {} : { tab: next.tab }),
        ...(next.kind === undefined ? {} : { kind: next.kind }),
      },
      replace: true,
    });
  };
  const open = requests.data?.filter(isOpen).length;

  const panel = () => {
    switch (tab) {
      case 'requests':
        return <Requests now={now} />;
      case 'access':
        return <Access />;
      case 'audit':
        return (
          <Audit
            kind={kind}
            onKind={(k) => {
              go({ tab: 'audit', ...(k === undefined ? {} : { kind: k }) });
            }}
          />
        );
      case 'exports':
        return <Exports headOffice />;
    }
  };

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="t-d-h1 m-0">{p.title}</h1>
        <span className="t-d-body text-secondary">{p.sub}</span>
      </div>
      {!headOffice ? (
        <>
          <Feedback kind="alert" tone="info" title={p.headOffice.exports} />
          <Exports headOffice={false} />
        </>
      ) : (
        <Tabs
          label={p.tabsLabel}
          items={TABS.map((t) => ({
            value: t,
            label: p.tabs[t],
            ...(t === 'requests' && open !== undefined && open > 0 ? { count: open } : {}),
          }))}
          value={tab}
          onValueChange={(next) => {
            go({ tab: next as PrivacyTab });
          }}
        >
          <div className="flex flex-col gap-4">{panel()}</div>
        </Tabs>
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/privacy')({
  validateSearch: (q: Record<string, unknown>): { tab?: PrivacyTab; kind?: AuditKind } => ({
    ...((TABS as readonly unknown[]).includes(q.tab) && q.tab !== 'requests'
      ? { tab: q.tab as PrivacyTab }
      : {}),
    ...(q.tab === 'audit' && typeof q.kind === 'string' && q.kind in AUDIT_KINDS
      ? { kind: q.kind as AuditKind }
      : {}),
  }),
  component: Privacy,
});
