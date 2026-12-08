// "Mark resolved" on an error code (SA-Errors detail, gap 97; `admin.config`): the release with
// the fix and an optional note. It is audited; seen again in a later release, the code is back.
import { ApiError } from '@skipa/api-client';
import { Button, ConfirmDialog, Feedback, TextField } from '@skipa/ui';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { badField } from '../stores/stores.ts';
import { useResolveError } from './ops.ts';

const d = en.errorDetail.resolveDialog;

export function ResolveDialog({
  code,
  onClose,
  onDone,
}: {
  code: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [release, setRelease] = useState('');
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const resolve = useResolveError(code);
  const releaseBad = release.trim().length < 1 || release.trim().length > 120;
  const noteBad = note.trim().length > 500;
  const server = badField(resolve.error);
  const submit = () => {
    setTried(true);
    if (releaseBad || noteBad || resolve.isPending) return;
    const r = release.trim();
    resolve.mutate(
      { release: r, note: note.trim() === '' ? null : note.trim() },
      {
        onSuccess: () => {
          onDone(d.done(code, r));
        },
      },
    );
  };

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      alert={false}
      glyph="check"
      title={d.title(code)}
      description={d.body}
      actions={
        <>
          <Button variant="tertiary" label={en.common.cancel} onClick={onClose} />
          <Button icon="check" label={d.confirm} loading={resolve.isPending} onClick={submit} />
        </>
      }
    >
      <TextField
        label={d.release}
        hint={d.releaseHint}
        maxLength={120}
        autoComplete="off"
        value={release}
        {...((tried && releaseBad) || server === 'release' ? { error: d.errors.release } : {})}
        onChange={(e) => {
          setRelease(e.target.value);
        }}
      />
      <TextField
        label={d.note}
        hint={d.noteHint}
        maxLength={500}
        value={note}
        {...((tried && noteBad) || server === 'note' ? { error: d.errors.note } : {})}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      {resolve.error !== null && server === null && (
        <Feedback
          kind="alert"
          tone="error"
          title={
            resolve.error instanceof ApiError && resolve.error.code === 'SYS-404'
              ? en.errorDetail.notFound(code)
              : describeError(resolve.error).body
          }
        />
      )}
    </ConfirmDialog>
  );
}
