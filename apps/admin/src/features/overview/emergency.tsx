// Emergency switch-off (SA-05, SA-Overview "emergency"): Skipa off for every store at once, with a
// reason from the list (logged in the audit log) and "SWITCH OFF SKIPA" typed out in full, as the
// API requires (the canvas's "SWITCH OFF" predates the contract). Switching back on takes a reason
// too. Each request carries an Idempotency-Key made when its dialog opens, so a retry can't act
// twice.
//
// The contract has no read of the platform switch (progress log, gap 76), so the page knows Skipa
// is off only when it was switched off in this tab. It offers "Emergency switch-off" otherwise;
// if Skipa is already off the API answers SYS-409 and the page shows the "off" banner.
//
// The canvas also offers "One branch": the admin API has no list of a store's branches to choose
// from (gap 77), so the dialog switches off the whole platform and says where one branch will be.
import { ApiError, idempotencyHeader, unwrap } from '@skipa/api-client';
import { Button, ConfirmDialog, Feedback, SelectField, TextField } from '@skipa/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, useSyncExternalStore } from 'react';

import { api } from '../../api.ts';
import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';

/** The API's minimum is 10 characters (contract PlatformSwitch.reason). */
export const REASON_MIN = 10;

interface Known {
  on: boolean;
  /** Set when this tab switched it off (or learned it was off). */
  at?: string;
  reason?: string;
}

let known: Known | undefined;
const listeners = new Set<() => void>();
const set = (k: Known | undefined) => {
  known = k;
  for (const l of listeners) l();
};

export const platformState = {
  get: () => known,
  /** Tests and sign-out. */
  clear: () => {
    set(undefined);
  },
};

export function usePlatformState(): Known | undefined {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => known,
    () => known,
  );
}

function useSwitch(enabled: boolean) {
  const queryClient = useQueryClient();
  const key = useRef(crypto.randomUUID());
  const mutation = useMutation({
    mutationFn: ({ reason, confirmation }: { reason: string; confirmation: string }) =>
      unwrap(
        api.POST('/v1/admin/platform/switch', {
          params: { header: idempotencyHeader(key.current) },
          body: { enabled, reason, confirmation },
        }),
      ),
    onSuccess: (_data, { reason }) => {
      set(enabled ? { on: true } : { on: false, at: new Date().toISOString(), reason });
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (error, { reason }) => {
      // Already in that state (SYS-409): show it as it is.
      if (error instanceof ApiError && error.code === 'SYS-409')
        set(enabled ? { on: true } : { on: false, reason });
    },
  });
  return {
    mutation,
    reset: () => {
      key.current = crypto.randomUUID();
      mutation.reset();
    },
  };
}

function useReason(reasons: readonly string[], initial = '') {
  const [reason, setReason] = useState(initial);
  const [other, setOther] = useState('');
  const text = reason === en.emergency.other ? other.trim() : reason;
  const fields = (
    <>
      <SelectField
        label={en.emergency.reasonLabel}
        required
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
        }}
      >
        <option value="" disabled>
          {en.emergency.reasonPlaceholder}
        </option>
        {reasons.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </SelectField>
      {reason === en.emergency.other && (
        <TextField
          label={en.emergency.otherLabel}
          required
          maxLength={500}
          value={other}
          onChange={(e) => {
            setOther(e.target.value);
          }}
        />
      )}
    </>
  );
  return {
    text,
    valid: text.length >= REASON_MIN,
    fields,
    clear: () => {
      setReason(initial);
      setOther('');
    },
  };
}

export function SwitchOffDialog({
  open,
  onOpenChange,
  liveStores,
  inStore,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  liveStores: number;
  inStore: number;
  onDone: () => void;
}) {
  const e = en.emergency;
  const reason = useReason(e.offReasons);
  const [typed, setTyped] = useState('');
  const { mutation, reset } = useSwitch(false);
  const confirmed = typed.trim() === e.confirmation;
  const close = (next: boolean) => {
    if (!next) {
      reason.clear();
      setTyped('');
      reset();
    }
    onOpenChange(next);
  };
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={close}
      alert
      glyph="power"
      tone="error"
      title={e.offTitle}
      description={e.offBody}
      actions={
        <>
          <Button
            variant="tertiary"
            label={en.common.cancel}
            onClick={() => {
              close(false);
            }}
          />
          <Button
            variant="destructive"
            icon="power"
            label={e.confirm}
            disabled={!reason.valid || !confirmed}
            loading={mutation.isPending}
            onClick={() => {
              mutation.mutate(
                { reason: reason.text, confirmation: typed.trim() },
                {
                  onSuccess: () => {
                    close(false);
                    onDone();
                  },
                },
              );
            }}
          />
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <span className="t-d-label">{e.whatLabel}</span>
        <p className="t-d-body m-0 rounded-md bg-sunken px-4 py-3">{e.what(liveStores, inStore)}</p>
        <span className="t-d-caption text-muted">{e.oneBranchNote}</span>
      </div>
      {reason.fields}
      <TextField
        label={e.confirmLabel}
        required
        autoComplete="off"
        spellCheck={false}
        value={typed}
        onChange={(ev) => {
          setTyped(ev.target.value);
        }}
      />
      {mutation.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(mutation.error).body} />
      )}
    </ConfirmDialog>
  );
}

export function SwitchOnDialog({
  open,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const e = en.emergency;
  const reason = useReason(e.onReasons, e.onReasons[0]);
  const { mutation, reset } = useSwitch(true);
  const close = (next: boolean) => {
    if (!next) {
      reason.clear();
      reset();
    }
    onOpenChange(next);
  };
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={close}
      glyph="power"
      tone="neutral"
      title={e.onTitle}
      description={e.onBody}
      actions={
        <>
          <Button
            variant="tertiary"
            label={en.common.cancel}
            onClick={() => {
              close(false);
            }}
          />
          <Button
            icon="power"
            label={e.onConfirm}
            disabled={!reason.valid}
            loading={mutation.isPending}
            onClick={() => {
              mutation.mutate(
                { reason: reason.text, confirmation: '' },
                {
                  onSuccess: () => {
                    close(false);
                    onDone();
                  },
                },
              );
            }}
          />
        </>
      }
    >
      {reason.fields}
      {mutation.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(mutation.error).body} />
      )}
    </ConfirmDialog>
  );
}
