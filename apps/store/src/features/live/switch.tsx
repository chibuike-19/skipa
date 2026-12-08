// Switch Skipa off or on at a branch (SD-03, canvas Overlay "switch-off"): a reason from the list
// (logged with the person and time), and for switching off a 1.5 s press and hold. The request
// carries an Idempotency-Key made when the dialog opens, so a retry can't act twice; the API also
// ignores a switch to the state a branch is already in.
//
// Live view reads each branch's state from the snapshot. A switch made in this tab counts until
// the next snapshot agrees with it, so the page never shows the old state after a switch.
import { idempotencyHeader, unwrap, type Schema } from '@skipa/api-client';
import { Button, ConfirmDialog, Feedback, HoldButton, SelectField, TextField } from '@skipa/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, useSyncExternalStore } from 'react';

import { api } from '../../api.ts';
import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { watTime } from '../../lib/format.ts';

export interface KnownStatus {
  skipaStatus: Schema<'BranchPublic'>['skipaStatus'];
  /** Set when this tab switched it off. */
  off?: { at: string; by: string; reason: string };
}

const known = new Map<string, KnownStatus>();
const listeners = new Set<() => void>();
let version = 0;

export const branchStatus = {
  get: (branchId: string): KnownStatus | undefined => known.get(branchId),
  set(branchId: string, status: KnownStatus): void {
    known.set(branchId, status);
    version += 1;
    for (const l of listeners) l();
  },
  /** The snapshot has caught up with this tab's switch: it speaks for the branch again. */
  forget(branchId: string): void {
    if (!known.delete(branchId)) return;
    version += 1;
    for (const l of listeners) l();
  },
  /** Tests and sign-out. */
  clear(): void {
    known.clear();
    version += 1;
    for (const l of listeners) l();
  },
};

export function useKnownStatus(branchId: string | null): KnownStatus | undefined {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => version,
  );
  return branchId === null ? undefined : known.get(branchId);
}

function useSwitch(branchId: string, on: boolean, who: string) {
  const queryClient = useQueryClient();
  const key = useRef(crypto.randomUUID());
  const mutation = useMutation({
    mutationFn: (reason: string) =>
      unwrap(
        api.POST(
          on
            ? '/v1/store/branches/{branchId}/switch-on'
            : '/v1/store/branches/{branchId}/switch-off',
          {
            params: { path: { branchId }, header: idempotencyHeader(key.current) },
            body: { reason },
          },
        ),
      ),
    onSuccess: (branch, reason) => {
      branchStatus.set(branchId, {
        skipaStatus: branch.skipaStatus,
        ...(branch.skipaStatus === 'off'
          ? { off: { at: new Date().toISOString(), by: who, reason } }
          : {}),
      });
      void queryClient.invalidateQueries({ queryKey: ['store', 'live'] });
    },
  });
  return {
    mutation,
    /** A new decision: the next request gets a new key. */
    reset: () => {
      key.current = crypto.randomUUID();
      mutation.reset();
    },
  };
}

function ReasonFields({
  reasons,
  reason,
  other,
  onReason,
  onOther,
}: {
  reasons: readonly string[];
  reason: string;
  other: string;
  onReason: (r: string) => void;
  onOther: (t: string) => void;
}) {
  const s = en.switching;
  return (
    <>
      <SelectField
        label={s.reasonLabel}
        required
        value={reason}
        onChange={(e) => {
          onReason(e.target.value);
        }}
      >
        <option value="" disabled>
          {s.reasonPlaceholder}
        </option>
        {reasons.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </SelectField>
      {reason === s.other && (
        <TextField
          label={s.otherLabel}
          required
          maxLength={200}
          value={other}
          onChange={(e) => {
            onOther(e.target.value);
          }}
        />
      )}
    </>
  );
}

const chosen = (reason: string, other: string): string =>
  reason === en.switching.other ? other.trim() : reason;

export function SwitchOffDialog({
  open,
  onOpenChange,
  branchId,
  branchName,
  who,
  inStore,
  confirming,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId: string;
  branchName: string;
  who: string;
  inStore: number;
  confirming: number;
  onDone: () => void;
}) {
  const s = en.switching;
  const [reason, setReason] = useState('');
  const [other, setOther] = useState('');
  const { mutation, reset } = useSwitch(branchId, false, who);
  const text = chosen(reason, other);
  const close = (next: boolean) => {
    if (!next) {
      setReason('');
      setOther('');
      reset();
    }
    onOpenChange(next);
  };
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={close}
      glyph="power"
      tone="error"
      title={s.offTitle(branchName)}
      description={s.offBody}
      actions={
        <>
          <Button
            variant="tertiary"
            label={s.keepOn}
            onClick={() => {
              close(false);
            }}
          />
          <HoldButton
            label={s.hold}
            holdingLabel={s.holding}
            glyph="power"
            disabled={text === '' || mutation.isPending}
            onConfirm={() => {
              mutation.mutate(text, {
                onSuccess: () => {
                  close(false);
                  onDone();
                },
              });
            }}
          />
        </>
      }
    >
      <ul className="t-d-body m-0 flex flex-col gap-[6px] rounded-md bg-sunken py-[14px] pr-4 pl-[34px]">
        {s.offPoints(inStore, confirming).map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <ReasonFields
        reasons={s.offReasons}
        reason={reason}
        other={other}
        onReason={setReason}
        onOther={setOther}
      />
      {mutation.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(mutation.error).body} />
      )}
      <span className="t-d-caption text-right text-muted">
        {s.holdNote(who, watTime(new Date()))}
      </span>
    </ConfirmDialog>
  );
}

export function SwitchOnDialog({
  open,
  onOpenChange,
  branchId,
  branchName,
  who,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId: string;
  branchName: string;
  who: string;
  onDone: () => void;
}) {
  const s = en.switching;
  const [reason, setReason] = useState<string>(s.onReasons[0]);
  const [other, setOther] = useState('');
  const { mutation, reset } = useSwitch(branchId, true, who);
  const text = chosen(reason, other);
  const close = (next: boolean) => {
    if (!next) {
      setOther('');
      reset();
    }
    onOpenChange(next);
  };
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={close}
      glyph="power"
      title={s.onTitle(branchName)}
      description={s.onBody}
      actions={
        <>
          <Button
            variant="tertiary"
            label={s.cancel}
            onClick={() => {
              close(false);
            }}
          />
          <Button
            label={s.confirmOn}
            icon="power"
            disabled={text === ''}
            loading={mutation.isPending}
            onClick={() => {
              mutation.mutate(text, {
                onSuccess: () => {
                  close(false);
                  onDone();
                },
              });
            }}
          />
        </>
      }
    >
      <ReasonFields
        reasons={s.onReasons}
        reason={reason}
        other={other}
        onReason={setReason}
        onOther={setOther}
      />
      {mutation.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(mutation.error).body} />
      )}
    </ConfirmDialog>
  );
}
