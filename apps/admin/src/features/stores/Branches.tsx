// A store's branches for the super admin (SA-Stores detail, gap 77): code, name, area and city,
// status, and Skipa's switch at each, with when and why it was switched off. A super admin switches
// one branch off (reason and "SWITCH OFF SKIPA", as for the whole platform) or back on (reason).
import {
  Button,
  ConfirmDialog,
  Feedback,
  SkeletonRows,
  StatusChip,
  Table,
  TextField,
  type TableColumn,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { watDayTime } from '../../lib/format.ts';
import { useBranchSwitch, useReason } from '../overview/emergency.tsx';
import { branchesQuery, type AdminBranch } from '../viewas/viewAs.ts';

const t = en.store.branches;
const e = en.emergency;

const STATUS = {
  onboarding: 'onboarding',
  live: 'live',
  paused: 'paused',
  ended: 'draft',
} as const;

function SwitchDialog({
  branch,
  onClose,
  onDone,
}: {
  branch: AdminBranch;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const turningOn = branch.skipaStatus === 'off';
  const reason = useReason(turningOn ? e.onReasons : t.offReasons, turningOn ? e.onReasons[0] : '');
  const [typed, setTyped] = useState('');
  const { mutation } = useBranchSwitch();
  const ready = reason.valid && (turningOn || typed.trim() === e.confirmation);
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      alert={!turningOn}
      glyph="power"
      tone={turningOn ? 'neutral' : 'error'}
      title={turningOn ? t.onTitle(branch.name) : t.offTitle(branch.name)}
      description={turningOn ? t.onBody : t.offBody}
      actions={
        <>
          <Button variant="tertiary" label={en.common.cancel} onClick={onClose} />
          <Button
            variant={turningOn ? 'primary' : 'destructive'}
            icon="power"
            label={turningOn ? t.switchOn : t.switchOff}
            disabled={!ready}
            loading={mutation.isPending}
            onClick={() => {
              mutation.mutate(
                {
                  branchId: branch.id,
                  enabled: turningOn,
                  reason: reason.text,
                  confirmation: turningOn ? '' : typed.trim(),
                },
                {
                  onSuccess: () => {
                    onDone(
                      turningOn ? e.done.branchOn(branch.name) : e.done.branchOff(branch.name),
                    );
                  },
                },
              );
            }}
          />
        </>
      }
    >
      {reason.fields}
      {!turningOn && (
        <TextField
          label={e.confirmLabel}
          required
          autoComplete="off"
          spellCheck={false}
          value={typed}
          onChange={(ev) => {
            setTyped(ev.target.value);
          }}
        />
      )}
      {mutation.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(mutation.error).body} />
      )}
    </ConfirmDialog>
  );
}

export function Branches({
  organisationId,
  canSwitch,
  onDone,
}: {
  organisationId: string;
  canSwitch: boolean;
  onDone: (message: string) => void;
}) {
  const list = useQuery(branchesQuery(organisationId));
  const [switching, setSwitching] = useState<AdminBranch | null>(null);
  if (list.isError)
    return <Feedback kind="alert" tone="error" title={describeError(list.error).body} />;
  if (list.data === undefined) return <SkeletonRows rows={2} label={t.loading} />;

  const columns: TableColumn<AdminBranch>[] = [
    {
      id: 'branch',
      header: t.columns.branch,
      cell: (b) => (
        <span className="flex flex-col">
          <b className="t-d-label">{b.name}</b>
          <span className="t-d-caption text-muted">
            {b.code} · {t.where(b.area, b.city)}
          </span>
        </span>
      ),
    },
    {
      id: 'status',
      header: t.columns.status,
      cell: (b) => (
        <StatusChip status={STATUS[b.status]} size="sm" label={en.stores.status[b.status]} />
      ),
    },
    {
      id: 'skipa',
      header: t.columns.skipa,
      cell: (b) =>
        b.skipaStatus === 'on' ? (
          <span className="font-semibold text-status-success-text">{t.on}</span>
        ) : (
          <span className="flex flex-col">
            <span className="font-semibold text-status-error-text">
              {b.switchedOffAt === null ? t.off : t.offSince(watDayTime(b.switchedOffAt))}
            </span>
            {b.switchedOffReason !== null && (
              <span className="t-d-caption max-w-[200px] whitespace-normal text-muted">
                {b.switchedOffReason}
              </span>
            )}
          </span>
        ),
    },
    ...(canSwitch
      ? [
          {
            id: 'action',
            header: t.columns.action,
            align: 'right' as const,
            cell: (b: AdminBranch) =>
              b.status === 'ended' ? null : (
                <Button
                  variant={b.skipaStatus === 'on' ? 'secondary' : 'primary'}
                  size="sm"
                  icon="power"
                  label={b.skipaStatus === 'on' ? t.switchOff : t.switchOn}
                  onClick={() => {
                    setSwitching(b);
                  }}
                />
              ),
          },
        ]
      : []),
  ];

  return (
    <>
      <Table
        caption={t.caption}
        columns={columns}
        rows={list.data}
        rowKey={(b) => b.id}
        rowTone={(b) => (b.skipaStatus === 'off' ? 'mismatch' : undefined)}
        minWidth={520}
        empty={<span className="t-d-body text-secondary">{t.none}</span>}
      />
      {switching !== null && (
        <SwitchDialog
          branch={switching}
          onClose={() => {
            setSwitching(null);
          }}
          onDone={(message) => {
            setSwitching(null);
            onDone(message);
          }}
        />
      )}
    </>
  );
}
