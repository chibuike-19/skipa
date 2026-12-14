// The branding editor (SD-Branding: edit, contrast, fixed, published, history; P8). Changes stay in
// this form until "Save draft" sends the whole draft; the server answers with its contrast report.
// Publish is offered only for a saved draft whose server report passes (BR-04), so a colour that
// can't be read is never published. The preview follows the form as it is typed.
import { deriveSlots, WHITE } from '@skipa/domain/contrast';
import { formatWatDate } from '@skipa/domain/time';
import {
  Button,
  ColourField,
  Feedback,
  LogoUpload,
  TextArea,
  TextField,
  cx,
  type BrandColours,
  type ColourFieldCopy,
  type UploadState,
} from '@skipa/ui';
import { useRef, useState, type ReactNode } from 'react';

import { ApiError } from '@skipa/api-client';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { age, watDate } from '../../lib/format.ts';
import {
  changesBetween,
  checkColours,
  draftOf,
  formatBytes,
  formOf,
  IMAGE_LIMIT_BYTES,
  IMAGE_TYPES,
  isColour,
  LIMITS,
  MAX_UPLOAD_BYTES,
  problemsOf,
  refusedField,
  SKIPA_COLOURS,
  useSaveDraft,
  usePublish,
  useRestore,
  useUploadImage,
  type BrandForm,
  type BrandingVersion,
  type FormField,
  type ImageSlot,
  type Versions,
} from './branding.ts';
import { HistoryPanel, whenPublished } from './History.tsx';
import { BrandPreview } from './Preview.tsx';

const b = en.branding;

function Section({
  title,
  first,
  children,
}: {
  title: string;
  first?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={cx(
        'flex flex-col gap-3 px-5 py-[18px]',
        first !== true && 'border-t border-subtle',
      )}
    >
      <h2 className="t-d-h3 m-0">{title}</h2>
      {children}
    </section>
  );
}

/** "Femi" from "Femi Ogunleye". */
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** "just now", "10 min ago", "3 h ago", else the day: "on 24 Nov". */
function ago(iso: string, now: Date): string {
  const minutes = (now.getTime() - Date.parse(iso)) / 60_000;
  if (minutes < 1) return b.status.justNow;
  if (minutes < 24 * 60) return b.status.ago(age(iso, now));
  return b.status.on(watDate(iso));
}

interface UploadStatus {
  state: Extract<UploadState, 'uploading' | 'error'>;
  message?: string;
}

function ImageField({
  slot,
  image,
  status,
  disabled,
  onFile,
  onCancel,
  onRemove,
}: {
  slot: ImageSlot;
  image: BrandForm[ImageSlot];
  status: UploadStatus | undefined;
  disabled: boolean;
  onFile: (file: File) => void;
  onCancel: () => void;
  onRemove: () => void;
}) {
  const copy = b.images[slot];
  const limit = formatBytes(IMAGE_LIMIT_BYTES[slot]);
  const state: UploadState = status?.state ?? (image === null ? 'empty' : 'done');
  const savedName = image?.file?.name ?? null;
  const savedBytes = image?.file?.bytes ?? null;
  const message =
    status?.state === 'uploading'
      ? b.uploading
      : status?.state === 'error'
        ? (status.message ?? b.uploadFormat)
        : image === null
          ? copy.empty
          : image.upload === undefined
            ? savedName === null
              ? copy.inUse
              : b.stored(savedName, savedBytes === null ? null : formatBytes(savedBytes), copy.note)
            : b.uploaded(
                image.upload.name,
                formatBytes(image.upload.originalBytes),
                formatBytes(image.upload.bytes),
                limit,
              );
  return (
    <div className="flex flex-col gap-1">
      <LogoUpload
        label={copy.label}
        state={state}
        title={image === null ? b.noImage : copy.label}
        message={message}
        {...(image?.url === null || image === null
          ? {}
          : { previewUrl: image.url, previewAlt: copy.alt })}
        buttonLabel={state === 'uploading' ? b.cancel : image === null ? b.upload : b.replace}
        accept={IMAGE_TYPES.join(',')}
        disabled={disabled}
        onFile={onFile}
        onCancel={onCancel}
      />
      {!disabled && image !== null && state !== 'uploading' && (
        <Button
          variant="link"
          size="sm"
          className="self-start"
          label={b.remove(copy.label)}
          onClick={onRemove}
        />
      )}
    </div>
  );
}

function colourCopy(kind: 'primary' | 'accent', hex: string, darkText: boolean): ColourFieldCopy {
  const c = b.colour;
  return {
    pass: c.pass(hex),
    buttonOnly: c.buttonOnly,
    fail: kind === 'primary' ? c.primaryFail(hex) : c.accentFail(hex),
    ratios: ({ button }) =>
      kind === 'primary' ? c.primaryRatios(button) : c.accentRatios(button, darkText),
    suggestion: c.suggestion,
    useSuggestion: c.useSuggestion,
    previewButton: c.previewButton,
  };
}

/** Placeholder results for a colour that isn't #RRGGBB yet (the field shows its error instead). */
const NO_RESULT = { onColour: WHITE, buttonRatio: 0, textRatio: 0 };

export function BrandingEditor({
  versions,
  branches,
  mayEdit,
  onDone,
}: {
  versions: Versions & { all: readonly BrandingVersion[] };
  /** Branch names the published version reaches (the publish button and status). */
  branches: readonly string[];
  mayEdit: boolean;
  onDone: (message: string) => void;
}) {
  const { draft, live } = versions;
  const source = draft ?? live;
  const [now] = useState(() => new Date());
  const base = source?.draft;
  const [form, setForm] = useState<BrandForm>(() => formOf(source));
  const [tried, setTried] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [uploads, setUploads] = useState<Partial<Record<ImageSlot, UploadStatus>>>({});
  const uploadSeq = useRef<Partial<Record<ImageSlot, number>>>({});

  const save = useSaveDraft();
  const publish = usePublish();
  const restore = useRestore();
  const upload = useUploadImage();

  const clearUpload = (slot: ImageSlot) => {
    setUploads((u) => Object.fromEntries(Object.entries(u).filter(([k]) => k !== slot)));
  };

  const set = <K extends keyof BrandForm>(key: K, value: BrandForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
  };

  const current = draftOf(form, base);
  const saved = draftOf(formOf(source), base);
  const unsaved = changesBetween(current, saved).length > 0;
  const problems = problemsOf(form);
  const colourValid = isColour(form.primaryColor) && isColour(form.accentColor);
  const check = colourValid ? checkColours(form.primaryColor, form.accentColor) : null;
  const failing =
    check?.failing ??
    [!isColour(form.primaryColor), !isColour(form.accentColor)].filter(Boolean).length;
  const refused = refusedField(save.error);
  const anyUploading = Object.values(uploads).some((u) => u.state === 'uploading');

  // ---- status ----------------------------------------------------------------------------------
  const where = b.where(branches);
  const livePublishedAt = live?.publishedAt ?? null;
  const liveDate = livePublishedAt === null ? null : formatWatDate(new Date(livePublishedAt));
  let tone: 'error' | 'draft' | 'live' | 'none';
  let statusText: string;
  if (failing > 0) {
    tone = 'error';
    statusText = b.status.blocked(failing);
  } else if (draft !== undefined || unsaved) {
    tone = 'draft';
    if (live === undefined || liveDate === null) statusText = b.status.draftFirst;
    else {
      const n = changesBetween(current, live.draft).length;
      statusText = n === 0 ? b.status.draftSame(liveDate) : b.status.draft(n, liveDate);
    }
    // Who saved the draft last, and when (canvas: "Draft · edited by Femi, 10 min ago").
    const by = draft?.updatedByName ?? null;
    if (draft?.updatedAt !== undefined && by !== null)
      statusText = `${statusText} · ${b.status.edited(firstName(by), ago(draft.updatedAt, now))}`;
  } else if (live !== undefined) {
    tone = 'live';
    statusText = b.status.published(
      live.version,
      where,
      livePublishedAt === null ? '' : whenPublished(livePublishedAt),
    );
  } else {
    tone = 'none';
    statusText = b.status.none;
  }

  // Publish only what the server has checked: a saved draft whose report passes (BR-04).
  const publishBlocked = unsaved
    ? b.saveFirst
    : draft === undefined
      ? b.nothingToPublish
      : !draft.contrast.passes
        ? b.fixFirst
        : null;

  // ---- preview ---------------------------------------------------------------------------------
  let colours: BrandColours;
  let note: string;
  if (check?.report.passes === true) {
    colours = check.slots;
    note = b.preview.noteDraft;
  } else if (live !== undefined) {
    colours = deriveSlots(live.draft.primaryColor, live.draft.accentColor);
    note = b.preview.noteBlocked;
  } else {
    colours = deriveSlots(SKIPA_COLOURS.primary, SKIPA_COLOURS.accent);
    note = b.preview.noteDefault;
  }

  // ---- actions ---------------------------------------------------------------------------------
  const onSave = () => {
    setTried(true);
    if (Object.keys(problems).length > 0 || anyUploading) return;
    publish.reset();
    save.mutate(current, {
      onSuccess: () => {
        onDone(b.saved);
      },
    });
  };

  const onPublish = () => {
    save.reset();
    publish.mutate(undefined, {
      onSuccess: (v) => {
        onDone(b.published(v.version, where));
      },
    });
  };

  const onRestore = (v: BrandingVersion) => {
    restore.mutate(v.id, {
      onSuccess: () => {
        setHistoryOpen(false);
        onDone(b.restored(v.version));
      },
    });
  };

  const onFile = (slot: ImageSlot, file: File) => {
    if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
      setUploads((u) => ({ ...u, [slot]: { state: 'error', message: b.uploadFormat } }));
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploads((u) => ({ ...u, [slot]: { state: 'error', message: b.uploadTooBig } }));
      return;
    }
    const seq = (uploadSeq.current[slot] ?? 0) + 1;
    uploadSeq.current[slot] = seq;
    setUploads((u) => ({ ...u, [slot]: { state: 'uploading' } }));
    upload.mutate(
      { slot, file },
      {
        onSuccess: (asset) => {
          if (uploadSeq.current[slot] !== seq) return;
          clearUpload(slot);
          set(slot, {
            assetId: asset.assetId,
            url: asset.url,
            upload: { name: file.name, originalBytes: file.size, bytes: asset.bytes },
          });
        },
        onError: (error) => {
          if (uploadSeq.current[slot] !== seq) return;
          setUploads((u) => ({
            ...u,
            [slot]: { state: 'error', message: describeError(error).body },
          }));
        },
      },
    );
  };

  const cancelUpload = (slot: ImageSlot) => {
    uploadSeq.current[slot] = (uploadSeq.current[slot] ?? 0) + 1;
    clearUpload(slot);
  };

  // ---- fields ----------------------------------------------------------------------------------
  const fieldError = (field: FormField, message: string): string | undefined => {
    if (refused === field) return describeError(save.error).body;
    if (problems[field] === undefined) return undefined;
    // Too long is shown at once; too short (the name) once they tried to save.
    if (
      field === 'displayName' &&
      !tried &&
      form.displayName.trim().length <= LIMITS.displayName.max
    )
      return undefined;
    return message;
  };

  const textLimit = (field: 'welcomeMessage' | 'receiptHeader' | 'receiptFooter') => {
    const error = fieldError(field, b.tooLong(LIMITS[field]));
    return error === undefined ? {} : { error };
  };

  const colourField = (kind: 'primary' | 'accent') => {
    const key = kind === 'primary' ? 'primaryColor' : 'accentColor';
    const hex = form[key];
    const result = check?.[kind];
    return (
      <ColourField
        label={b.colour[kind]}
        hex={hex}
        disabled={!mayEdit}
        onHexChange={(v) => {
          set(key, v);
        }}
        contrast={result ?? NO_RESULT}
        copy={colourCopy(kind, hex.trim().toUpperCase(), check?.accent.darkText ?? false)}
        {...(isColour(hex) ? {} : { error: b.colour.invalid })}
        {...(mayEdit
          ? {
              onUseSuggestion: (shade: string) => {
                set(key, shade);
              },
            }
          : {})}
      />
    );
  };

  // A save error shown by its field isn't repeated above the form.
  const otherError = (refused === undefined ? save.error : null) ?? publish.error ?? restore.error;
  const publishRefusedForContrast =
    publish.error instanceof ApiError &&
    publish.error.code === 'SYS-409' &&
    publish.error.details.contrast !== undefined;

  return (
    <div className="flex flex-col gap-4 xl:gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-inverse px-4 py-3 text-inverse">
          <span role="status" className="flex min-w-0 flex-1 items-center gap-[10px]">
            <span
              aria-hidden
              className={cx(
                'size-[10px] flex-none rounded-full',
                tone === 'error' && 'bg-status-error',
                tone === 'live' && 'bg-status-success',
                tone === 'draft' && 'bg-(--ochre-500)',
                tone === 'none' && 'bg-(--sand-300)',
              )}
            />
            <span className="t-d-label">{statusText}</span>
            {unsaved && mayEdit && (
              <span className="t-d-caption opacity-80">· {b.status.unsaved}</span>
            )}
          </span>
          <span className="flex flex-none flex-wrap gap-2 max-md:shrink">
            <Button
              variant="inverse"
              size="sm"
              icon="clock"
              label={b.history}
              onClick={() => {
                setHistoryOpen(true);
              }}
            />
            {mayEdit && unsaved && (
              <Button
                variant="inverse"
                size="sm"
                label={b.discard}
                onClick={() => {
                  setForm(formOf(source));
                  setUploads({});
                  setTried(false);
                  save.reset();
                }}
              />
            )}
            {mayEdit && (
              <Button
                variant="inverse"
                size="sm"
                label={b.save}
                disabled={!unsaved || anyUploading}
                loading={save.isPending}
                onClick={onSave}
              />
            )}
            {mayEdit && (
              <Button
                variant="pay"
                size="sm"
                label={b.publish(branches)}
                loadingLabel={b.publishing}
                disabled={publishBlocked !== null}
                loading={publish.isPending}
                aria-describedby={publishBlocked === null ? undefined : 'branding-publish-why'}
                onClick={onPublish}
              />
            )}
          </span>
        </div>
        {mayEdit && publishBlocked !== null && (
          <span id="branding-publish-why" className="t-d-caption self-end text-muted">
            {publishBlocked}
          </span>
        )}
      </div>

      {!mayEdit && <Feedback kind="alert" tone="info" title={b.readOnly} />}
      {publishRefusedForContrast ? (
        <Feedback kind="alert" tone="error" title={b.blockedByServer} />
      ) : (
        otherError !== null && (
          <Feedback kind="alert" tone="error" title={describeError(otherError).body} />
        )
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-subtle bg-surface">
          <Section title={b.sections.name} first>
            <TextField
              label={b.displayName}
              hint={b.displayNameHint}
              value={form.displayName}
              disabled={!mayEdit}
              maxLength={LIMITS.displayName.max + 20}
              {...(() => {
                const error = fieldError('displayName', b.displayNameError);
                return error === undefined ? {} : { error };
              })()}
              onChange={(e) => {
                set('displayName', e.target.value);
              }}
            />
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {(['logoSquare', 'logoWide'] as const).map((slot) => (
                <ImageField
                  key={slot}
                  slot={slot}
                  image={form[slot]}
                  status={uploads[slot]}
                  disabled={!mayEdit}
                  onFile={(file) => {
                    onFile(slot, file);
                  }}
                  onCancel={() => {
                    cancelUpload(slot);
                  }}
                  onRemove={() => {
                    set(slot, null);
                  }}
                />
              ))}
            </div>
          </Section>
          <Section title={b.sections.colours}>
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {colourField('primary')}
              {colourField('accent')}
            </div>
            <span className="t-d-caption text-muted">{b.fixedColours}</span>
          </Section>
          <Section title={b.sections.welcome}>
            <TextArea
              label={b.welcomeMessage}
              hint={b.count(form.welcomeMessage.trim().length, LIMITS.welcomeMessage)}
              rows={3}
              value={form.welcomeMessage}
              disabled={!mayEdit}
              {...textLimit('welcomeMessage')}
              onChange={(e) => {
                set('welcomeMessage', e.target.value);
              }}
            />
            <ImageField
              slot="cover"
              image={form.cover}
              status={uploads.cover}
              disabled={!mayEdit}
              onFile={(file) => {
                onFile('cover', file);
              }}
              onCancel={() => {
                cancelUpload('cover');
              }}
              onRemove={() => {
                set('cover', null);
              }}
            />
          </Section>
          <Section title={b.sections.receipts}>
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              <TextField
                label={b.receiptHeader}
                value={form.receiptHeader}
                disabled={!mayEdit}
                {...textLimit('receiptHeader')}
                onChange={(e) => {
                  set('receiptHeader', e.target.value);
                }}
              />
              <TextField
                label={b.receiptFooter}
                value={form.receiptFooter}
                disabled={!mayEdit}
                {...textLimit('receiptFooter')}
                onChange={(e) => {
                  set('receiptFooter', e.target.value);
                }}
              />
            </div>
          </Section>
        </div>
        <BrandPreview
          colours={colours}
          note={note}
          content={{
            displayName: form.displayName.trim() === '' ? b.yourStore : form.displayName.trim(),
            logoWideUrl: form.logoWide?.url ?? null,
            coverUrl: form.cover?.url ?? null,
            welcomeMessage: form.welcomeMessage.trim(),
            receiptHeader: form.receiptHeader.trim(),
            receiptFooter: form.receiptFooter.trim(),
            branchName: branches[0] ?? '',
          }}
        />
      </div>

      <HistoryPanel
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        versions={versions.all}
        mayRestore={mayEdit}
        confirmFirst={draft !== undefined || unsaved}
        restoring={restore.isPending}
        onRestore={onRestore}
      />
    </div>
  );
}
