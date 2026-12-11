// Switch-off (SD-03), notifications (NT-04) and QR codes and signs (SD-08, BR-01).
import {
  Button,
  Checkbox,
  ExitQr,
  Feedback,
  SkeletonTable,
  State,
  StatusChip,
  Table,
  TextField,
  type TableColumn,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { watDate, watTime } from '../../lib/format.ts';
import { liveQuery } from '../live/live.ts';
import { SwitchOffDialog, SwitchOnDialog, useKnownStatus } from '../live/switch.tsx';
import {
  preferencesQuery,
  qrCodesQuery,
  qrSignQuery,
  useAddQrCode,
  useDownloadSign,
  useSavePreferences,
  type Preference,
  type QrCode,
} from './settings.ts';

const s = en.settings;

// ---- switch-off ------------------------------------------------------------------------------

function BranchSwitch({
  branch,
  who,
  maySwitch,
  onDone,
}: {
  branch: { id: string; name: string };
  who: string;
  maySwitch: boolean;
  onDone: (message: string) => void;
}) {
  const live = useQuery(liveQuery(branch.id));
  const known = useKnownStatus(branch.id);
  const [dialog, setDialog] = useState<'off' | 'on' | null>(null);
  const t = s.switchOff;
  // What this tab switched wins until the snapshot catches up; otherwise the snapshot's status.
  const row = live.data?.branches?.find((b) => b.id === branch.id);
  const off = (known?.skipaStatus ?? row?.skipaStatus) === 'off';
  const offBy =
    known?.off ??
    (row?.switchedOffAt !== null &&
    row?.switchedOffAt !== undefined &&
    typeof row.switchedOffByName === 'string'
      ? { by: row.switchedOffByName, at: row.switchedOffAt, reason: row.switchedOffReason ?? '' }
      : undefined);
  const body = off
    ? offBy === undefined
      ? t.offPlain
      : t.off(offBy.by, watTime(offBy.at), offBy.reason)
    : live.data === undefined
      ? t.onPlain
      : t.on(live.data.shoppersInStore, live.data.paymentsConfirming);
  // The last switch-off that ended (gap 33); while off, the line above says it.
  const last = row?.lastSwitch;
  const log =
    off || row === undefined
      ? null
      : last === null || last === undefined
        ? t.neverOff
        : [
            t.lastOff(watDate(last.offAt), watTime(last.offAt), last.byName, last.reason),
            ...(last.onAt === null ? [] : [t.backOn(watTime(last.onAt))]),
          ].join(' · ');
  return (
    <section
      aria-label={branch.name}
      className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="t-d-h3 m-0">{branch.name}</h2>
        <StatusChip status={off ? 'paused' : 'live'} size="md" />
      </div>
      <span className="t-d-body text-secondary">{body}</span>
      {log !== null && <span className="t-d-caption text-muted">{log}</span>}
      {maySwitch ? (
        <div>
          <Button
            variant={off ? 'primary' : 'secondary'}
            icon="power"
            label={off ? t.switchOn : t.switchOff}
            onClick={() => {
              setDialog(off ? 'on' : 'off');
            }}
          />
        </div>
      ) : (
        <span className="t-d-caption text-muted">{t.noPermission}</span>
      )}
      <SwitchOffDialog
        open={dialog === 'off'}
        onOpenChange={(open) => {
          setDialog(open ? 'off' : null);
        }}
        branchId={branch.id}
        branchName={branch.name}
        who={who}
        inStore={live.data?.shoppersInStore ?? 0}
        confirming={live.data?.paymentsConfirming ?? 0}
        onDone={() => {
          onDone(en.switching.doneOff(branch.name));
        }}
      />
      <SwitchOnDialog
        open={dialog === 'on'}
        onOpenChange={(open) => {
          setDialog(open ? 'on' : null);
        }}
        branchId={branch.id}
        branchName={branch.name}
        who={who}
        onDone={() => {
          onDone(en.switching.doneOn(branch.name));
        }}
      />
    </section>
  );
}

export function SwitchTab({
  branches,
  who,
  maySwitch,
  onDone,
}: {
  branches: { id: string; name: string }[];
  who: string;
  maySwitch: boolean;
  onDone: (message: string) => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 xl:grid-cols-2">
        {branches.map((b) => (
          <BranchSwitch key={b.id} branch={b} who={who} maySwitch={maySwitch} onDone={onDone} />
        ))}
      </div>
      <section className="flex flex-col gap-2 rounded-lg border border-subtle bg-surface p-5">
        <h2 className="t-d-h3 m-0">{s.switchOff.whatTitle}</h2>
        <ul className="t-d-body m-0 flex flex-col gap-1 pl-5">
          {s.switchOff.what.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// ---- notifications ---------------------------------------------------------------------------

/** Critical alerts are always on, so one the API says has no email is never emailed. */
const dashboardOnly = (p: Preference): boolean => p.critical && !p.email;

function PreferencesForm({
  saved,
  onDone,
}: {
  saved: Preference[];
  onDone: (message: string) => void;
}) {
  const n = s.notifications;
  const [rows, setRows] = useState(saved);
  const save = useSavePreferences();
  const changed = JSON.stringify(rows) !== JSON.stringify(saved);
  const set = (key: string, channel: 'inApp' | 'email', on: boolean) => {
    setRows((current) => current.map((r) => (r.alertKey === key ? { ...r, [channel]: on } : r)));
  };
  const name = (key: string) => n.alerts[key]?.[0] ?? key;
  const box = (channel: 'inApp' | 'email') => (x: Preference) =>
    // A dashboard-only alert (exit phone offline) has no email to switch on or off.
    channel === 'email' && dashboardOnly(x) ? (
      <span className="t-d-caption text-muted">{n.noEmail}</span>
    ) : (
      <Checkbox
        label={
          <span className="sr-only">{n.channelFor(n.columns[channel], name(x.alertKey))}</span>
        }
        checked={x.critical || x[channel]}
        disabled={x.critical}
        onCheckedChange={(on) => {
          set(x.alertKey, channel, on);
        }}
      />
    );
  const columns: TableColumn<Preference>[] = [
    {
      id: 'alert',
      header: n.columns.alert,
      cell: (x) => (
        <span className="flex flex-col whitespace-normal">
          <span>
            <b className="t-d-label">{name(x.alertKey)}</b>
            {x.critical && (
              <span className="t-d-caption ml-2 text-status-error-text">{n.critical}</span>
            )}
          </span>
          <span className="t-d-caption text-muted">{n.alerts[x.alertKey]?.[1] ?? ''}</span>
        </span>
      ),
    },
    { id: 'inApp', header: n.columns.inApp, cell: box('inApp') },
    { id: 'email', header: n.columns.email, cell: box('email') },
  ];
  return (
    <div className="flex flex-col gap-4">
      <p className="t-d-body m-0 text-secondary">{n.intro}</p>
      <Table
        caption={n.caption}
        columns={columns}
        rows={rows}
        rowKey={(x) => x.alertKey}
        minWidth={640}
      />
      <span className="t-d-caption text-secondary">{n.note}</span>
      {save.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(save.error).body} />
      )}
      <div className="flex justify-end">
        <Button
          label={n.save}
          disabled={!changed}
          loading={save.isPending}
          onClick={() => {
            save.mutate(rows, {
              onSuccess: () => {
                onDone(n.done);
              },
            });
          }}
        />
      </div>
    </div>
  );
}

export function NotificationsTab({ onDone }: { onDone: (message: string) => void }) {
  const prefs = useQuery(preferencesQuery());
  if (prefs.isError)
    return (
      <ErrorScreen
        error={prefs.error}
        onRetry={() => void prefs.refetch()}
        onHome={() => void prefs.refetch()}
      />
    );
  if (prefs.isPending) return <SkeletonTable label={s.loading} rows={6} />;
  // Keyed by the saved rows, so a save starts the form again from what the API kept.
  return <PreferencesForm key={JSON.stringify(prefs.data)} saved={prefs.data} onDone={onDone} />;
}

// ---- QR codes ----------------------------------------------------------------------------------

export function QrTab({
  branchId,
  branchName,
  mayAdd,
  onDone,
}: {
  branchId: string;
  branchName: string;
  mayAdd: boolean;
  onDone: (message: string) => void;
}) {
  const q = s.qr;
  const codes = useQuery(qrCodesQuery(branchId));
  const add = useAddQrCode(branchId);
  const download = useDownloadSign(branchId);
  const [label, setLabel] = useState('');
  const [tried, setTried] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const bad = label.trim().length < 2 || label.trim().length > 60;
  const previewId = picked ?? codes.data?.[0]?.id ?? null;

  const columns: TableColumn<QrCode>[] = [
    { id: 'location', header: q.columns.location, cell: (x) => <b>{x.locationLabel}</b> },
    {
      id: 'code',
      header: q.columns.code,
      cell: (x) => <span className="t-d-caption font-mono">{x.code}</span>,
    },
    {
      id: 'scans',
      header: q.columns.scans,
      align: 'right',
      cell: (x) => <span className="tabular-nums">{x.scans7d.toLocaleString('en-NG')}</span>,
    },
    {
      id: 'printed',
      header: q.columns.printed,
      cell: (x) =>
        typeof x.lastPrintedAt === 'string'
          ? q.printed(watDate(x.lastPrintedAt), x.signsPrinted ?? 0)
          : q.notPrinted,
    },
    {
      id: 'actions',
      header: q.columns.actions,
      align: 'right',
      cell: (x) => (
        <span className="inline-flex justify-end gap-1">
          <Button
            variant="tertiary"
            size="sm"
            label={q.preview}
            aria-label={q.previewFor(x.locationLabel)}
            aria-pressed={x.id === previewId}
            onClick={() => {
              setPicked(x.id);
            }}
          />
          <Button
            variant="tertiary"
            size="sm"
            icon="download"
            label={q.download}
            aria-label={q.downloadFor(x.locationLabel)}
            loading={download.isPending && download.variables.id === x.id}
            onClick={() => {
              download.mutate(x, {
                onSuccess: () => {
                  onDone(q.downloaded(x.locationLabel));
                },
              });
            }}
          />
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <p className="t-d-body m-0 text-secondary">{q.intro(branchName)}</p>
      {codes.isError ? (
        <ErrorScreen
          error={codes.error}
          onRetry={() => void codes.refetch()}
          onHome={() => void codes.refetch()}
        />
      ) : codes.isPending ? (
        <SkeletonTable label={s.loading} rows={4} />
      ) : (
        <Table
          caption={q.caption}
          columns={columns}
          rows={codes.data}
          rowKey={(x) => x.id}
          minWidth={800}
          empty={<State art="inbox" title={q.empty.title} body={q.empty.body} />}
        />
      )}
      {download.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(download.error).body} />
      )}
      <div className="grid items-start gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
        {previewId !== null && <SignPreview qrCodeId={previewId} />}
        {mayAdd && (
          <form
            noValidate
            className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface p-5"
            onSubmit={(e) => {
              e.preventDefault();
              setTried(true);
              if (bad) return;
              add.mutate(label.trim(), {
                onSuccess: (created) => {
                  setLabel('');
                  setTried(false);
                  onDone(q.added(created.code));
                },
              });
            }}
          >
            <h2 className="t-d-h3 m-0">{q.add}</h2>
            <div className="flex flex-wrap items-start gap-3">
              <TextField
                className="min-w-0 flex-[1_1_240px]"
                label={q.location}
                hint={q.locationHint}
                maxLength={60}
                value={label}
                {...(tried && bad ? { error: q.locationError } : {})}
                onChange={(e) => {
                  setLabel(e.target.value);
                }}
              />
              <Button
                type="submit"
                className="mt-[26px]"
                label={q.addButton}
                loading={add.isPending}
              />
            </div>
            {add.error !== null && (
              <Feedback kind="alert" tone="error" title={describeError(add.error).body} />
            )}
          </form>
        )}
      </div>
    </div>
  );
}

/**
 * The printed sign drawn on screen (gap 37, SD-Settings · QR): the API gives what the PDF shows,
 * the store's name on its brand colour, the fixed words, and a standard black-on-white QR.
 */
function SignPreview({ qrCodeId }: { qrCodeId: string }) {
  const q = s.qr;
  const sign = useQuery(qrSignQuery(qrCodeId));
  if (sign.isError)
    return <Feedback kind="alert" tone="error" title={describeError(sign.error).body} />;
  if (sign.isPending) return <SkeletonTable label={q.previewTitle} rows={3} />;
  const x = sign.data;
  return (
    <section aria-label={q.previewTitle} className="flex flex-col gap-2">
      <h2 className="t-d-h3 m-0">{q.previewTitle}</h2>
      <figure
        aria-label={q.previewLabel(x.storeName, x.locationLabel)}
        className="m-0 flex aspect-[210/297] flex-col overflow-hidden rounded-md border border-subtle bg-surface shadow-sm"
      >
        <div
          className="px-4 py-3 text-center text-[18px] font-extrabold"
          style={{ background: x.primary, color: x.onPrimary }}
        >
          {x.storeName}
        </div>
        <div className="flex flex-1 flex-col items-center gap-2 px-4 py-3 text-center text-primary">
          <b className="text-[17px] leading-tight">{x.heading}</b>
          <span className="text-[12px] leading-snug text-secondary">{x.subheading}</span>
          <ExitQr value={x.url} label={q.qrLabel(x.code)} size={132} />
          <span className="text-[12px] font-semibold">
            {x.branchName} · {x.locationLabel}
          </span>
          <span className="font-mono text-[10px] text-muted">{x.code}</span>
          <span className="mt-auto text-[10px] text-muted">{x.footer}</span>
        </div>
      </figure>
      <span className="t-d-caption text-muted">{q.previewNote}</span>
    </section>
  );
}
