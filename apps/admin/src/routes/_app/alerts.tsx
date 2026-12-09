// Alert centre (brief §6.4, 14.4; no artboard: Table and StatusChip as the brief says): the platform
// alerts the Skipa team also gets on Telegram, by state, newest first, with how often each fired.
// A super admin (`admin.config`) acknowledges an open one, which stops Telegram repeating it;
// support agents read. Each alert opens the page it points to. The tab is in the URL.
import { hasPermission } from '@skipa/domain/rbac';
import { ApiError } from '@skipa/api-client';
import {
  Button,
  Feedback,
  SkeletonTable,
  State,
  StatusChip,
  Table,
  Tabs,
  type TableColumn,
} from '@skipa/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import {
  ALERT_CHIP,
  ALERT_TABS,
  alertsQuery,
  isAlertTab,
  useAcknowledge,
  type Alert,
  type AlertTab,
} from '../../features/ops/ops.ts';
import { SeverityChip } from '../../features/ops/SeverityChip.tsx';
import { en } from '../../i18n/en.ts';
import { alertHref } from '../../lib/alertLink.ts';
import { useFlash } from '../../lib/flash.ts';
import { age, useMinute } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const t = en.alerts;

function Alerts() {
  const navigate = useNavigate();
  const { status = 'active' } = Route.useSearch();
  const staff = useStaff();
  const canAck = staff !== null && hasPermission(staff.role, 'admin.config');
  const now = useMinute();
  const list = useInfiniteQuery(alertsQuery(status));
  const ack = useAcknowledge();
  const [flash, show] = useFlash();
  const [problem, setProblem] = useState<unknown>(null);
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];

  const acknowledge = (a: Alert) => {
    setProblem(null);
    ack.mutate(a.id, {
      onSuccess: () => {
        show(t.acknowledged(a.title));
      },
      onError: (error) => {
        if (error instanceof ApiError && error.code === 'SYS-409') show(t.alreadyResolved);
        else setProblem(error);
      },
    });
  };

  const columns: TableColumn<Alert>[] = [
    {
      id: 'severity',
      header: t.columns.severity,
      cell: (a) => <SeverityChip severity={a.severity} />,
    },
    {
      id: 'alert',
      header: t.columns.alert,
      cell: (a) => (
        <span className="flex max-w-[460px] flex-col whitespace-normal">
          <b id={`alert-${a.id}`} className="t-d-label">
            {a.title}
          </b>
          <span className="t-d-caption text-secondary">{a.body}</span>
          <span className="t-ref text-[12px] text-muted">{a.code}</span>
        </span>
      ),
    },
    {
      id: 'seen',
      header: t.columns.seen,
      cell: (a) => (
        <span className="flex flex-col">
          <b>{t.times(a.occurrences ?? 1)}</b>
          <span className="t-d-caption text-muted">{t.firstSeen(age(a.firstSeenAt, now))}</span>
          {a.lastSeenAt !== undefined && a.lastSeenAt !== a.firstSeenAt && (
            <span className="t-d-caption text-muted">{t.lastSeen(age(a.lastSeenAt, now))}</span>
          )}
        </span>
      ),
    },
    {
      id: 'status',
      header: t.columns.status,
      cell: (a) => (
        <StatusChip status={ALERT_CHIP[a.status]} label={t.status[a.status]} size="sm" />
      ),
    },
    {
      id: 'action',
      header: t.columns.action,
      align: 'right',
      cell: (a) => {
        const href = alertHref(a.linkPath);
        return (
          <span className="flex flex-wrap justify-end gap-2">
            {canAck && a.status === 'open' && (
              <Button
                variant="primary"
                size="sm"
                label={t.acknowledge}
                aria-label={t.acknowledgeLabel(a.title)}
                loading={ack.isPending && ack.variables === a.id}
                onClick={() => {
                  acknowledge(a);
                }}
              />
            )}
            {href !== null && (
              <Button
                variant="secondary"
                size="sm"
                label={t.open}
                aria-label={t.openLabel(a.title)}
                onClick={() => {
                  void navigate({ href });
                }}
              />
            )}
          </span>
        );
      },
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
      {!canAck && <Feedback kind="alert" tone="info" title={t.readOnly} />}

      <Tabs
        label={t.tabsLabel}
        items={ALERT_TABS.map((value) => ({ value, label: t.tabs[value] }))}
        value={status}
        onValueChange={(next) => {
          void navigate({
            to: '/alerts',
            search: next === 'active' ? {} : { status: next as AlertTab },
            replace: true,
          });
        }}
      >
        {list.isError ? (
          <ErrorScreen
            error={list.error}
            onRetry={() => void list.refetch()}
            onHome={() => void navigate({ to: '/' })}
          />
        ) : list.isPending ? (
          <SkeletonTable label={t.loading} rows={5} />
        ) : (
          <Table
            caption={t.caption(t.tabs[status])}
            rows={rows}
            rowKey={(a) => a.id}
            minWidth={900}
            rowTone={(a) =>
              a.status === 'open' && a.severity === 'critical' ? 'mismatch' : undefined
            }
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
              status === 'active' || status === 'open' ? (
                <State art="inbox" title={t.empty} body={t.emptyBody} />
              ) : (
                <State art="inbox" title={t.emptyTab} body={t.emptyTabBody} />
              )
            }
            columns={columns}
          />
        )}
      </Tabs>
      <span className="t-d-caption text-muted">{t.note}</span>
    </main>
  );
}

interface Search {
  status?: AlertTab;
}

export const Route = createFileRoute('/_app/alerts')({
  validateSearch: (s: Record<string, unknown>): Search =>
    isAlertTab(s.status) && s.status !== 'active' ? { status: s.status } : {},
  component: Alerts,
});
