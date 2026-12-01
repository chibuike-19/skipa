// FAQs (Store-B11, SD-FAQs, HP-02): the store's answers the help chat uses before offering store
// support, for the whole organisation. Each row: the question with the start of its answer, the
// screens it is suggested on (and the order states it is for), whether it offers store support,
// and whether it is on. Head office adds, edits and deletes; managers read.
//
// Not shown, for want of contract fields (progress log, F5 gaps): how often each answer was asked
// and helped, the questions the chat couldn't match, a different answer for one branch, and the
// canvas's "Test the help chat" panel (matching is a shopper call, device token only).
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
  const [open, setOpen] = useState<{ faq: Faq | null } | null>(null);
  const [done, setDone] = useFlash();

  if (staff === null) return null;
  const mayEdit = staff.permissions.includes('faqs.update');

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
        <span className="t-d-caption inline-block max-w-[220px] whitespace-normal">
          {suggestedOn(x)}
        </span>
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
          minWidth={880}
          empty={<State art="inbox" title={f.empty.title} body={f.empty.body} />}
        />
      )}
      <Feedback
        kind="alert"
        tone="info"
        title={f.platform}
        {...(mayEdit ? {} : { body: f.readOnly })}
      />

      {open !== null && (
        <FaqPanel
          faq={open.faq}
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
