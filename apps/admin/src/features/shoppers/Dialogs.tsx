// The reason gate (SA-Shoppers "gate", RB-05) and suspending an account. Both reasons are 10
// characters at least (the contract's minLength).
import { Button, ConfirmDialog, Feedback, SelectField, TextField } from '@skipa/ui';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { useRequestAccess, useSuspend } from './shoppers.ts';

const REASON_MIN = 10;

export function GateDialog({
  shopperId,
  onClose,
  onOpened,
}: {
  shopperId: string;
  onClose: () => void;
  onOpened: () => void;
}) {
  const g = en.gate;
  const [kind, setKind] = useState('');
  const [reference, setReference] = useState('');
  const [tried, setTried] = useState(false);
  const access = useRequestAccess(shopperId);
  const reason = [kind, reference.trim()].filter((x) => x !== '').join(': ');
  const valid = kind !== '' && reason.length >= REASON_MIN;
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      glyph="lock"
      tone="neutral"
      title={g.title}
      description={g.body}
      actions={
        <>
          <Button variant="tertiary" label={en.common.cancel} onClick={onClose} />
          <Button
            icon="eye"
            label={g.confirm}
            loading={access.isPending}
            onClick={() => {
              setTried(true);
              if (!valid) return;
              access.mutate(reason, { onSuccess: onOpened });
            }}
          />
        </>
      }
    >
      <SelectField
        label={g.reason}
        value={kind}
        {...(tried && kind === '' ? { error: g.choose } : {})}
        onChange={(e) => {
          setKind(e.target.value);
        }}
      >
        <option value="" disabled>
          {g.choose}
        </option>
        {g.reasons.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </SelectField>
      <TextField
        label={g.reference}
        hint={g.referenceHint}
        maxLength={200}
        autoComplete="off"
        value={reference}
        {...(tried && kind !== '' && !valid ? { error: g.tooShort } : {})}
        onChange={(e) => {
          setReference(e.target.value);
        }}
      />
      {access.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(access.error).body} />
      )}
    </ConfirmDialog>
  );
}

export function SuspendDialog({
  shopperId,
  onClose,
  onDone,
}: {
  shopperId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const d = en.suspendDialog;
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const suspend = useSuspend(shopperId);
  const valid = reason.trim().length >= REASON_MIN;
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      glyph="lock"
      tone="error"
      title={d.title}
      description={d.body}
      actions={
        <>
          <Button variant="tertiary" label={en.common.cancel} onClick={onClose} />
          <Button
            variant="destructive"
            icon="lock"
            label={d.confirm}
            loading={suspend.isPending}
            onClick={() => {
              setTried(true);
              if (!valid) return;
              suspend.mutate(reason.trim(), { onSuccess: onDone });
            }}
          />
        </>
      }
    >
      <TextField
        label={d.reason}
        hint={d.reasonHint}
        maxLength={500}
        value={reason}
        {...(tried && !valid ? { error: d.tooShort } : {})}
        onChange={(e) => {
          setReason(e.target.value);
        }}
      />
      {suspend.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(suspend.error).body} />
      )}
    </ConfirmDialog>
  );
}
