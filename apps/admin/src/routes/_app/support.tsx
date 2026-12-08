// Support (Admin-A09, SA-Support; 11.1, HP-02, HP-12, HP-13): every store's tickets, newest first;
// the ones stores escalated to Skipa as platform faults; and Skipa's own FAQs that the help chat
// uses at every store. Stores answer their shoppers, so tickets are read here; an order opens its
// trace from its thread. A super admin (`admin.config`) adds and edits platform FAQs; support agents read. The tab
// is in the URL.
//
// Gap 98: the API's figures (open and escalated at every store, the median first reply and what
// the help chat solved over 30 days), each ticket's subject and its whole thread, and each FAQ's
// topic and use (asked, helped, didn't help). "Handed to a store" isn't counted by the API; "Didn't
// help" stands in.
import { hasPermission } from '@skipa/domain/rbac';
import {
  Button,
  cx,
  Feedback,
  Kpi,
  SkeletonTable,
  State,
  StatusChip,
  Table,
  Tabs,
  type TableColumn,
} from '@skipa/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { FaqPanel } from '../../features/ops/FaqPanel.tsx';
import {
  FIRST_REPLY_TARGET_MINUTES,
  isSupportTab,
  pastTarget,
  platformFaqsQuery,
  supportSummaryQuery,
  SUPPORT_TABS,
  TICKET_CHIP,
  ticketsQuery,
  type Faq,
  type SupportTab,
  type Ticket,
} from '../../features/ops/ops.ts';
import { TicketThread } from '../../features/ops/TicketThread.tsx';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { age, useMinute, watTime } from '../../lib/format.ts';
import { kpiLink } from '../../lib/kpiLink.tsx';
import { useStaff } from '../../session.ts';

const t = en.support;
const q = en.platformFaqs;

function Tickets({ tab, now }: { tab: 'all' | 'escalated'; now: Date }) {
  const navigate = useNavigate();
  const list = useInfiniteQuery(ticketsQuery(tab === 'all' ? null : true));
  const summary = useQuery(supportSummaryQuery);
  const [open, setOpen] = useState<Ticket | null>(null);
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  const s = summary.data;
  const k = t.figures;
  const loading = summary.isPending;
  const reply = s?.medianFirstReplyMinutes ?? null;
  const solved = s?.chatbotSolvedPct ?? null;
  const replyOk = reply === null || reply <= FIRST_REPLY_TARGET_MINUTES;

  const columns: TableColumn<Ticket>[] = [
    {
      id: 'ticket',
      header: t.columns.ticket,
      cell: (r) => (
        <button
          type="button"
          aria-label={t.openLabel(r.ticketNumber)}
          className="t-ref cursor-pointer border-0 bg-transparent p-0 text-[12px] text-primary underline underline-offset-2"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(r);
          }}
        >
          {r.ticketNumber}
        </button>
      ),
    },
    {
      id: 'store',
      header: t.columns.store,
      cell: (r) => (
        <span className="inline-block min-w-[120px] max-w-[170px] whitespace-normal">
          {r.storeName ?? '—'}
        </span>
      ),
    },
    {
      id: 'subject',
      header: t.columns.subject,
      cell: (r) => (
        <span className="flex min-w-[180px] max-w-[260px] flex-col whitespace-normal">
          <b className="t-d-label">{r.subject ?? t.categories[r.category] ?? r.category}</b>
          {typeof r.subject === 'string' && (
            <span className="t-d-caption text-muted">{t.categories[r.category] ?? r.category}</span>
          )}
        </span>
      ),
    },
    {
      id: 'escalated',
      header: t.columns.escalated,
      cell: (r) =>
        typeof r.escalatedAt === 'string' || tab === 'escalated' ? (
          <span className="font-semibold text-status-error-text">{t.platformFault}</span>
        ) : (
          <span className="font-semibold text-muted">{t.storeOnly}</span>
        ),
    },
    {
      id: 'waiting',
      header: t.columns.waiting,
      cell: (r) => {
        if (r.status === 'resolved')
          return (
            <span>
              {typeof r.resolvedAt === 'string' ? t.resolvedAt(watTime(r.resolvedAt)) : '—'}
            </span>
          );
        const late = pastTarget(r, now);
        return (
          <span className="flex flex-col">
            <span className={cx('font-semibold', late && 'text-status-error-text')}>
              {age(r.createdAt, now)}
            </span>
            {late && <span className="t-d-caption text-status-error-text">{t.pastTarget}</span>}
          </span>
        );
      },
    },
    {
      id: 'status',
      header: t.columns.status,
      cell: (r) => <StatusChip status={TICKET_CHIP[r.status]} size="sm" />,
    },
  ];

  if (list.isError)
    return (
      <ErrorScreen
        error={list.error}
        onRetry={() => void list.refetch()}
        onHome={() => void navigate({ to: '/' })}
      />
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Kpi
          renderLink={kpiLink}
          loading={loading}
          loadingLabel={t.loading}
          label={k.open}
          value={s === undefined ? '—' : String(s.open)}
          delta={{ text: k.openAll, glyph: 'chat', tone: 'neutral' }}
          definition={k.openAllDef}
          href="/support"
        />
        <Kpi
          renderLink={kpiLink}
          loading={loading}
          loadingLabel={t.loading}
          label={k.escalated}
          value={s === undefined ? '—' : String(s.escalated)}
          alert={(s?.escalated ?? 0) > 0}
          delta={{
            text: k.escalatedBoth(s?.escalated ?? 0),
            glyph: 'alert',
            tone: (s?.escalated ?? 0) > 0 ? 'bad' : 'good',
          }}
          definition={k.escalatedDef}
          href="/support?tab=escalated"
        />
        <Kpi
          renderLink={kpiLink}
          loading={loading}
          loadingLabel={t.loading}
          label={k.reply}
          value={reply === null ? '—' : k.replyValue(reply)}
          alert={!replyOk}
          delta={{
            text: reply === null ? k.replyNone : k.replyDetail(FIRST_REPLY_TARGET_MINUTES, replyOk),
            glyph: 'clock',
            tone: reply === null ? 'neutral' : replyOk ? 'good' : 'bad',
          }}
          definition={k.replyDef}
          href="/support"
        />
        <Kpi
          renderLink={kpiLink}
          loading={loading}
          loadingLabel={t.loading}
          label={k.chatbot}
          value={solved === null ? '—' : k.chatbotValue(solved)}
          delta={{
            text: solved === null || s === undefined ? k.chatbotNone : k.chatbotDetail(s.questions),
            glyph: 'chat',
            tone: 'neutral',
          }}
          definition={k.chatbotDef}
          href="/support?tab=faqs"
        />
      </div>
      {list.isPending ? (
        <SkeletonTable label={t.loading} rows={5} />
      ) : (
        <Table
          caption={t.caption(t.tabs[tab])}
          rows={rows}
          rowKey={(r) => r.id}
          minWidth={960}
          onRowClick={(r) => {
            setOpen(r);
          }}
          rowTone={(r) => (pastTarget(r, now) ? 'mismatch' : undefined)}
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
            tab === 'all' ? (
              <State art="inbox" title={t.empty} body={t.emptyBody} />
            ) : (
              <State art="inbox" title={t.emptyEscalated} body={t.emptyEscalatedBody} />
            )
          }
          columns={columns}
        />
      )}
      <span className="t-d-caption text-muted">{t.note}</span>
      {open !== null && (
        <TicketThread
          ticket={open}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}

function PlatformFaqs({ canEdit }: { canEdit: boolean }) {
  const navigate = useNavigate();
  const faqs = useQuery(platformFaqsQuery);
  const [editing, setEditing] = useState<Faq | 'new' | null>(null);
  const [flash, show] = useFlash();

  const columns: TableColumn<Faq>[] = [
    {
      id: 'question',
      header: q.columns.question,
      cell: (f) => (
        <span className="flex max-w-[420px] flex-col whitespace-normal">
          <b className="t-d-label">{f.question}</b>
          <span className="t-d-caption line-clamp-2 text-secondary">{f.answer}</span>
        </span>
      ),
    },
    {
      id: 'topic',
      header: q.columns.topic,
      cell: (f) =>
        f.topic === undefined || f.topic === null ? (
          <span className="text-muted">{q.noTopic}</span>
        ) : (
          q.topics[f.topic]
        ),
    },
    {
      id: 'asked',
      header: q.columns.asked,
      align: 'right',
      cell: (f) => (f.askedCount ?? 0).toLocaleString('en-NG'),
    },
    {
      id: 'helped',
      header: q.columns.helped,
      align: 'right',
      cell: (f) =>
        f.helpedPct === undefined || f.helpedPct === null ? (
          <span className="text-muted">—</span>
        ) : (
          <b className={cx(f.helpedPct < 60 && 'text-status-error-text')}>
            {q.helpedValue(f.helpedPct)}
          </b>
        ),
    },
    {
      id: 'notHelped',
      header: q.columns.notHelped,
      align: 'right',
      cell: (f) => (f.notHelpedCount ?? 0).toLocaleString('en-NG'),
    },
    {
      id: 'shown',
      header: q.columns.shown,
      cell: (f) =>
        f.active === false ? (
          <StatusChip status="paused" label={q.hiddenChip} size="sm" />
        ) : (
          <StatusChip status="live" label={q.shownChip} size="sm" />
        ),
    },
    ...(canEdit
      ? [
          {
            id: 'action',
            header: q.columns.action,
            align: 'right' as const,
            cell: (f: Faq) => (
              <Button
                variant="tertiary"
                size="sm"
                label={q.edit}
                aria-label={q.editLabel(f.question)}
                onClick={() => {
                  setEditing(f);
                }}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <span className="t-d-body max-w-[760px] text-secondary">{q.intro}</span>
        {canEdit && (
          <Button
            size="sm"
            icon="plus"
            label={q.add}
            onClick={() => {
              setEditing('new');
            }}
          />
        )}
      </div>
      {flash !== null && <Feedback kind="toast" tone="success" title={flash} />}
      {!canEdit && <Feedback kind="alert" tone="info" title={q.readOnly} />}
      {faqs.isError ? (
        <ErrorScreen
          error={faqs.error}
          onRetry={() => void faqs.refetch()}
          onHome={() => void navigate({ to: '/' })}
        />
      ) : faqs.isPending ? (
        <SkeletonTable label={q.loading} rows={5} />
      ) : (
        <Table
          caption={q.caption}
          rows={faqs.data}
          rowKey={(f) => f.id}
          minWidth={900}
          empty={<State art="inbox" title={q.empty} body={q.emptyBody} />}
          columns={columns}
        />
      )}
      {editing !== null && (
        <FaqPanel
          faq={editing === 'new' ? null : editing}
          onClose={() => {
            setEditing(null);
          }}
          onDone={(message) => {
            setEditing(null);
            show(message);
          }}
        />
      )}
    </div>
  );
}

function Support() {
  const navigate = useNavigate();
  const { tab = 'all' } = Route.useSearch();
  const staff = useStaff();
  const canEdit = staff !== null && hasPermission(staff.role, 'admin.config');
  const now = useMinute();
  const summary = useQuery(supportSummaryQuery);

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="t-d-h1 m-0">{t.title}</h1>
        <span className="t-d-body text-secondary">{t.sub}</span>
      </div>
      <Tabs
        label={t.tabsLabel}
        items={SUPPORT_TABS.map((value) => ({
          value,
          label: t.tabs[value],
          ...(value === 'escalated' && summary.data !== undefined && summary.data.escalated > 0
            ? { count: summary.data.escalated }
            : {}),
        }))}
        value={tab}
        onValueChange={(next) => {
          void navigate({
            to: '/support',
            search: next === 'all' ? {} : { tab: next as SupportTab },
            replace: true,
          });
        }}
      >
        {tab === 'faqs' ? <PlatformFaqs canEdit={canEdit} /> : <Tickets tab={tab} now={now} />}
      </Tabs>
    </main>
  );
}

interface Search {
  tab?: SupportTab;
}

export const Route = createFileRoute('/_app/support')({
  validateSearch: (s: Record<string, unknown>): Search =>
    isSupportTab(s.tab) && s.tab !== 'all' ? { tab: s.tab } : {},
  component: Support,
});
