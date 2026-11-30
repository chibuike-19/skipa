// Send your receipt (SH-F05 05.2, SH-21): email only (AD-02), with the shopper's email filled in
// when they have one. Sending needs data; a failure says the receipt is still in the app (NOTIF-005).
import {
  idempotencyHeader,
  idempotentAction,
  unwrap,
  type IdempotentAction,
} from '@skipa/api-client';
import { Sheet, TextField } from '@skipa/ui';
import { useRef, useState } from 'react';

import { api } from '../../api.ts';
import { en } from '../../i18n/en.ts';
import { useOnline } from '../../lib/online.ts';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function EmailReceiptSheet({
  receiptId,
  defaultEmail,
  open,
  onOpenChange,
  onDone,
}: {
  receiptId: string;
  defaultEmail: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (result: { ok: true; to: string } | { ok: false; message: string }) => void;
}) {
  const online = useOnline();
  const [email, setEmail] = useState(defaultEmail ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // One key per Send; a double tap joins the request already in flight.
  const action = useRef<IdempotentAction<unknown> | null>(null);

  const send = async () => {
    const to = email.trim();
    if (!EMAIL.test(to)) {
      setError(en.receipt.emailInvalid);
      return;
    }
    if (!online) {
      onDone({ ok: false, message: en.receipt.sendOffline });
      return;
    }
    setBusy(true);
    action.current ??= idempotentAction((key) =>
      unwrap(
        api.POST('/v1/receipts/{receiptId}/email', {
          params: { path: { receiptId }, header: idempotencyHeader(key) },
          body: { email: to },
        }),
      ),
    );
    try {
      await action.current.run();
      onDone({ ok: true, to });
    } catch {
      onDone({ ok: false, message: en.receipt.sendFailed });
    } finally {
      action.current = null;
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      glyph="mail"
      title={en.receipt.sendTitle}
      body={en.receipt.sendBody}
      primary={{ label: en.receipt.send, loading: busy, onClick: () => void send() }}
      secondary={{
        label: en.receipt.cancel,
        onClick: () => {
          onOpenChange(false);
        },
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <TextField
          kind="email"
          label={en.receipt.emailLabel}
          hint={en.receipt.emailHint}
          autoComplete="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
          }}
          {...(error === null ? {} : { error })}
        />
      </form>
    </Sheet>
  );
}
