// Switch-off (SD-03), notifications (NT-04) and QR codes and signs (SD-08, BR-01).
import {
  Button,
  Checkbox,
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
  const off = known?.skipaStatus === 'off';
  const t = s.switchOff;
  const body = off
    ? known.off === undefined
      ? t.offPlain
      : t.off(known.off.by, watTime(known.off.at), known.off.reason)
    : live.data === undefined
      ? t.onPlain
      : t.on(live.data.shoppersInStore, live.data.paymentsConfirming);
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
  const box = (channel: 'inApp' | 'email') => (x: Preference) => (
    <Checkbox
      label={<span className="sr-only">{n.channelFor(n.columns[channel], name(x.alertKey))}</span>}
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
  const bad = label.trim().length < 2 || label.trim().length > 60;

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
          minWidth={720}
          empty={<State art="inbox" title={q.empty.title} body={q.empty.body} />}
        />
      )}
      {download.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(download.error).body} />
      )}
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
              className="min-w-[280px] flex-1"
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
  );
}
