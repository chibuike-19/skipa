// One store's onboarding checklist (SA-Onboarding): each step, who does it, and its state. The
// first step not done is highlighted ("now"). Super admins mark a step done or not needed, with a
// note, and approve go-live once every other step is done (the API refuses it earlier: 409). Each
// step shows the API's line of detail ("3,920 products · 41 departments mapped"), and the approval
// dialog shows the staging test (gap 79).
import { ApiError } from '@skipa/api-client';
import {
  Button,
  ConfirmDialog,
  cx,
  Feedback,
  Icon,
  ProgressBar,
  RadioGroup,
  TextArea,
} from '@skipa/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { watDate, watDayTime } from '../../lib/format.ts';
import {
  progress,
  readyToGoLive,
  useUpdateStep,
  type Checklist as ChecklistData,
  type Organisation,
  type Step,
} from './stores.ts';

const o = en.onboarding;

/** Who does each step (SA-Onboarding). */
const WHO: Record<Step['key'], keyof typeof o.who> = {
  agreement_signed: 'both',
  paystack_subaccount: 'skipa',
  pos_connected: 'skipa',
  catalogue_imported: 'skipa',
  weights_complete: 'both',
  baselines_collected: 'store',
  staff_invited: 'both',
  qr_printed: 'store',
  go_live_approved: 'skipa',
};

function StepDialog({
  step,
  organisationId,
  onClose,
  onDone,
}: {
  step: Step;
  organisationId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [status, setStatus] = useState<'done' | 'not_applicable'>('done');
  const [note, setNote] = useState('');
  const update = useUpdateStep(organisationId);
  return (
    <ConfirmDialog
      open
      alert={false}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={o.step.title(step.label)}
      actions={
        <>
          <Button variant="tertiary" label={en.common.cancel} onClick={onClose} />
          <Button
            label={o.step.submit}
            loading={update.isPending}
            onClick={() => {
              update.mutate(
                {
                  stepKey: step.key,
                  status,
                  ...(note.trim() === '' ? {} : { note: note.trim() }),
                },
                { onSuccess: onDone },
              );
            }}
          />
        </>
      }
    >
      <RadioGroup
        label={o.step.choice}
        value={status}
        onValueChange={(v) => {
          setStatus(v === 'not_applicable' ? 'not_applicable' : 'done');
        }}
        options={[
          { value: 'done', label: o.step.choices.done },
          { value: 'not_applicable', label: o.step.choices.not_applicable },
        ]}
      />
      <TextArea
        label={o.step.note}
        maxLength={500}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      {update.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(update.error).body} />
      )}
    </ConfirmDialog>
  );
}

/** The staging test as an alert: green when passed, else what is missing (it doesn't block). */
function StagingTest({ test }: { test: NonNullable<ChecklistData['stagingTest']> }) {
  const s = o.staging;
  const products =
    test.productsSeen === null ? null : s.products(test.productsSeen.toLocaleString('en-NG'));
  switch (test.status) {
    case 'passed':
      return (
        <Feedback
          kind="alert"
          tone="success"
          title={
            test.firstSalePostedAt === null && test.lastSyncAt === null
              ? s.passed
              : s.passedAt(watDayTime(test.firstSalePostedAt ?? test.lastSyncAt ?? ''))
          }
          body={[
            products,
            test.firstSalePostedAt === null
              ? s.fileMode
              : s.firstSale(watDayTime(test.firstSalePostedAt)),
          ]
            .filter((x) => x !== null)
            .join(' · ')}
        />
      );
    case 'catalogue_only':
      return (
        <Feedback
          kind="alert"
          tone="warning"
          title={s.catalogueOnly}
          body={products ?? undefined}
        />
      );
    case 'failed':
      return (
        <Feedback
          kind="alert"
          tone="error"
          title={test.errorCode === null ? s.failed : s.failedWith(test.errorCode)}
          body={test.lastSyncAt === null ? undefined : s.lastSync(watDayTime(test.lastSyncAt))}
        />
      );
    case 'running':
      return <Feedback kind="alert" tone="info" title={s.running} />;
    case 'not_run':
      return <Feedback kind="alert" tone="warning" title={s.notRun} />;
  }
}

function ApproveDialog({
  store,
  stagingTest,
  onClose,
  onDone,
}: {
  store: Organisation;
  stagingTest: ChecklistData['stagingTest'];
  onClose: () => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState('');
  const update = useUpdateStep(store.id);
  const d = o.approveDialog;
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      glyph="check"
      tone="neutral"
      title={d.title(store.name)}
      description={d.body}
      actions={
        <>
          <Button variant="tertiary" label={en.common.cancel} onClick={onClose} />
          <Button
            icon="check"
            label={d.confirm}
            loading={update.isPending}
            onClick={() => {
              update.mutate(
                {
                  stepKey: 'go_live_approved',
                  status: 'done',
                  ...(note.trim() === '' ? {} : { note: note.trim() }),
                },
                { onSuccess: onDone },
              );
            }}
          />
        </>
      }
    >
      {stagingTest !== undefined && <StagingTest test={stagingTest} />}
      <TextArea
        label={d.note}
        maxLength={500}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      {update.error !== null && (
        <Feedback
          kind="alert"
          tone="error"
          title={
            update.error instanceof ApiError && update.error.code === 'SYS-409'
              ? o.approveWaiting
              : describeError(update.error).body
          }
        />
      )}
    </ConfirmDialog>
  );
}

function caption(step: Step): string {
  const detail = step.detail ?? null;
  const note = step.note ?? null;
  if (step.status === 'not_applicable') return note ?? o.notNeeded;
  const when =
    step.status === 'done'
      ? step.completedAt
        ? o.doneOn(watDate(step.completedAt))
        : o.done
      : null;
  return [when, detail, note].filter((x) => x !== null && x !== '').join(' · ');
}

export function Checklist({
  store,
  checklist,
  canEdit,
  onSaved,
  onApproved,
}: {
  store: Organisation;
  checklist: ChecklistData;
  canEdit: boolean;
  onSaved: () => void;
  onApproved: () => void;
}) {
  const [open, setOpen] = useState<Step | 'approve' | null>(null);
  const { done, total } = progress(checklist.steps);
  const ready = readyToGoLive(checklist.steps);
  const approved = checklist.steps.some((s) => s.key === 'go_live_approved' && s.status === 'done');
  const label = `${store.name} · ${o.progress(done, total)}`;
  return (
    <section
      aria-label={store.name}
      className="flex flex-col overflow-hidden rounded-lg border border-subtle bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-[14px]">
        <span className="flex min-w-0 flex-col">
          <h2 className="t-d-h3 m-0">{store.name}</h2>
          <span className="t-d-caption text-muted">
            {o.headerSub(en.stores.plan[store.plan], o.progress(done, total))}
            {' · '}
            <Link
              to="/stores/$organisationId"
              params={{ organisationId: store.id }}
              className="text-link underline-offset-3"
            >
              {o.openStore}
            </Link>
          </span>
        </span>
        <ProgressBar
          className="w-[220px]"
          value={total === 0 ? 0 : (done / total) * 100}
          label={<span className="sr-only">{label}</span>}
        />
      </div>
      <ol className="m-0 list-none p-0">
        {checklist.steps.map((step, i) => {
          const isDone = step.status === 'done' || step.status === 'not_applicable';
          const now = step.status === 'now';
          const goLive = step.key === 'go_live_approved';
          return (
            <li
              key={step.key}
              aria-current={now ? 'step' : undefined}
              className={cx(
                'grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-4 border-t border-subtle px-5 py-[13px] md:grid-cols-[36px_minmax(0,1fr)_150px_190px]',
                now && 'bg-status-warning-bg',
              )}
            >
              <span
                aria-hidden
                className={cx(
                  'flex size-[32px] items-center justify-center rounded-full border-2 text-[13px] font-bold',
                  isDone
                    ? 'border-status-success bg-status-success text-(--white)'
                    : now
                      ? 'border-status-warning bg-surface text-status-warning-text'
                      : 'border-default bg-surface text-muted',
                )}
              >
                {isDone ? <Icon glyph="check" size={18} /> : i + 1}
              </span>
              <span className="flex min-w-0 flex-col gap-[2px]">
                <b className="t-d-label">{step.label}</b>
                <span className="t-d-caption text-secondary">
                  <span className="sr-only">
                    {step.status === 'done'
                      ? `${o.done}. `
                      : step.status === 'not_applicable'
                        ? `${o.notNeeded}. `
                        : ''}
                  </span>
                  {caption(step)}
                </span>
              </span>
              <span className="t-d-caption hidden text-secondary md:block">
                {o.who[WHO[step.key]]}
              </span>
              <span className="flex justify-end">
                {!canEdit || isDone ? null : goLive ? (
                  <Button
                    size="sm"
                    label={o.approve}
                    disabled={!ready}
                    {...(ready ? {} : { 'aria-describedby': `wait-${store.id}` })}
                    onClick={() => {
                      setOpen('approve');
                    }}
                  />
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    label={o.markDone}
                    aria-label={`${o.markDone}: ${step.label}`}
                    onClick={() => {
                      setOpen(step);
                    }}
                  />
                )}
              </span>
              {goLive && !ready && !approved && (
                <span id={`wait-${store.id}`} className="sr-only">
                  {o.approveWaiting}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {open === 'approve' && (
        <ApproveDialog
          store={store}
          stagingTest={checklist.stagingTest}
          onClose={() => {
            setOpen(null);
          }}
          onDone={() => {
            setOpen(null);
            onApproved();
          }}
        />
      )}
      {open !== null && open !== 'approve' && (
        <StepDialog
          step={open}
          organisationId={store.id}
          onClose={() => {
            setOpen(null);
          }}
          onDone={() => {
            setOpen(null);
            onSaved();
          }}
        />
      )}
    </section>
  );
}
