// The sheets a scan can open (SH-F03 03.2–03.4): not sold through Skipa (SH-12), price being
// updated (SCAN-004), type the barcode / we can't read it (SH-13) and not on the store's list
// (SCAN-002). Each keeps the shopper scanning: the item is paid for at a till.
import { Sheet, TextField } from '@skipa/ui';
import { useState } from 'react';

import { en } from '../../i18n/en.ts';
import { looksLikeBarcode } from '../../lib/barcode.ts';

export type OpenSheet =
  | { kind: 'not-included'; product: string; reason: 'till_only' | 'category_off' | 'not_ready' }
  | { kind: 'price-updating'; product: string }
  | {
      kind: 'type';
      /** A camera read that isn't on the list, offered for checking. */ read?: string;
    }
  | { kind: 'not-listed'; barcode: string };

export function ScanSheets({
  sheet,
  storeName,
  onClose,
  onTyped,
}: {
  sheet: OpenSheet | null;
  storeName: string;
  onClose: () => void;
  /** Returns an error message to show under the field, or null when the number was handled. */
  onTyped: (digits: string) => string | null;
}) {
  const close = (open: boolean) => {
    if (!open) onClose();
  };
  return (
    <>
      <Sheet
        open={sheet?.kind === 'not-included'}
        onOpenChange={close}
        glyph="info"
        tone="info"
        title={en.scan.notIncludedTitle}
        body={
          sheet?.kind === 'not-included'
            ? sheet.reason === 'category_off'
              ? en.scan.notIncludedBody(sheet.product, storeName)
              : en.scan.tillOnlyBody(sheet.product, storeName)
            : ''
        }
        primary={{ label: en.scan.keepScanning, onClick: onClose }}
      />
      <Sheet
        open={sheet?.kind === 'price-updating'}
        onOpenChange={close}
        glyph="clock"
        tone="warning"
        title={en.scan.priceTitle}
        body={sheet?.kind === 'price-updating' ? en.scan.priceBody(sheet.product) : ''}
        primary={{ label: en.scan.keepScanning, onClick: onClose }}
      />
      {sheet?.kind === 'type' && (
        <TypeSheet
          key={sheet.read ?? 'typed'}
          {...(sheet.read === undefined ? {} : { read: sheet.read })}
          onClose={onClose}
          onTyped={onTyped}
        />
      )}
      <Sheet
        open={sheet?.kind === 'not-listed'}
        onOpenChange={close}
        glyph="alert"
        tone="warning"
        title={en.scan.notListedTitle}
        body={sheet?.kind === 'not-listed' ? en.scan.notListedBody(sheet.barcode, storeName) : ''}
        primary={{ label: en.scan.keepScanning, onClick: onClose }}
      />
    </>
  );
}

function TypeSheet({
  read,
  onClose,
  onTyped,
}: {
  read?: string;
  onClose: () => void;
  onTyped: (digits: string) => string | null;
}) {
  const [value, setValue] = useState(read ?? '');
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const digits = value.replace(/\s/g, '');
    if (!looksLikeBarcode(digits)) {
      setError(en.scan.barcodeInvalid);
      return;
    }
    setError(onTyped(digits));
  };
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      glyph={read === undefined ? 'barcode' : 'search'}
      title={read === undefined ? en.scan.typeTitle : en.scan.notFoundTitle}
      body={en.scan.notFoundBody}
      primary={{ label: en.scan.addItem, onClick: submit }}
      secondary={{ label: en.scan.cancel, onClick: onClose }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <TextField
          label={en.scan.barcodeLabel}
          hint={en.scan.barcodeHint}
          kind="number"
          autoComplete="off"
          value={value}
          onChange={(e) => {
            setValue(e.target.value.replace(/[^\d\s]/g, ''));
            setError(null);
          }}
          {...(error === null ? {} : { error })}
        />
      </form>
    </Sheet>
  );
}
