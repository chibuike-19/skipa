// Version history (SD-Branding "history", BR-03): the draft, the live version and earlier ones, each
// with what changed from the one before (worked out from the versions themselves) and who published
// it. Restoring copies a version into the draft; shoppers see nothing until it is published.
import { formatWatDate, formatWatTime } from '@skipa/domain/time';
import { Button, ConfirmDialog, SidePanel, cx } from '@skipa/ui';
import { useState } from 'react';

import { en } from '../../i18n/en.ts';
import { changesBetween, type BrandingVersion, type ChangeKey } from './branding.ts';

const h = en.branding.historyPanel;

/** "Welcome message, cover image". */
export function describeChanges(keys: readonly ChangeKey[]): string {
  const text = keys.map((k) => en.branding.changes[k]).join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const whenPublished = (iso: string) =>
  `${formatWatDate(new Date(iso))}, ${formatWatTime(new Date(iso))}`;

export function HistoryPanel({
  open,
  onOpenChange,
  versions,
  mayRestore,
  confirmFirst,
  restoring,
  onRestore,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Newest first, the draft included. */
  versions: readonly BrandingVersion[];
  mayRestore: boolean;
  /** Restoring would replace a draft or unsaved changes: ask first. */
  confirmFirst: boolean;
  restoring: boolean;
  onRestore: (version: BrandingVersion) => void;
}) {
  const [confirming, setConfirming] = useState<BrandingVersion | null>(null);
  return (
    <SidePanel
      open={open}
      onOpenChange={onOpenChange}
      eyebrow={h.eyebrow}
      title={en.branding.history}
      closeLabel={h.close}
    >
      <ol className="m-0 flex list-none flex-col gap-[10px] p-0">
        {versions.map((v, i) => {
          // The one before: the next older version that was published (the draft compares to live).
          const previous = versions
            .slice(i + 1)
            .find((o) => o.status !== 'draft' && (o.publishedAt ?? null) !== null);
          // A draft shows when it was last saved and by whom; a version, when it was published.
          const isDraft = v.status === 'draft';
          const at = isDraft ? null : (v.publishedAt ?? null);
          const savedAt = isDraft ? (v.updatedAt ?? null) : null;
          const by = isDraft ? (v.updatedByName ?? null) : (v.publishedByName ?? null);
          const changes = previous === undefined ? null : changesBetween(v.draft, previous.draft);
          const title =
            v.status === 'draft'
              ? h.draft
              : v.status === 'published'
                ? h.live(v.version)
                : h.version(v.version);
          return (
            <li
              key={v.id}
              className={cx(
                'flex flex-col gap-[6px] rounded-md border-[1.5px] px-4 py-[14px]',
                v.status === 'draft'
                  ? 'border-(--indigo-700) bg-(--indigo-100)'
                  : 'border-subtle bg-surface',
              )}
            >
              <span className="flex justify-between gap-2">
                <b className="t-d-label">{title}</b>
                <span className="t-d-caption text-muted">
                  {savedAt !== null
                    ? h.saved(whenPublished(savedAt))
                    : at === null
                      ? h.notPublished
                      : whenPublished(at)}
                </span>
              </span>
              <span className="t-d-caption text-secondary">
                {changes === null
                  ? h.first
                  : changes.length === 0
                    ? h.noChanges
                    : describeChanges(changes)}
              </span>
              <span className="flex items-center justify-between gap-2">
                <span className="t-d-caption text-muted">
                  {by === null ? '' : isDraft ? h.editedBy(by) : h.by(by)}
                </span>
                {mayRestore && v.status !== 'draft' && (
                  <Button
                    variant="link"
                    size="sm"
                    label={h.restore(v.version)}
                    disabled={restoring}
                    onClick={() => {
                      if (confirmFirst) setConfirming(v);
                      else onRestore(v);
                    }}
                  />
                )}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="t-d-caption m-0 mt-4 text-muted">{h.note}</p>
      {confirming !== null && (
        <ConfirmDialog
          open
          onOpenChange={(o) => {
            if (!o) setConfirming(null);
          }}
          title={h.confirmTitle(confirming.version)}
          description={h.confirmBody}
          actions={
            <>
              <Button
                variant="tertiary"
                label={h.cancel}
                onClick={() => {
                  setConfirming(null);
                }}
              />
              <Button
                label={h.confirm}
                loading={restoring}
                onClick={() => {
                  onRestore(confirming);
                  setConfirming(null);
                }}
              />
            </>
          }
        />
      )}
    </SidePanel>
  );
}
