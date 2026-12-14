// A support ticket (SD-Support ticket, HP-08–13): the conversation with the shopper and the store's
// internal notes, a composer for a reply or a note ("Send and mark waiting" too), the details
// attached when the ticket was opened, and the actions: refund the order in full, escalate to
// Skipa (platform fault) with what went wrong and a note, mark resolved or reopen. The header gives
// the shopper's store label and when the first reply came if it was late; once escalated, the
// page says when instead of offering it again. Updates live from the branch stream.
import { REFUNDABLE_ORDER_STATUSES } from '@skipa/domain/refunds';
import { Breadcrumbs, Button, Feedback, Segmented, StatusChip, TextArea } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import { storeChannel, useLiveUpdates } from '../../features/live/live.ts';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { useMinute } from '../../features/shell/clock.ts';
import { useFlash } from '../../features/shell/flash.ts';
import { categoryLabel, TICKET_CHIP } from '../../features/support/labels.ts';
import {
  isLate,
  lateReply,
  messagesQuery,
  readContext,
  ticketQuery,
  useEscalate,
  useSendMessage,
  useSetStatus,
  type RefundReason,
  type Ticket,
} from '../../features/support/support.ts';
import {
  Attached,
  EscalateDialog,
  RefundDialog,
  Thread,
} from '../../features/support/TicketParts.tsx';
import { en } from '../../i18n/en.ts';
import { watTime } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const t = en.support;
const k = t.ticket;

const UPDATE_KEYS = [['store', 'support']] as const;
const REFUNDABLE: readonly string[] = REFUNDABLE_ORDER_STATUSES;

/** The refund reason that fits the ticket's category best. */
const REASON_FOR: Record<string, RefundReason> = {
  payment: 'charged_twice',
  refund: 'other',
  wrong_price: 'wrong_price',
  exit: 'other',
  app: 'other',
  other: 'other',
};

function Composer({ ticket }: { ticket: Ticket }) {
  const [mode, setMode] = useState<'reply' | 'note'>('reply');
  const [text, setText] = useState('');
  const [tried, setTried] = useState(false);
  const [done, setDone] = useFlash();
  const send = useSendMessage(ticket.id);
  const status = useSetStatus(ticket.id);
  const note = mode === 'note';
  const body = text.trim();

  const submit = (thenWaiting: boolean) => {
    setTried(true);
    if (body === '') return;
    send.mutate(
      { body, internal: note },
      {
        onSuccess: () => {
          setText('');
          setTried(false);
          if (thenWaiting)
            status.mutate('waiting_for_shopper', {
              onSuccess: () => {
                setDone(k.done.waiting);
              },
            });
          else setDone(note ? k.done.note : k.done.sent);
        },
      },
    );
  };

  return (
    <form
      noValidate
      className="flex flex-none flex-col gap-[10px] border-t border-subtle bg-sunken px-5 py-[14px]"
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
    >
      <Segmented
        label={k.mode}
        items={[
          { value: 'reply', label: k.reply },
          { value: 'note', label: k.internal },
        ]}
        value={mode}
        onValueChange={(v) => {
          setMode(v as 'reply' | 'note');
        }}
        className="self-start"
      />
      <TextArea
        label={note ? k.noteLabel : k.message}
        hint={note ? k.noteHint : k.replyHint}
        rows={3}
        maxLength={4000}
        value={text}
        {...(tried && body === '' ? { error: k.empty } : {})}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
      {(send.error ?? status.error) !== null && (
        <Feedback
          kind="alert"
          tone="error"
          title={describeError(send.error ?? status.error).body}
        />
      )}
      {done !== null && <Feedback kind="toast" tone="success" title={done} />}
      <div className="flex flex-wrap justify-end gap-2">
        {!note && ticket.status !== 'resolved' && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            label={k.sendWaiting}
            loading={status.isPending}
            onClick={() => {
              submit(true);
            }}
          />
        )}
        <Button
          type="submit"
          size="sm"
          icon={note ? undefined : 'send'}
          label={note ? k.addNote : k.send}
          loading={send.isPending}
        />
      </div>
    </form>
  );
}

function TicketPage() {
  const { ticketId } = Route.useParams();
  const staff = useStaff();
  const scope = useBranchScope();
  const now = useMinute();
  const ticket = useQuery(ticketQuery(ticketId));
  const messages = useQuery(messagesQuery(ticketId));
  const status = useSetStatus(ticketId);
  const escalate = useEscalate(ticketId);
  const [dialog, setDialog] = useState<'escalate' | 'refund' | null>(null);
  const [done, setDone] = useFlash();
  const branchId = ticket.data?.branchId ?? null;
  useLiveUpdates(
    branchId === null ? null : storeChannel(branchId, staff?.organisationId),
    UPDATE_KEYS,
  );

  if (staff === null) return null;
  if (ticket.isError)
    return (
      <main className="px-6 py-5 xl:px-10 xl:py-7">
        <ErrorScreen
          error={ticket.error}
          onRetry={() => void ticket.refetch()}
          onHome={() => void ticket.refetch()}
        />
      </main>
    );
  if (ticket.data === undefined) return null;

  const x = ticket.data;
  const context = readContext(x.context);
  const order = context.order;
  const late = isLate(x, now);
  const branch = scope.branches.find((b) => b.id === x.branchId)?.name ?? x.storeName ?? '';
  const replyAfter = lateReply(x);
  const targetMin =
    x.firstReplyDueAt === undefined
      ? null
      : Math.round((Date.parse(x.firstReplyDueAt) - Date.parse(x.createdAt)) / 60_000);
  const sub = [
    ...(x.shopperLabel === undefined ? [] : [x.shopperLabel]),
    x.ticketNumber,
    branch,
    k.opened(watTime(x.createdAt)),
    ...(replyAfter !== null
      ? [`${k.repliedAfter(replyAfter)}${targetMin === null ? '' : ` ${k.target(targetMin)}`}`]
      : x.status === 'new' && x.firstReplyDueAt !== undefined
        ? [k.dueBy(watTime(x.firstReplyDueAt))]
        : []),
    ...(typeof x.escalatedToHeadOfficeAt === 'string'
      ? [k.headOfficeAt(watTime(x.escalatedToHeadOfficeAt))]
      : []),
  ].join(' · ');
  const escalatedAt = typeof x.escalatedAt === 'string' ? x.escalatedAt : null;
  // The order already has a refund: say so. Otherwise a whole-order refund needs a paid order
  // (the API's rule) and its amount.
  const refunded = order !== null && order.refund !== null;
  const mayRefund =
    staff.permissions.includes('refunds.approve') &&
    typeof x.orderId === 'string' &&
    order !== null &&
    order.totalKobo !== null &&
    REFUNDABLE.includes(order.status ?? '');

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-col gap-[6px]">
        <Breadcrumbs
          label={k.crumbs}
          items={[{ label: k.back, href: '/support' }, { label: x.ticketNumber }]}
          renderLink={({ href, children, ...rest }) => (
            <Link to={href} {...rest}>
              {children}
            </Link>
          )}
        />
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="t-d-h1 m-0">
            {x.subject === undefined || x.subject === '' ? categoryLabel(x.category) : x.subject}
          </h1>
          <StatusChip status={TICKET_CHIP[x.status]} label={t.status[x.status]} />
          {late && <StatusChip status="past-target" label={t.pastTarget} />}
        </div>
        <span className="t-d-body text-secondary">{sub}</span>
      </div>
      {done !== null && <Feedback kind="toast" tone="success" title={done} />}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section
          aria-label={k.thread}
          className="flex min-h-[420px] flex-col overflow-hidden rounded-lg border border-subtle bg-surface"
        >
          <div className="flex-1">
            {messages.data !== undefined && <Thread messages={messages.data} now={now} />}
          </div>
          <Composer ticket={x} />
        </section>

        <aside className="flex flex-col gap-4">
          <Attached context={context} />
          <section
            aria-labelledby="actions-title"
            className="flex flex-col gap-2 rounded-lg border border-subtle bg-surface px-5 py-[18px]"
          >
            <h2 id="actions-title" className="t-d-h3 m-0 mb-1">
              {k.actions}
            </h2>
            {refunded ? (
              <span className="t-d-caption text-secondary">{k.refundOpen}</span>
            ) : (
              mayRefund && (
                <Button
                  variant="secondary"
                  icon="refund"
                  full
                  label={k.refund}
                  onClick={() => {
                    setDialog('refund');
                  }}
                />
              )
            )}
            {escalatedAt === null ? (
              <Button
                variant="secondary"
                icon="alert"
                full
                className="max-md:px-3 max-md:[&>span]:whitespace-normal"
                label={k.escalate}
                onClick={() => {
                  setDialog('escalate');
                }}
              />
            ) : (
              <span className="t-d-caption text-secondary">
                {k.escalatedAt(watTime(escalatedAt))}
              </span>
            )}
            {x.status === 'resolved' ? (
              <Button
                variant="secondary"
                full
                label={k.reopen}
                loading={status.isPending}
                onClick={() => {
                  status.mutate('in_progress', {
                    onSuccess: () => {
                      setDone(k.done.reopened);
                    },
                  });
                }}
              />
            ) : (
              <Button
                variant="success"
                icon="check"
                full
                label={k.resolve}
                loading={status.isPending}
                onClick={() => {
                  status.mutate('resolved', {
                    onSuccess: () => {
                      setDone(k.done.resolved);
                    },
                  });
                }}
              />
            )}
            <span className="t-d-caption text-muted">{k.actionsNote}</span>
          </section>
        </aside>
      </div>

      {dialog === 'escalate' && (
        <EscalateDialog
          ticketNumber={x.ticketNumber}
          pending={escalate.isPending}
          error={escalate.error}
          onClose={() => {
            escalate.reset();
            setDialog(null);
          }}
          onConfirm={(input) => {
            escalate.mutate(input, {
              onSuccess: () => {
                setDialog(null);
                setDone(k.done.escalated);
              },
            });
          }}
        />
      )}
      {dialog === 'refund' && order !== null && x.orderId !== null && x.orderId !== undefined && (
        <RefundDialog
          orderId={x.orderId}
          receipt={order.receiptNumber ?? order.orderNumber ?? ''}
          amountKobo={order.totalKobo ?? 0}
          initialReason={REASON_FOR[x.category] ?? 'other'}
          onClose={() => {
            setDialog(null);
          }}
          onDone={(refund) => {
            setDialog(null);
            const receipt = order.receiptNumber ?? order.orderNumber ?? '';
            setDone(
              refund.status === 'awaiting_head_office'
                ? k.done.refundHeadOffice(receipt)
                : k.done.refundApproved(receipt),
            );
          }}
        />
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/support/$ticketId')({
  component: TicketPage,
});
