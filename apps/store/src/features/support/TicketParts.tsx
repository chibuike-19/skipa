// A ticket's parts (SD-Support ticket): the conversation (the shopper and Skipa's assistant on the
// left, the store on the right, internal notes across in their own colour), the composer (reply
// or internal note), the details attached automatically (HP-08) and the dialogs for escalating
// and refunding the order in full.
import { Button, ConfirmDialog, Feedback, SelectField, TextArea } from '@skipa/ui';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { naira, watTime, watWhen } from '../../lib/format.ts';
import {
  type RefundReason,
  type TicketContext,
  type TicketMessage,
  useStoreRefund,
} from './support.ts';

const k = en.support.ticket;
const REFUND_STATUS: Record<string, string> = en.refunds.status;

function author(m: TicketMessage): string {
  if (m.authorType === 'store') return m.authorName ?? k.authors.store;
  if (m.authorType === 'shopper') return k.authors.shopper;
  return m.authorName ?? k.authors[m.authorType];
}

export function Thread({ messages, now }: { messages: TicketMessage[]; now: Date }) {
  return (
    <ol
      aria-label={k.thread}
      className="m-0 flex list-none flex-col gap-[14px] overflow-y-auto p-0 px-5 py-[18px]"
    >
      {messages.map((m) => {
        const note = m.internalNote === true;
        const store = m.authorType === 'store' && !note;
        return (
          <li
            key={m.id}
            className={
              note
                ? 'flex flex-col gap-1 self-stretch'
                : store
                  ? 'flex flex-col items-end gap-1'
                  : 'flex flex-col items-start gap-1'
            }
          >
            <span className="t-d-caption text-muted">
              {note ? k.note(author(m)) : author(m)} · {watWhen(m.createdAt, now)}
            </span>
            <p
              className={
                note
                  ? 't-d-body m-0 rounded-[14px] border border-status-warning bg-status-warning-bg px-[14px] py-[10px] whitespace-pre-line'
                  : store
                    ? 't-d-body m-0 max-w-[520px] rounded-[14px] bg-inverse px-[14px] py-[10px] whitespace-pre-line text-inverse'
                    : m.authorType === 'bot'
                      ? 't-d-body m-0 max-w-[520px] rounded-[14px] border border-dashed border-default bg-surface px-[14px] py-[10px] whitespace-pre-line'
                      : 't-d-body m-0 max-w-[520px] rounded-[14px] bg-sunken px-[14px] py-[10px] whitespace-pre-line'
              }
            >
              {m.body}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

export function Attached({ context }: { context: TicketContext }) {
  const f = k.fields;
  const o = context.order;
  const rows: [string, string][] = [];
  if (o !== null) {
    if (o.receiptNumber !== null) rows.push([f.receipt, o.receiptNumber]);
    else if (o.orderNumber !== null) rows.push([f.order, o.orderNumber]);
    if (o.status !== null) {
      const state = k.orderStates[o.status] ?? o.status;
      rows.push([f.orderState, o.paidAt === null ? state : k.paidAt(state, watTime(o.paidAt))]);
    }
    if (o.totalKobo !== null)
      rows.push([
        f.amount,
        o.itemCount === null ? naira(o.totalKobo) : k.items(naira(o.totalKobo), o.itemCount),
      ]);
    if (o.payments !== null) rows.push([f.payments, k.payments(o.payments)]);
    if (o.refund !== null) rows.push([f.refund, REFUND_STATUS[o.refund.status] ?? o.refund.status]);
  }
  if (context.appVersion !== null) rows.push([f.app, context.appVersion]);
  if (context.chatMessages !== null && context.chatMessages > 0)
    rows.push([f.chat, k.chat(context.chatMessages)]);
  if (context.requestIds.length > 0) rows.push([f.requests, context.requestIds.join(', ')]);
  return (
    <section
      aria-labelledby="attached-title"
      className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-[18px]"
    >
      <h2 id="attached-title" className="t-d-h3 m-0">
        {k.attached}
      </h2>
      {o === null && <p className="t-d-body m-0 text-secondary">{k.noOrder}</p>}
      {rows.length > 0 && (
        <dl className="t-d-body m-0 grid grid-cols-[116px_minmax(0,1fr)] gap-x-3 gap-y-2">
          {rows.map(([key, value]) => (
            <div key={key} className="contents">
              <dt className="text-muted">{key}</dt>
              <dd className="m-0 font-medium break-words">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <span className="t-d-caption text-muted">{k.attachedNote}</span>
    </section>
  );
}

export function EscalateDialog({
  ticketNumber,
  pending,
  error,
  onConfirm,
  onClose,
}: {
  ticketNumber: string;
  pending: boolean;
  error: unknown;
  onConfirm: (input: { reason: string; note: string }) => void;
  onClose: () => void;
}) {
  const d = en.support.escalateDialog;
  const [reason, setReason] = useState<string>(d.reasons[0]);
  const [note, setNote] = useState('');
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      glyph="alert"
      title={d.title(ticketNumber)}
      description={d.body}
      actions={
        <>
          <Button variant="tertiary" label={d.cancel} onClick={onClose} />
          <Button
            label={d.confirm}
            loading={pending}
            onClick={() => {
              onConfirm({ reason, note: note.trim() });
            }}
          />
        </>
      }
    >
      <SelectField
        label={d.reason}
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
        }}
      >
        {d.reasons.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </SelectField>
      <TextArea
        label={d.note}
        optional
        optionalLabel={d.noteOptional}
        hint={d.noteHint}
        rows={3}
        maxLength={1000}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      {error !== null && <Feedback kind="alert" tone="error" title={describeError(error).body} />}
    </ConfirmDialog>
  );
}

const REASONS: RefundReason[] = [
  'charged_twice',
  'wrong_price',
  'item_missing',
  'changed_mind',
  'did_not_leave',
  'other',
];

export function RefundDialog({
  orderId,
  receipt,
  amountKobo,
  initialReason,
  onClose,
  onDone,
}: {
  orderId: string;
  receipt: string;
  amountKobo: number;
  initialReason: RefundReason;
  onClose: () => void;
  onDone: (refund: { status: string }) => void;
}) {
  const d = en.support.refundDialog;
  const [reason, setReason] = useState<RefundReason>(initialReason);
  const [note, setNote] = useState('');
  const refund = useStoreRefund();
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      glyph="refund"
      title={d.title(naira(amountKobo))}
      description={d.body(receipt)}
      actions={
        <>
          <Button variant="tertiary" label={d.cancel} onClick={onClose} />
          <Button
            label={d.confirm}
            loading={refund.isPending}
            onClick={() => {
              refund.mutate(
                { orderId, reason, note: note.trim() },
                {
                  onSuccess: (created) => {
                    onDone(created);
                  },
                },
              );
            }}
          />
        </>
      }
    >
      <SelectField
        label={d.reason}
        value={reason}
        onChange={(e) => {
          setReason(e.target.value as RefundReason);
        }}
      >
        {REASONS.map((r) => (
          <option key={r} value={r}>
            {en.refunds.reasons[r]}
          </option>
        ))}
      </SelectField>
      <TextArea
        label={d.note}
        optional
        optionalLabel={d.noteOptional}
        rows={2}
        maxLength={500}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      {refund.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(refund.error).body} />
      )}
    </ConfirmDialog>
  );
}
