// Refunds and disputes (SA-Refunds, PY-09, 11.1): every store's chargebacks with the date raised,
// the store, their deadline, the evidence sent (or why its upload failed and how often), who pays
// (8.4) and the outcome. Tabs by state are in the URL. A super admin with `admin.billing` sends the
// evidence again when it hasn't gone (open, never sent); everyone else reads. Each order opens its
// trace. Below, every store's refunds with who pays, filtered to "Skipa pays" when asked (the
// canvas's tab: the API lists refunds apart from chargebacks). "Export (logged)" comes with exports
// in a later part.
import { hasPermission } from '@skipa/domain/rbac';
import { ApiError } from '@skipa/api-client';
import {
  Button,
  Feedback,
  Kpi,
  SkeletonTable,
  State,
  StatusChip,
  Table,
  Tabs,
  type TableColumn,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';

import { Refunds } from '../../features/money/Refunds.tsx';
import { useState } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import {
  canResend,
  DISPUTE_CHIP,
  DISPUTE_TABS,
  disputeFigures,
  disputesQuery,
  dueSoon,
  inTab,
  useResendEvidence,
  uploadFailed,
  type Dispute,
  type DisputeTab,
} from '../../features/money/money.ts';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { naira, useMinute, watDate, watTime } from '../../lib/format.ts';
import { kpiLink } from '../../lib/kpiLink.tsx';
import { useStaff } from '../../session.ts';

const t = en.disputes;

function deadline(d: Dispute, now: Date): { text: string; late: boolean } {
  if (d.status === 'open') {
    const minutes = Math.floor((Date.parse(d.dueAt) - now.getTime()) / 60_000);
    if (minutes <= 0) return { text: t.overdue, late: true };
    const a = en.common.age;
    const left =
      minutes < 60
        ? a.minutes(minutes)
        : minutes < 24 * 60
          ? a.hours(Math.floor(minutes / 60), 0)
          : t.days(Math.floor(minutes / (24 * 60)));
    return { text: t.dueIn(left), late: dueSoon(d, now) };
  }
  if (d.status === 'evidence_submitted' || d.status === 'awaiting_bank')
    return { text: t.bankDecides, late: false };
  return { text: t.decided, late: false };
}

function Disputes() {
  const navigate = useNavigate();
  const { tab = 'all' } = Route.useSearch();
  const staff = useStaff();
  const canBill = staff !== null && hasPermission(staff.role, 'admin.billing');
  const now = useMinute();
  const list = useQuery(disputesQuery);
  const resend = useResendEvidence();
  const [flash, show] = useFlash();
  const [problem, setProblem] = useState<unknown>(null);

  const all = list.data ?? [];
  const f = disputeFigures(all, now);
  const k = t.figures;
  const counts: Record<DisputeTab, number> = {
    all: all.length,
    open: all.filter((d) => inTab(d, 'open')).length,
    bank: all.filter((d) => inTab(d, 'bank')).length,
    decided: all.filter((d) => inTab(d, 'decided')).length,
  };
  const rows = all.filter((d) => inTab(d, tab));

  const send = (d: Dispute) => {
    setProblem(null);
    resend.mutate(d.id, {
      onSuccess: () => {
        show(t.resent(d.orderNumber ?? t.unknownOrder));
      },
      onError: (error) => {
        if (error instanceof ApiError && error.code === 'SYS-409') show(t.already);
        else setProblem(error);
      },
    });
  };

  const columns: TableColumn<Dispute>[] = [
    {
      id: 'receipt',
      header: t.columns.receipt,
      cell: (d) => (
        <span className="flex flex-col">
          <Link
            to="/transactions/$orderId"
            params={{ orderId: d.orderId }}
            aria-label={t.trace(d.orderNumber ?? t.unknownOrder)}
            className="t-ref text-[13px] text-primary underline-offset-2 hover:underline"
          >
            {d.orderNumber ?? t.unknownOrder}
          </Link>
          <span className="t-d-caption text-secondary">
            {[d.storeName, d.branchName].filter((x) => x !== undefined).join(' · ') || '—'}
          </span>
          {d.createdAt !== undefined && (
            <span className="t-d-caption text-muted">{t.raisedOn(watDate(d.createdAt))}</span>
          )}
        </span>
      ),
    },
    {
      id: 'amount',
      header: t.columns.amount,
      align: 'right',
      cell: (d) => <b>{naira(d.amountKobo)}</b>,
    },
    {
      id: 'reason',
      header: t.columns.reason,
      // The canvas has no action column; "Send evidence again" sits under the evidence it sends.
      cell: (d) => {
        const sent = d.evidenceSubmittedAt ?? null;
        const failed = uploadFailed(d);
        const lastAt = d.evidenceLastAttemptAt ?? null;
        return (
          <span className="flex max-w-[260px] flex-col items-start">
            <span>{d.category ?? t.noReason}</span>
            <span
              className={
                sent === null && d.status === 'open'
                  ? 't-d-caption font-semibold text-status-error-text'
                  : 't-d-caption text-secondary'
              }
            >
              {failed
                ? t.uploadFailed(d.evidenceAttempts ?? 0, lastAt === null ? null : watTime(lastAt))
                : sent === null
                  ? t.notSent
                  : t.sentOn(watDate(sent))}
            </span>
            {failed && (
              <span className="t-d-caption whitespace-normal text-muted">
                {d.evidenceLastError}
              </span>
            )}
            {canBill && canResend(d) && (
              <span className="mt-2">
                <Button
                  variant="secondary"
                  size="sm"
                  label={t.resend}
                  loading={resend.isPending && resend.variables === d.id}
                  onClick={() => {
                    send(d);
                  }}
                />
              </span>
            )}
          </span>
        );
      },
    },
    {
      id: 'deadline',
      header: t.columns.deadline,
      cell: (d) => {
        const due = deadline(d, now);
        return (
          <span className="flex flex-col">
            <b className={due.late ? 'text-status-error-text' : undefined}>{due.text}</b>
            <span className="t-d-caption text-muted">{watDate(d.dueAt)}</span>
          </span>
        );
      },
    },
    {
      id: 'who',
      header: t.columns.who,
      cell: (d) => (d.liability === undefined ? '—' : t.liability[d.liability]),
    },
    {
      id: 'status',
      header: t.columns.status,
      cell: (d) => (
        <StatusChip status={DISPUTE_CHIP[d.status]} label={t.chips[d.status]} size="sm" />
      ),
    },
  ];

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="t-d-h1 m-0">{t.title}</h1>
        <span className="t-d-body text-secondary">{t.sub}</span>
      </div>

      {flash !== null && <Feedback kind="toast" tone="success" title={flash} />}
      {problem !== null && (
        <Feedback
          kind="alert"
          tone="error"
          title={describeError(problem).body}
          onDismiss={() => {
            setProblem(null);
          }}
        />
      )}

      {list.isError ? (
        <ErrorScreen
          error={list.error}
          onRetry={() => void list.refetch()}
          onHome={() => void navigate({ to: '/' })}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Kpi
              renderLink={kpiLink}
              loading={list.isPending}
              loadingLabel={t.loading}
              label={k.open}
              value={String(f.open)}
              alert={f.dueSoon > 0}
              delta={{
                text: k.dueSoon(f.dueSoon),
                glyph: 'clock',
                tone: f.dueSoon > 0 ? 'bad' : 'neutral',
              }}
              definition={k.openDef}
              href="/disputes?tab=open"
            />
            <Kpi
              renderLink={kpiLink}
              loading={list.isPending}
              loadingLabel={t.loading}
              label={k.bank}
              value={String(f.bank)}
              delta={{ text: k.bankDetail(naira(f.bankKobo)), glyph: 'clock', tone: 'neutral' }}
              definition={k.bankDef}
              href="/disputes?tab=bank"
            />
            <Kpi
              renderLink={kpiLink}
              loading={list.isPending}
              loadingLabel={t.loading}
              label={k.won}
              value={k.wonValue(f.won, f.decided)}
              delta={{ text: k.wonDetail(naira(f.keptKobo)), glyph: 'check', tone: 'good' }}
              definition={k.wonDef}
              href="/disputes?tab=decided"
            />
            <Kpi
              renderLink={kpiLink}
              loading={list.isPending}
              loadingLabel={t.loading}
              label={k.skipa}
              value={naira(f.skipaKobo)}
              delta={{ text: k.skipaDetail(f.skipaCount), glyph: 'alert', tone: 'neutral' }}
              definition={k.skipaDef}
              href="/disputes?tab=decided"
            />
          </div>

          <Tabs
            label={t.tabsLabel}
            items={DISPUTE_TABS.map((value) => ({
              value,
              label: t.tabs[value],
              ...(list.isPending ? {} : { count: counts[value] }),
            }))}
            value={tab}
            onValueChange={(next) => {
              void navigate({
                to: '/disputes',
                search: next === 'all' ? {} : { tab: next as DisputeTab },
                replace: true,
              });
            }}
          >
            {list.isPending ? (
              <SkeletonTable label={t.loading} rows={5} />
            ) : (
              <Table
                caption={t.caption(t.tabs[tab])}
                rows={rows}
                rowKey={(d) => d.id}
                minWidth={960}
                rowTone={(d) => (dueSoon(d, now) ? 'mismatch' : undefined)}
                empty={
                  all.length === 0 ? (
                    <State art="receipt" title={t.empty} body={t.emptyBody} />
                  ) : (
                    <State art="receipt" title={t.emptyTab} body={t.emptyTabBody} />
                  )
                }
                columns={columns}
              />
            )}
          </Tabs>
          <Refunds />
          <span className="t-d-caption text-muted">{t.whoPays}</span>
        </>
      )}
    </main>
  );
}

interface Search {
  tab?: DisputeTab;
}

export const Route = createFileRoute('/_app/disputes')({
  validateSearch: (s: Record<string, unknown>): Search =>
    DISPUTE_TABS.includes(s.tab as DisputeTab) && s.tab !== 'all'
      ? { tab: s.tab as DisputeTab }
      : {},
  component: Disputes,
});
