// The parts the flagging and limits tabs share: a draft of the changes, number fields that read
// naira, whole numbers and percentages, and a save bar whose confirmation lists every change
// (before → after) and asks for the reason the API logs with them (RB-04).
import { Button, ConfirmDialog, Feedback, TextField } from '@skipa/ui';
import { useState, type ReactNode } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import {
  changesOf,
  display,
  range,
  serverProblems,
  toDraft,
  useSaveSettings,
  type BranchSettings,
  type Draft,
  type FieldError,
  type SettingKey,
} from './settings.ts';

const f = en.settings.form;

export interface SettingsDraft {
  saved: BranchSettings;
  value: (key: SettingKey) => string | boolean;
  set: (key: SettingKey, value: string | boolean) => void;
  reset: () => void;
  changes: ReturnType<typeof changesOf>['changes'];
  errors: ReturnType<typeof changesOf>['errors'];
  /** Errors are shown once the person tried to save. */
  tried: boolean;
  setTried: (tried: boolean) => void;
}

export function useSettingsDraft(saved: BranchSettings): SettingsDraft {
  const [draft, setDraft] = useState<Draft>({});
  const [tried, setTried] = useState(false);
  const { changes, errors } = changesOf(saved, draft);
  return {
    saved,
    value: (key) => draft[key] ?? toDraft(key, saved[key]),
    set: (key, value) => {
      setDraft((d) => ({ ...d, [key]: value }));
    },
    reset: () => {
      setDraft({});
      setTried(false);
    },
    changes,
    errors,
    tried,
    setTried,
  };
}

/** The message for a field's problem, with its allowed range when it has one. */
export function errorText(
  key: SettingKey,
  error: FieldError | undefined,
  kind: 'naira' | 'int' | 'percent',
): string | undefined {
  if (error === undefined) return undefined;
  const r = range(key);
  if (error === 'range' && r !== null) return f.range(r.min, r.max);
  if (kind === 'naira') return f.amount;
  if (kind === 'percent') return f.percent;
  return f.whole;
}

export function NumberSetting({
  draft,
  name,
  label,
  hint,
  kind,
  disabled,
  className,
}: {
  draft: SettingsDraft;
  name: SettingKey;
  label: ReactNode;
  hint?: string;
  kind: 'naira' | 'int' | 'percent';
  disabled: boolean;
  className?: string;
}) {
  const error = draft.tried ? errorText(name, draft.errors[name], kind) : undefined;
  const value = draft.value(name);
  return (
    <TextField
      kind="number"
      inputMode={kind === 'int' ? 'numeric' : 'decimal'}
      label={label}
      {...(hint === undefined ? {} : { hint })}
      {...(className === undefined ? {} : { className })}
      disabled={disabled}
      value={typeof value === 'string' ? value : ''}
      {...(error === undefined ? {} : { error })}
      onChange={(e) => {
        draft.set(name, e.target.value);
      }}
    />
  );
}

export function SaveBar({
  draft,
  branchId,
  branchName,
  labels,
  onSaved,
}: {
  draft: SettingsDraft;
  branchId: string;
  branchName: string;
  /** What each setting is called in the list of changes. */
  labels: Partial<Record<SettingKey, string>>;
  onSaved: (message: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [triedReason, setTriedReason] = useState(false);
  const save = useSaveSettings(branchId);
  const keys = Object.keys(draft.changes) as SettingKey[];
  const count = keys.length;
  const hasErrors = Object.keys(draft.errors).length > 0;
  const reasonBad = reason.trim().length < 3;
  const words = { on: f.on, off: f.off };
  const refused = serverProblems(save.error);

  const close = () => {
    setConfirming(false);
    setReason('');
    setTriedReason(false);
    save.reset();
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {count > 0 && <span className="t-d-caption text-secondary">{f.unsaved(count)}</span>}
        <Button
          variant="tertiary"
          label={f.discard}
          disabled={count === 0 && !hasErrors}
          onClick={draft.reset}
        />
        <Button
          label={f.save}
          disabled={count === 0 && !hasErrors}
          onClick={() => {
            draft.setTried(true);
            if (hasErrors || count === 0) return;
            setConfirming(true);
          }}
        />
      </div>
      {draft.tried && draft.errors.channels === 'no_channel' && (
        <Feedback kind="alert" tone="error" title={f.noChannel} />
      )}
      {confirming && (
        <ConfirmDialog
          open
          alert={false}
          onOpenChange={(open) => {
            if (!open) close();
          }}
          glyph="settings"
          title={f.dialogTitle}
          description={f.dialogBody(branchName)}
          actions={
            <>
              <Button variant="tertiary" label={f.cancel} onClick={close} />
              <Button
                label={f.confirm}
                loading={save.isPending}
                onClick={() => {
                  setTriedReason(true);
                  if (reasonBad) return;
                  save.mutate(
                    { settings: draft.changes, reason: reason.trim() },
                    {
                      onSuccess: () => {
                        close();
                        draft.reset();
                        onSaved(f.done(branchName));
                      },
                    },
                  );
                }}
              />
            </>
          }
        >
          <ul className="t-d-body m-0 flex flex-col gap-[6px] rounded-md bg-sunken py-[14px] pr-4 pl-[34px]">
            {keys.map((k) => (
              <li key={k}>
                {f.change(
                  labels[k] ?? k,
                  display(k, draft.saved[k], words),
                  display(k, draft.changes[k], words),
                )}
              </li>
            ))}
          </ul>
          <TextField
            label={f.reason}
            value={reason}
            {...(triedReason && reasonBad ? { error: f.reasonError } : {})}
            onChange={(e) => {
              setReason(e.target.value);
            }}
          />
          {save.error !== null && (
            <Feedback
              kind="alert"
              tone="error"
              title={
                refused.length > 0
                  ? refused.map((p) => labels[p.field as SettingKey] ?? p.field).join(', ')
                  : describeError(save.error).body
              }
              {...(refused.length > 0 ? { body: describeError(save.error).body } : {})}
            />
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
