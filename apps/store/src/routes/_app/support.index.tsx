// Support inbox (Store-B06, SD-Support, HP-10, HP-12): tickets by status, oldest unanswered
// first in New, with the shopper's store label, what they asked and the latest message, the
// order, the branch (head office's all branches), how long they've waited (red past the
// first-reply target) and their status. Updates live.
import { SkeletonTable, State, StatusChip, Table, Tabs, type TableColumn } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';

import { ErrorScreen } from '../../errors.tsx';
import { storeChannel, useLiveUpdates } from '../../features/live/live.ts';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { useMinute } from '../../features/shell/clock.ts';
import { categoryLabel, TICKET_CHIP } from '../../features/support/labels.ts';
import {
  inboxQuery,
  isLate,
  readContext,
  type Ticket,
  type TicketStatus,
} from '../../features/support/support.ts';
import { ExportButton } from '../../features/exports/ExportButton.tsx';
import { en } from '../../i18n/en.ts';
import { age, watTime } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const t = en.support;

const TABS = ['new', 'in_progress', 'waiting_for_shopper', 'resolved', 'all'] as const;
type Tab = (typeof TABS)[number];

const UPDATE_KEYS = [['store', 'support']] as const;

function Inbox() {
  const staff = useStaff();
  const scope = useBranchScope();
  const navigate = useNavigate();
  const { tab = 'new' } = Route.useSearch();
  const now = useMinute();
  const inbox = useQuery(inboxQuery(scope.branchId));
  useLiveUpdates(storeChannel(scope.branchId, staff?.organisationId), UPDATE_KEYS);

  if (staff === null) return null;
  const where = scope.branchId === null ? en.live.allBranches(scope.branches.length) : scope.name;
  const all = inbox.data ?? [];
  const byStatus = (s: TicketStatus) => all.filter((x) => x.status === s);
  // New: the longest wait first. Everything else: the latest first.
  const rows =
    tab === 'all'
      ? all
      : tab === 'new'
        ? [...byStatus('new')].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
        : byStatus(tab);

  const label = { ...t.tabs } satisfies Record<Tab, string>;
  const columns: TableColumn<Ticket>[] = [
    {
      id: 'ticket',
      header: t.columns.ticket,
      cell: (x) => (
        <Link
          to="/support/$ticketId"
          params={{ ticketId: x.id }}
          className="t-ref text-[13px] text-primary"
          onClick={(e) => {
            e.stopPropagation();
          }}
        >
          {x.ticketNumber}
        </Link>
      ),
    },
    {
      id: 'shopper',
      header: t.columns.shopper,
      cell: (x) => x.shopperLabel ?? t.none,
    },
    {
      id: 'subject',
      header: t.columns.subject,
      cell: (x) => (
        <span className="flex max-w-[300px] flex-col whitespace-normal">
          <b className="t-d-label">
            {x.subject === undefined || x.subject === '' ? categoryLabel(x.category) : x.subject}
          </b>
          {typeof x.lastMessagePreview === 'string' && (
            <span className="t-d-caption line-clamp-1 text-muted">{x.lastMessagePreview}</span>
          )}
        </span>
      ),
    },
    {
      id: 'order',
      header: t.columns.order,
      cell: (x) => {
        const o = readContext(x.context).order;
        return (
          <span className="t-ref text-[12px]">{o?.receiptNumber ?? o?.orderNumber ?? t.none}</span>
        );
      },
    },
    ...(scope.branchId === null
      ? [
          {
            id: 'branch',
            header: t.columns.branch,
            cell: (x: Ticket) => scope.branches.find((b) => b.id === x.branchId)?.name ?? t.none,
          },
        ]
      : []),
    {
      id: 'waiting',
      header: t.columns.waiting,
      cell: (x) =>
        x.status === 'resolved' ? (
          <span className="text-secondary">
            {x.resolvedAt === null || x.resolvedAt === undefined
              ? t.none
              : t.resolvedAt(watTime(x.resolvedAt))}
          </span>
        ) : (
          <span
            className={isLate(x, now) ? 'font-semibold text-status-error-text' : 'font-semibold'}
          >
            {age(x.createdAt, now)}
          </span>
        ),
    },
    {
      id: 'status',
      header: t.columns.status,
      cell: (x) => (
        <span className="inline-flex flex-wrap gap-[6px]">
          <StatusChip status={TICKET_CHIP[x.status]} size="sm" label={t.status[x.status]} />
          {isLate(x, now) && <StatusChip status="past-target" size="sm" label={t.pastTarget} />}
        </span>
      ),
    },
  ];

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{t.title}</h1>
          <span className="t-d-body text-secondary">{t.sub(where)}</span>
        </div>
        <ExportButton datasets={['support_tickets']} />
      </div>
      <Tabs
        label={t.tabsLabel}
        items={TABS.map((x) => ({
          value: x,
          label: label[x],
          ...(x === 'new' && inbox.isSuccess ? { count: byStatus('new').length } : {}),
        }))}
        value={tab}
        onValueChange={(next) => {
          void navigate({
            to: '/support',
            search: next === 'new' ? {} : { tab: next as Tab },
            replace: true,
          });
        }}
      >
        {inbox.isError ? (
          <ErrorScreen
            error={inbox.error}
            onRetry={() => void inbox.refetch()}
            onHome={() => void inbox.refetch()}
          />
        ) : inbox.isPending ? (
          <SkeletonTable label={t.loading} rows={5} />
        ) : (
          <Table
            caption={t.caption(label[tab])}
            columns={columns}
            rows={rows}
            rowKey={(x) => x.id}
            onRowClick={(x) => {
              void navigate({ to: '/support/$ticketId', params: { ticketId: x.id } });
            }}
            minWidth={1040}
            empty={<State art="inbox" title={t.empty.title} body={t.empty.body} />}
          />
        )}
      </Tabs>
      <span className="t-d-caption text-muted">{t.targetNote}</span>
    </main>
  );
}

export const Route = createFileRoute('/_app/support/')({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } =>
    TABS.includes(s.tab as Tab) && s.tab !== 'new' ? { tab: s.tab as Tab } : {},
  component: Inbox,
});
