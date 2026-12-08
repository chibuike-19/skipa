// Staff and roles (Store-B12, SD-Staff, RB-01, RB-03, RB-04): who can use the dashboard and exit
// mode, and where. Add a team member by email (AD-04: exit checkers too), resend or cancel an
// invite, edit someone's role and branches, suspend or restore them, remove them, and see where
// they're signed in and sign one device out (the Sessions count opens the list). Each change is
// logged with a reason (optional for removing, cancelling and signing a device out) and changing
// access signs the person out at once. Nobody changes their own access.
//
// The canvas's "Active sessions" tab is the per-person list here: the contract lists one person's
// sessions at a time. The canvas's phone invites predate AD-04: everyone is invited by email.
import {
  Button,
  Feedback,
  SkeletonTable,
  State,
  StatusChip,
  Table,
  type Status,
  type TableColumn,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { useMinute } from '../../features/shell/clock.ts';
import { useFlash } from '../../features/shell/flash.ts';
import {
  EditPanel,
  EndDialog,
  fieldError,
  InvitePanel,
  RestoreDialog,
  SessionsPanel,
  SuspendDialog,
} from '../../features/staff/StaffPanels.tsx';
import {
  mayManage,
  rolesFor,
  staffQuery,
  surfaceOf,
  useStaffAction,
  type StaffMember,
} from '../../features/staff/staff.ts';
import { en } from '../../i18n/en.ts';
import { watWhen } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const s = en.staff;

const CHIP: Record<StaffMember['status'], Status> = {
  active: 'approved',
  pending: 'invited',
  suspended: 'suspended',
  removed: 'declined',
};

type Open =
  | { kind: 'invite' }
  | {
      kind: 'edit' | 'suspend' | 'restore' | 'remove' | 'cancel' | 'sessions';
      member: StaffMember;
    };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => w !== '')
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

function StaffPage() {
  const staff = useStaff();
  const scope = useBranchScope();
  const now = useMinute();
  const team = useQuery(staffQuery());
  const [open, setOpen] = useState<Open | null>(null);
  const [done, setDone] = useFlash();
  // Resending an invite happens from the row, with no dialog.
  const action = useStaffAction();

  if (staff === null) return null;
  const roles = rolesFor(staff.role);
  const where = scope.branchId === null ? en.live.allBranches(scope.branches.length) : scope.name;
  const branchName = (id: string) => scope.branches.find((b) => b.id === id)?.name ?? null;
  // In one branch's view: the people who work there, and head office (every branch).
  const rows = (team.data ?? []).filter(
    (m) =>
      m.status !== 'removed' &&
      (scope.branchId === null ||
        m.role === 'head_office_admin' ||
        m.branchIds.includes(scope.branchId)),
  );
  const close = () => {
    setOpen(null);
  };
  const finish = (message: string) => () => {
    setOpen(null);
    setDone(message);
  };

  const branchesCell = (m: StaffMember) => {
    if (m.role === 'head_office_admin') return s.allBranches;
    const names = m.branchIds.map(branchName).filter((n): n is string => n !== null);
    const hidden = m.branchIds.length - names.length;
    return [...names, ...(hidden > 0 ? [s.moreBranches(hidden)] : [])].join(', ');
  };

  const lastActive = (m: StaffMember) => {
    if (m.status === 'pending')
      return m.invitedAt === null || m.invitedAt === undefined
        ? s.never
        : s.invitedOn(watWhen(m.invitedAt, now));
    return m.lastSignInAt === null || m.lastSignInAt === undefined
      ? s.never
      : watWhen(m.lastSignInAt, now);
  };

  const actions = (m: StaffMember) => {
    if (m.id === staff.id) return <span className="t-d-caption text-muted">{s.you}</span>;
    if (!mayManage(staff, m)) return null;
    const btn = (label: string, onClick: () => void, loading = false) => (
      <Button
        key={label}
        variant="tertiary"
        size="sm"
        label={label}
        loading={loading}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
      />
    );
    const a = s.actions;
    const items =
      m.status === 'pending'
        ? [
            btn(
              a.resend,
              () => {
                action.mutate(
                  { kind: 'resend', userId: m.id },
                  {
                    onSuccess: () => {
                      setDone(s.done.resent(m.name));
                    },
                  },
                );
              },
              action.isPending && action.variables.userId === m.id,
            ),
            btn(a.cancel, () => {
              setOpen({ kind: 'cancel', member: m });
            }),
          ]
        : m.status === 'suspended'
          ? [
              btn(a.restore, () => {
                setOpen({ kind: 'restore', member: m });
              }),
              btn(a.edit, () => {
                setOpen({ kind: 'edit', member: m });
              }),
            ]
          : [
              btn(a.edit, () => {
                setOpen({ kind: 'edit', member: m });
              }),
              btn(a.suspend, () => {
                setOpen({ kind: 'suspend', member: m });
              }),
            ];
    return <span className="inline-flex justify-end gap-1">{items}</span>;
  };

  const columns: TableColumn<StaffMember>[] = [
    {
      id: 'name',
      header: s.columns.name,
      cell: (m) => (
        <span className="flex items-center gap-[10px]">
          <span
            aria-hidden
            className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-(--indigo-100) text-[12px] font-bold text-(--indigo-700)"
          >
            {initials(m.name)}
          </span>
          <span className="flex min-w-0 flex-col">
            <b className="t-d-label">{m.name}</b>
            <span className="t-d-caption text-secondary">{m.email}</span>
          </span>
        </span>
      ),
    },
    { id: 'role', header: s.columns.role, cell: (m) => s.roles[m.role] },
    { id: 'branches', header: s.columns.branches, cell: branchesCell },
    { id: 'uses', header: s.columns.uses, cell: (m) => s.surfaces[surfaceOf(m.role)] },
    { id: 'last', header: s.columns.lastActive, cell: lastActive },
    {
      id: 'sessions',
      header: s.columns.sessions,
      align: 'right',
      cell: (m) => {
        const n = m.activeSessions ?? 0;
        if (n === 0 || m.id === staff.id || !mayManage(staff, m)) return String(n);
        return (
          <button
            type="button"
            aria-label={s.sessions.open(n, m.name)}
            className="cursor-pointer border-0 bg-transparent p-0 text-link tabular-nums underline underline-offset-3"
            onClick={(e) => {
              e.stopPropagation();
              setOpen({ kind: 'sessions', member: m });
            }}
          >
            {n}
          </button>
        );
      },
    },
    {
      id: 'status',
      header: s.columns.status,
      cell: (m) => <StatusChip status={CHIP[m.status]} size="sm" label={s.status[m.status]} />,
    },
    { id: 'actions', header: s.columns.actions, align: 'right', cell: actions },
  ];

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{s.title}</h1>
          <span className="t-d-body text-secondary">{s.sub(where)}</span>
        </div>
        {roles.length > 0 && (
          <Button
            size="sm"
            icon="plus"
            label={s.add}
            onClick={() => {
              setOpen({ kind: 'invite' });
            }}
          />
        )}
      </div>
      {done !== null && <Feedback kind="toast" tone="success" title={done} />}
      {action.error !== null && (
        <Feedback
          kind="alert"
          tone="error"
          title={
            fieldError(action.error)?.reason === 'no_pending_invite'
              ? s.noPendingInvite
              : describeError(action.error).body
          }
        />
      )}
      {team.isError ? (
        <ErrorScreen
          error={team.error}
          onRetry={() => void team.refetch()}
          onHome={() => void team.refetch()}
        />
      ) : team.isPending ? (
        <SkeletonTable label={s.loading} rows={6} />
      ) : (
        <Table
          caption={s.caption}
          columns={columns}
          rows={rows}
          rowKey={(m) => m.id}
          minWidth={1040}
          empty={<State art="inbox" title={s.empty.title} body={s.empty.body} />}
        />
      )}
      <span className="t-d-caption text-muted">{s.note}</span>

      {open?.kind === 'invite' && (
        <InvitePanel
          roles={roles}
          branches={scope.branches}
          defaultBranch={scope.branchId}
          onClose={close}
          onDone={(m) => {
            finish(s.done.invited(m.email))();
          }}
        />
      )}
      {open?.kind === 'edit' && (
        <EditPanel
          member={open.member}
          roles={roles}
          branches={scope.branches}
          onClose={close}
          onDone={finish(s.done.saved(open.member.name))}
          onRemove={() => {
            setOpen({ kind: 'remove', member: open.member });
          }}
        />
      )}
      {open?.kind === 'suspend' && (
        <SuspendDialog
          member={open.member}
          onClose={close}
          onDone={finish(s.done.suspended(open.member.name))}
        />
      )}
      {open?.kind === 'restore' && (
        <RestoreDialog
          member={open.member}
          onClose={close}
          onDone={finish(s.done.restored(open.member.name))}
        />
      )}
      {open?.kind === 'sessions' && (
        <SessionsPanel
          member={open.member}
          now={now}
          onClose={close}
          onDone={(message) => {
            setDone(message);
          }}
        />
      )}
      {(open?.kind === 'remove' || open?.kind === 'cancel') && (
        <EndDialog
          member={open.member}
          kind={open.kind}
          onClose={close}
          onDone={finish(
            open.kind === 'remove'
              ? s.done.removed(open.member.name)
              : s.done.cancelled(open.member.name),
          )}
        />
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/staff')({
  component: StaffPage,
});
