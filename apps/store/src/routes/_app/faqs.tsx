// FAQs (Store-B11, SD-FAQs, HP-02): the store's answers the help chat uses before offering store
// support, for the whole organisation. Each row: the question with the start of its answer, the
// screens it is suggested on (and the order states it is for), whether it offers store support,
// and whether it is on, how often it was given and whether it helped (30 days, gap 24). Below: the
// questions the chat couldn't match this week, each one a start for a new answer (gap 25), and
// "Test the help chat" (gap 27). Head office adds, edits and deletes, with a different answer per
// branch if needed (gap 26); managers read.
import {
  Button,
  Feedback,
  SkeletonTable,
  State,
  StatusChip,
  Table,
  type TableColumn,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { FaqPanel } from '../../features/faqs/FaqPanel.tsx';
import { faqsQuery, type Faq } from '../../features/faqs/faqs.ts';
import { TestChat, Unmatched } from '../../features/faqs/HelpChat.tsx';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { useMinute } from '../../features/shell/clock.ts';
import { useFlash } from '../../features/shell/flash.ts';
import { en } from '../../i18n/en.ts';
import { useStaff } from '../../session.ts';

const f = en.faqs;
const SCREENS: Record<string, string> = f.screens;
const STATES: Record<string, string> = f.orderStates;

function suggestedOn(faq: Faq): string {
  const screens = faq.screens ?? [];
  const states = faq.orderStates ?? [];
  const where =
    screens.length === 0 ? f.everyScreen : screens.map((s) => SCREENS[s] ?? s).join(', ');
  return states.length === 0
    ? where
    : `${where} · ${f.ordersOnly(states.map((s) => STATES[s] ?? s).join(', '))}`;
}

function FaqsPage() {
  const staff = useStaff();
  const faqs = useQuery(faqsQuery());
  const scope = useBranchScope();
  const now = useMinute();
  const [open, setOpen] = useState<{ faq: Faq | null; question?: string } | null>(null);
  const [done, setDone] = useFlash();

  if (staff === null) return null;
  const mayEdit = staff.permissions.includes('faqs.update');
  const place = scope.branchId === null ? en.live.allBranches(scope.branches.length) : scope.name;

  const columns: TableColumn<Faq>[] = [
    {
      id: 'question',
      header: f.columns.question,
      cell: (x) => (
        <span className="flex max-w-[420px] flex-col whitespace-normal">
          <b className="t-d-label">{x.question}</b>
          <span className="t-d-caption line-clamp-2 text-muted">{x.answer}</span>
        </span>
      ),
    },
    {
      id: 'suggested',
      header: f.columns.suggested,
      cell: (x) => (
        <span className="t-d-caption inline-flex max-w-[220px] flex-col whitespace-normal">
          <span>{suggestedOn(x)}</span>
          {(x.branchAnswers ?? []).length > 0 && (
            <span className="text-muted">{f.branchOwn((x.branchAnswers ?? []).length)}</span>
          )}
        </span>
      ),
    },
    {
      id: 'asked',
      header: f.columns.asked,
      align: 'right',
      cell: (x) => (
        <span className="tabular-nums">{(x.askedCount ?? 0).toLocaleString('en-NG')}</span>
      ),
    },
    {
      id: 'helped',
      header: f.columns.helped,
      align: 'right',
      cell: (x) =>
        x.helpedPct === null || x.helpedPct === undefined ? (
          <span className="text-muted">{f.noAnswers}</span>
        ) : x.helpedPct < 60 ? (
          <b className="tabular-nums text-status-error-text">
            {x.helpedPct}%<span className="sr-only">{f.helpedLow(x.helpedPct)}</span>
          </b>
        ) : (
          <span className="tabular-nums">{x.helpedPct}%</span>
        ),
    },
    {
      id: 'support',
      header: f.columns.support,
      cell: (x) => (x.offerSupport === true ? f.offersSupport : f.noSupport),
    },
    {
      id: 'status',
      header: f.columns.status,
      cell: (x) =>
        x.active === false ? (
          <StatusChip status="draft" size="sm" label={f.off} />
        ) : (
          <StatusChip status="approved" size="sm" label={f.on} />
        ),
    },
    ...(mayEdit
      ? [
          {
            id: 'actions',
            header: f.columns.actions,
            align: 'right' as const,
            cell: (x: Faq) => (
              <Button
                variant="tertiary"
                size="sm"
                label={f.edit}
                aria-label={f.editFor(x.question)}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen({ faq: x });
                }}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{f.title}</h1>
          <span className="t-d-body text-secondary">{f.sub}</span>
        </div>
        {mayEdit && (
          <Button
            size="sm"
            icon="plus"
            label={f.add}
            onClick={() => {
              setOpen({ faq: null });
            }}
          />
        )}
      </div>
      {done !== null && <Feedback kind="toast" tone="success" title={done} />}
      {faqs.isError ? (
        <ErrorScreen
          error={faqs.error}
          onRetry={() => void faqs.refetch()}
          onHome={() => void faqs.refetch()}
        />
      ) : faqs.isPending ? (
        <SkeletonTable label={f.loading} rows={6} />
      ) : (
        <Table
          caption={f.caption}
          columns={columns}
          rows={faqs.data}
          rowKey={(x) => x.id}
          {...(mayEdit
            ? {
                onRowClick: (x: Faq) => {
                  setOpen({ faq: x });
                },
              }
            : {})}
          minWidth={1040}
          empty={<State art="inbox" title={f.empty.title} body={f.empty.body} />}
        />
      )}
      <span className="t-d-caption text-muted">{f.usageNote}</span>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Unmatched
          branchId={scope.branchId}
          place={place}
          now={now}
          onAdd={
            mayEdit
              ? (question) => {
                  setOpen({ faq: null, question });
                }
              : null
          }
        />
        <TestChat faqs={faqs.data ?? []} />
      </div>
      <Feedback
        kind="alert"
        tone="info"
        title={f.platform}
        {...(mayEdit ? {} : { body: f.readOnly })}
      />

      {open !== null && (
        <FaqPanel
          faq={open.faq}
          {...(open.question === undefined ? {} : { question: open.question })}
          branches={scope.branches}
          onClose={() => {
            setOpen(null);
          }}
          onDone={(message) => {
            setOpen(null);
            setDone(message);
          }}
        />
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/faqs')({
  component: FaqsPage,
});
