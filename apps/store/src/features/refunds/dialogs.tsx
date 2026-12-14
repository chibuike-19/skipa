// Refund decisions and the payment record (SD-Refunds overlays, AD-07):
//   Approve  the canvas Overlay "refund": what was asked and why, who pays back and how; within
//            the manager's limit or head office's approval. An optional logged note.
//   Decline  a reason the shopper sees (the contract carries one text: RefundDecline.reason).
//   Record   the new "Record refund payment" panel: how the store paid (cash, bank transfer, card
//            reversal, other), when (WAT), a reference (required for bank transfers, PAY-023)
//            and a note. Checked here with the API's own rule (paymentRecordProblem).
// Each is mounted for one decision, so its Idempotency-Key lives as long as the dialog.
import { paymentRecordProblem, type RefundMethod } from '@skipa/domain/refunds';
import { ApiError } from '@skipa/api-client';
import {
  Button,
  ConfirmDialog,
  Feedback,
  RadioGroup,
  SidePanel,
  TextArea,
  TextField,
} from '@skipa/ui';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { fromWatInput, naira, watInputValue, watWhen } from '../../lib/format.ts';
import { reasonLabel, receiptOf } from './RefundTable.tsx';
import { useRefundAction, type Refund } from './refunds.ts';

const r = en.refunds;

interface DialogProps {
  refund: Refund;
  /** Who is deciding, for the "Logged as" line. */
  who: string;
  onClose: () => void;
  onDone: (refund: Refund) => void;
}

function ErrorAlert({ error }: { error: unknown }) {
  return <Feedback kind="alert" tone="error" title={describeError(error).body} />;
}

export function ApproveDialog({
  refund,
  who,
  now,
  onClose,
  onDone,
  onDeclineInstead,
}: DialogProps & { now: Date; onDeclineInstead: () => void }) {
  const a = r.approveDialog;
  const [note, setNote] = useState('');
  const { mutation } = useRefundAction(refund.id);
  const amount = naira(refund.amountKobo);
  const headOffice = refund.status === 'awaiting_head_office' || refund.needsHeadOffice === true;
  const words = refund.note ?? '';
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      glyph="refund"
      title={a.title(amount)}
      actions={
        <>
          <Button variant="secondary" label={a.declineInstead} onClick={onDeclineInstead} />
          <Button
            label={a.confirm(amount)}
            loading={mutation.isPending}
            onClick={() => {
              const text = note.trim();
              mutation.mutate(text === '' ? { kind: 'approve' } : { kind: 'approve', note: text }, {
                onSuccess: (updated) => {
                  onDone(updated);
                },
              });
            }}
          />
        </>
      }
    >
      <dl className="t-d-body m-0 grid grid-cols-[140px_minmax(0,1fr)] gap-x-4 gap-y-2 max-md:grid-cols-[96px_minmax(0,1fr)] max-md:gap-x-3">
        <dt className="text-muted">{a.receipt}</dt>
        <dd className="m-0 font-semibold">{receiptOf(refund)}</dd>
        <dt className="text-muted">{a.requested}</dt>
        <dd className="m-0">{watWhen(refund.createdAt, now)}</dd>
        <dt className="text-muted">{a.reasonGiven}</dt>
        <dd className="m-0">{reasonLabel(refund.reason)}</dd>
        {words !== '' && (
          <>
            <dt className="text-muted">{a.shopperWords}</dt>
            <dd className="m-0">{words}</dd>
          </>
        )}
        <dt className="text-muted">{a.payBack}</dt>
        <dd className="m-0">{a.payBackBody}</dd>
      </dl>
      <Feedback
        kind="alert"
        tone="info"
        title={headOffice ? a.headOffice : a.withinLimit}
        body={headOffice ? a.headOfficeBody : a.withinLimitBody}
      />
      <TextArea
        label={a.note}
        optional
        optionalLabel={a.noteOptional}
        hint={a.noteHint}
        rows={2}
        maxLength={500}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      {mutation.error !== null && <ErrorAlert error={mutation.error} />}
      <span className="t-d-caption text-right text-muted">{a.logged(who)}</span>
    </ConfirmDialog>
  );
}

export function DeclineDialog({ refund, who, onClose, onDone }: DialogProps) {
  const d = r.declineDialog;
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const { mutation } = useRefundAction(refund.id);
  const text = reason.trim();
  const short = text.length < 5;
  const asked =
    refund.note !== null && refund.note !== undefined && refund.note !== ''
      ? `${reasonLabel(refund.reason)} (“${refund.note}”)`
      : reasonLabel(refund.reason);
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      glyph="close"
      tone="error"
      title={d.title(receiptOf(refund))}
      description={d.body(naira(refund.amountKobo), asked)}
      actions={
        <>
          <Button variant="tertiary" label={d.cancel} onClick={onClose} />
          <Button
            variant="destructive"
            label={d.confirm}
            loading={mutation.isPending}
            onClick={() => {
              setTried(true);
              if (short) return;
              mutation.mutate(
                { kind: 'decline', reason: text },
                {
                  onSuccess: (updated) => {
                    onDone(updated);
                  },
                },
              );
            }}
          />
        </>
      }
    >
      <TextArea
        label={d.reason}
        hint={d.reasonHint}
        required
        rows={3}
        maxLength={500}
        value={reason}
        {...(tried && short ? { error: d.reasonShort } : {})}
        onChange={(e) => {
          setReason(e.target.value);
        }}
      />
      {mutation.error !== null && <ErrorAlert error={mutation.error} />}
      <span className="t-d-caption text-right text-muted">{d.logged(who)}</span>
    </ConfirmDialog>
  );
}

const METHODS: RefundMethod[] = ['cash', 'bank_transfer', 'card_reversal', 'other'];

type Problem = keyof typeof r.recordPanel.problems;

export function RecordPaymentPanel({ refund, who, onClose, onDone }: DialogProps) {
  const p = r.recordPanel;
  const [method, setMethod] = useState<RefundMethod>('cash');
  const [paidAt, setPaidAt] = useState(() => watInputValue(new Date()));
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const { mutation } = useRefundAction(refund.id);
  const transfer = method === 'bank_transfer';
  // The API's PAY-023 lands on the reference field; anything else shows above the button.
  const serverReference = mutation.error instanceof ApiError && mutation.error.code === 'PAY-023';
  const referenceError =
    problem === 'reference_required' || serverReference ? p.problems.reference_required : undefined;
  const dateError =
    problem === 'paid_in_future' || problem === 'paid_before_request' || problem === 'no_date'
      ? p.problems[problem]
      : undefined;

  const submit = () => {
    const when = fromWatInput(paidAt);
    const found: Problem | null =
      when === null
        ? 'no_date'
        : paymentRecordProblem(
            { method, paidAt: when, reference },
            { requestedAt: new Date(refund.createdAt), now: new Date() },
          );
    setProblem(found);
    if (found !== null || when === null) return;
    const ref = reference.trim();
    const text = note.trim();
    mutation.mutate(
      {
        kind: 'record',
        record: {
          method,
          paidAt: when.toISOString(),
          ...(ref === '' ? {} : { reference: ref }),
          ...(text === '' ? {} : { note: text }),
        },
      },
      {
        onSuccess: (updated) => {
          onDone(updated);
        },
      },
    );
  };

  return (
    <SidePanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      eyebrow={receiptOf(refund)}
      title={p.title}
      closeLabel={p.close}
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="t-d-body m-0 text-secondary">{p.intro(naira(refund.amountKobo))}</p>
        <RadioGroup
          label={p.method}
          options={METHODS.map((m) => ({ value: m, label: p.methods[m] }))}
          value={method}
          onValueChange={(v) => {
            setMethod(v as RefundMethod);
            setProblem(null);
          }}
        />
        <TextField
          kind="datetime"
          label={p.paidAt}
          required
          value={paidAt}
          max={watInputValue(new Date())}
          {...(dateError === undefined ? {} : { error: dateError })}
          onChange={(e) => {
            setPaidAt(e.target.value);
            setProblem(null);
          }}
        />
        <TextField
          label={transfer ? p.reference : p.referenceOther}
          hint={transfer ? p.referenceHint : undefined}
          required={transfer}
          optional={!transfer}
          optionalLabel={p.referenceOptional}
          maxLength={100}
          value={reference}
          {...(referenceError === undefined ? {} : { error: referenceError })}
          onChange={(e) => {
            setReference(e.target.value);
            setProblem(null);
          }}
        />
        <TextArea
          label={p.note}
          optional
          optionalLabel={p.noteOptional}
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
        {mutation.error !== null && !serverReference && <ErrorAlert error={mutation.error} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="tertiary" label={p.cancel} onClick={onClose} />
          <Button type="submit" label={p.submit} loading={mutation.isPending} />
        </div>
        <span className="t-d-caption text-right text-muted">{p.logged(who)}</span>
      </form>
    </SidePanel>
  );
}
