// Emergency switch-off (SA-05, SA-Overview "emergency"): Skipa off for every store at once, with a
// reason from the list (logged in the audit log) and "SWITCH OFF SKIPA" typed out in full, as the
// API requires (the canvas's "SWITCH OFF" predates the contract). Switching back on takes a reason
// too. Each request carries an Idempotency-Key made when its dialog opens, so a retry can't act
// twice.
//
// The overview says whether Skipa is on (`platform`, gap 76), and a switch by another super admin
// arrives as `platform.switched`. What this tab switched is kept too, so the banner shows at once.
//
// "One branch" (the canvas's other choice, gap 77) switches off a single branch of any store
// through POST /v1/admin/branches/{id}/switch, with the same reason and typed confirmation; it is
// switched back on from the store's page.
import { ApiError, idempotencyHeader, unwrap } from '@skipa/api-client';
import { Button, ConfirmDialog, Feedback, RadioGroup, SelectField, TextField } from '@skipa/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, useSyncExternalStore } from 'react';

import { api } from '../../api.ts';
import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { branchesQuery } from '../viewas/viewAs.ts';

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

/** One branch on or off (adminSwitchBranch), with a key made when its dialog opens. */
export function useBranchSwitch() {
  const queryClient = useQueryClient();
  const key = useRef(crypto.randomUUID());
  const mutation = useMutation({
    mutationFn: (input: {
      branchId: string;
      enabled: boolean;
      reason: string;
      confirmation: string;
    }) =>
      unwrap(
        api.POST('/v1/admin/branches/{branchId}/switch', {
          params: { path: { branchId: input.branchId }, header: idempotencyHeader(key.current) },
          body: { enabled: input.enabled, reason: input.reason, confirmation: input.confirmation },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin'] }),
  });
  return {
    mutation,
    reset: () => {
      key.current = crypto.randomUUID();
      mutation.reset();
    },
  };
}

export function useReason(reasons: readonly string[], initial = '') {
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
  stores,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  liveStores: number;
  inStore: number;
  /** Stores whose branches may be switched off one at a time. */
  stores: readonly { id: string; name: string }[];
  /** The message to show once done ("Skipa is off at Ikeja GRA."). */
  onDone: (message: string) => void;
}) {
  const e = en.emergency;
  const reason = useReason(e.offReasons);
  const [typed, setTyped] = useState('');
  const [scope, setScope] = useState<'platform' | 'branch'>('platform');
  const [storeId, setStoreId] = useState('');
  const [branchId, setBranchId] = useState('');
  const whole = useSwitch(false);
  const one = useBranchSwitch();
  const branches = useQuery({
    ...branchesQuery(storeId),
    enabled: open && scope === 'branch' && storeId !== '',
  });
  const onBranches = (branches.data ?? []).filter((b) => b.skipaStatus === 'on');
  const branch = onBranches.find((b) => b.id === branchId);
  const store = stores.find((x) => x.id === storeId);
  const mutation = scope === 'platform' ? whole.mutation : one.mutation;
  const confirmed = typed.trim() === e.confirmation;
  const ready = reason.valid && confirmed && (scope === 'platform' || branch !== undefined);
  const close = (next: boolean) => {
    if (!next) {
      reason.clear();
      setTyped('');
      setScope('platform');
      setStoreId('');
      setBranchId('');
      whole.reset();
      one.reset();
    }
    onOpenChange(next);
  };
  const submit = () => {
    const done = (message: string) => () => {
      close(false);
      onDone(message);
    };
    if (scope === 'platform')
      whole.mutation.mutate(
        { reason: reason.text, confirmation: typed.trim() },
        { onSuccess: done(e.done.off) },
      );
    else if (branch !== undefined)
      one.mutation.mutate(
        { branchId: branch.id, enabled: false, reason: reason.text, confirmation: typed.trim() },
        { onSuccess: done(e.done.branchOff(branch.name)) },
      );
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
            label={scope === 'platform' ? e.confirm : e.confirmBranch}
            disabled={!ready}
            loading={mutation.isPending}
            onClick={submit}
          />
        </>
      }
    >
      <RadioGroup
        label={e.whatLabel}
        value={scope}
        onValueChange={(v) => {
          setScope(v === 'branch' ? 'branch' : 'platform');
        }}
        options={[
          { value: 'platform', label: e.platform, description: e.what(liveStores, inStore) },
          { value: 'branch', label: e.oneBranch, description: e.oneBranchBody },
        ]}
      />
      {scope === 'branch' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SelectField
            label={e.store}
            required
            value={storeId}
            onChange={(ev) => {
              setStoreId(ev.target.value);
              setBranchId('');
            }}
          >
            <option value="" disabled>
              {e.storePlaceholder}
            </option>
            {stores.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label={e.branch}
            required
            disabled={storeId === '' || branches.isPending}
            value={branchId}
            onChange={(ev) => {
              setBranchId(ev.target.value);
            }}
          >
            <option value="" disabled>
              {storeId !== '' && branches.isSuccess && onBranches.length === 0
                ? e.noBranchOn
                : e.branchPlaceholder}
            </option>
            {onBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectField>
          {branch !== undefined && store !== undefined && (
            <p className="t-d-body m-0 rounded-md bg-sunken px-4 py-3 sm:col-span-2">
              {e.whatBranch(branch.name, store.name)}
            </p>
          )}
        </div>
      )}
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
