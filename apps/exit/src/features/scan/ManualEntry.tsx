// Type the receipt number (Exit-F02 manual, EX-01, NF-21): for cracked screens and codes that won't
// scan. The number is checked the same way as the QR.
import { Sheet, TextField } from '@skipa/ui';
import { useState } from 'react';

import { en } from '../../i18n/en.ts';

/** The contract's receipt number pattern (ExitLookup.receiptNumber). */
export const RECEIPT_NUMBER = /^[A-Z]{2,4}-[0-9]{5,}$/;

/** "lk 04822", "LK04822" → "LK-04822" where the intent is clear. */
export function normaliseReceiptNumber(typed: string): string {
  const compact = typed.toUpperCase().replace(/\s+/g, '');
  const m = /^([A-Z]{2,4})-?([0-9]{5,})$/.exec(compact);
  return m === null ? compact : `${m[1] ?? ''}-${m[2] ?? ''}`;
}

export function ManualEntry({
  open,
  onOpenChange,
  onSubmit,
  checking,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (receiptNumber: string) => void;
  checking: boolean;
}) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | undefined>();
  const submit = () => {
    const number = normaliseReceiptNumber(value);
    if (!RECEIPT_NUMBER.test(number)) {
      setError(en.manual.invalid);
      return;
    }
    setError(undefined);
    onSubmit(number);
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setValue('');
          setError(undefined);
        }
        onOpenChange(o);
      }}
      glyph="receipt"
      title={en.manual.title}
      body={en.manual.hint}
      primary={{ label: en.manual.submit, onClick: submit, loading: checking }}
      secondary={{
        label: en.manual.back,
        variant: 'tertiary',
        onClick: () => {
          onOpenChange(false);
        },
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <TextField
          label={en.manual.label}
          value={value}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder="LK-04822"
          {...(error === undefined ? {} : { error })}
          onChange={(e) => {
            setValue(e.target.value);
            setError(undefined);
          }}
        />
      </form>
    </Sheet>
  );
}
