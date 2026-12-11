// One exit check in a side panel (EX-06, SD-05): opened from a mismatch's "Review" in the log, or
// from its alert under Needs action. Shows what the exit phone recorded, then what a manager did
// about it, or a note field to mark the mismatch resolved (once; the API closes the alert).
// Not on the canvas: built from SidePanel, TextArea and Button.
import { ApiError } from '@skipa/api-client';
import { Button, cx, Feedback, SidePanel, SkeletonTable, State, TextArea } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { watWhen } from '../../lib/format.ts';
import { findMismatchQuery, useResolveMismatch, weighed, type ExitCheck } from './exitLog.ts';
import { DOT, resultOf, whyFlagged } from './ExitLogTable.tsx';

const x = en.exitLog;
const r = x.resolve;
/** The contract's limits (ExitMismatchResolve.note). */
const NOTE_MIN = 3;
const NOTE_MAX = 500;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-3 border-b border-subtle py-[10px] last:border-b-0">
      <dt className="t-d-label text-secondary">{label}</dt>
      <dd className="t-d-body m-0 break-words">{children}</dd>
    </div>
  );
}

function ResolveForm({
  check,
  who,
  onCancel,
  onDone,
}: {
  check: ExitCheck;
  who: string;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const resolve = useResolveMismatch(check.id);
  const text = note.trim();
  const short = text.length < NOTE_MIN;
  // Someone else got there first: the log is being refetched and will show what they did.
  const already = resolve.error instanceof ApiError && resolve.error.code === 'SYS-409';
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (short || resolve.isPending) return;
        resolve.mutate(text, { onSuccess: onDone });
      }}
    >
      <TextArea
        label={r.note}
        hint={r.noteHint}
        required
        rows={3}
        maxLength={NOTE_MAX}
        value={note}
        {...(tried && short ? { error: r.noteShort } : {})}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      {resolve.error !== null && (
        <Feedback
          kind="alert"
          tone="error"
          title={already ? r.already : describeError(resolve.error).body}
        />
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="tertiary" label={r.cancel} onClick={onCancel} />
        <Button type="submit" label={r.submit} loading={resolve.isPending} />
      </div>
      <span className="t-d-caption text-right text-muted">{r.logged(who)}</span>
    </form>
  );
}

function Details({
  check,
  now,
  branch,
  who,
  mayResolve,
  onClose,
  onDone,
}: {
  check: ExitCheck;
  now: Date;
  branch: string | null;
  who: string;
  mayResolve: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const w = weighed(check);
  const result = resultOf(check);
  return (
    <>
      <dl className="m-0 flex flex-col">
        <Fact label={x.columns.result}>
          <span className="inline-flex items-center gap-[6px] font-semibold">
            <span aria-hidden className={cx('size-[10px] rounded-full', DOT[result])} />
            {x.results[result]}
          </span>
        </Fact>
        <Fact label={x.columns.time}>{watWhen(check.startedAt, now)}</Fact>
        {branch !== null && <Fact label={x.columns.branch}>{branch}</Fact>}
        <Fact label={x.columns.checker}>{check.checkerName}</Fact>
        <Fact label={x.columns.why}>{whyFlagged(check)}</Fact>
        {w !== null && <Fact label={x.columns.weight}>{x.weight(w.kg, w.diff)}</Fact>}
        <Fact label={x.columns.notes}>
          {check.notes === null || check.notes === undefined || check.notes === ''
            ? x.none
            : check.notes}
        </Fact>
      </dl>
      {typeof check.mismatchResolvedAt === 'string' ? (
        <section
          aria-labelledby="mismatch-resolved-title"
          className="flex flex-col gap-1 rounded-md bg-status-success-bg px-4 py-3"
        >
          <h3 id="mismatch-resolved-title" className="t-d-label m-0 text-status-success-text">
            {r.resolvedBy(
              check.mismatchResolvedByName ?? null,
              watWhen(check.mismatchResolvedAt, now),
            )}
          </h3>
          <p className="t-d-body m-0 break-words">{check.mismatchResolution ?? x.none}</p>
        </section>
      ) : check.result !== 'mismatch' ? null : mayResolve ? (
        <ResolveForm check={check} who={who} onCancel={onClose} onDone={onDone} />
      ) : (
        <p className="t-d-caption m-0 text-muted">{r.noPermission}</p>
      )}
    </>
  );
}

export function MismatchPanel({
  checkId,
  loaded,
  now,
  branchName,
  who,
  mayResolve,
  onClose,
  onDone,
}: {
  checkId: string;
  /** The check from the log on screen; undefined when it isn't in it (an older alert). */
  loaded: ExitCheck | undefined;
  now: Date;
  branchName: ((branchId: string) => string) | null;
  who: string;
  mayResolve: boolean;
  onClose: () => void;
  onDone: (receipt: string | null) => void;
}) {
  const found = useQuery({ ...findMismatchQuery(checkId), enabled: loaded === undefined });
  const check = loaded ?? found.data ?? undefined;
  return (
    <SidePanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      {...(typeof check?.receiptNumber === 'string' ? { eyebrow: check.receiptNumber } : {})}
      title={r.title}
      closeLabel={r.close}
    >
      {check !== undefined ? (
        <Details
          check={check}
          now={now}
          branch={branchName === null ? null : branchName(check.branchId)}
          who={who}
          mayResolve={mayResolve}
          onClose={onClose}
          onDone={() => {
            onDone(check.receiptNumber ?? null);
          }}
        />
      ) : found.isError ? (
        <ErrorScreen error={found.error} onRetry={() => void found.refetch()} onHome={onClose} />
      ) : found.isPending ? (
        <SkeletonTable label={r.loading} rows={4} />
      ) : (
        <State art="inbox" title={r.notFound.title} body={r.notFound.body} />
      )}
    </SidePanel>
  );
}
