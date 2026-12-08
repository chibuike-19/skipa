// Users and roles (Admin-A10, SA-Users; 11.1): every store and Skipa user, newest first, with role,
// how they sign in (email code, or phone code for exit checkers: no passwords), last sign-in, live
// sessions and status. Tabs (all, Skipa team, signed in now) with their counts, search by name or
// email and role are in the URL. A super admin (`admin.users`) invites a Skipa team member and
// ends someone else's sessions with a reason, both audited. Stores invite and remove their own
// people on their dashboard.
import { hasPermission } from '@skipa/domain/rbac';
import {
  Button,
  Feedback,
  SelectField,
  SkeletonTable,
  State,
  StatusChip,
  Table,
  Tabs,
  TextField,
  type TableColumn,
} from '@skipa/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useDeferredValue, useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { EndSessionsDialog, InvitePanel } from '../../features/users/Dialogs.tsx';
import {
  isRole,
  isSkipaTeam,
  isUserTab,
  ROLES,
  signsInWith,
  USER_CHIP,
  USER_TABS,
  userSummaryQuery,
  usersQuery,
  type Role,
  type User,
  type UserTab,
} from '../../features/users/users.ts';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { age, useMinute } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const t = en.users;

function Users() {
  const navigate = useNavigate();
  const { role, tab = 'all' } = Route.useSearch();
  const [typed, setTyped] = useState('');
  const q = useDeferredValue(typed.trim());
  const now = useMinute();
  const staff = useStaff();
  const canManage = staff !== null && hasPermission(staff.role, 'admin.users');
  const list = useInfiniteQuery(usersQuery({ q, role: role ?? null, tab }));
  const summary = useQuery(userSummaryQuery);
  const [inviting, setInviting] = useState(false);
  const [ending, setEnding] = useState<User | null>(null);
  const [flash, show] = useFlash();
  const counts: Record<UserTab, number> | null =
    summary.data === undefined
      ? null
      : {
          all: summary.data.all,
          skipa_team: summary.data.skipaTeam,
          live_sessions: summary.data.liveSessions,
        };
  const go = (next: { role?: Role | undefined; tab?: UserTab }) => {
    const nextRole = 'role' in next ? next.role : role;
    const nextTab = next.tab ?? tab;
    void navigate({
      to: '/users',
      search: {
        ...(nextRole === undefined ? {} : { role: nextRole }),
        ...(nextTab === 'all' ? {} : { tab: nextTab }),
      },
      replace: true,
    });
  };
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  const filtered = q !== '' || role !== undefined;

  const columns: TableColumn<User>[] = [
    {
      id: 'name',
      header: t.columns.name,
      cell: (u) => (
        <span className="flex flex-col">
          <b className="t-d-label">{u.name}</b>
          <span className="t-d-caption text-muted">{u.email}</span>
        </span>
      ),
    },
    {
      id: 'organisation',
      header: t.columns.organisation,
      cell: (u) =>
        isSkipaTeam(u) ? (
          <span className="font-semibold">{t.skipa}</span>
        ) : (
          (u.organisationName ?? '—')
        ),
    },
    { id: 'role', header: t.columns.role, cell: (u) => en.roles[u.role] },
    { id: 'signIn', header: t.columns.signIn, cell: (u) => t.signIn[signsInWith(u)] },
    {
      id: 'last',
      header: t.columns.last,
      cell: (u) =>
        typeof u.lastSignInAt === 'string' ? (
          en.monitoring.ago(age(u.lastSignInAt, now))
        ) : (
          <span className="text-muted">{t.never}</span>
        ),
    },
    {
      id: 'sessions',
      header: t.columns.sessions,
      align: 'right',
      cell: (u) => {
        const n = u.activeSessions ?? 0;
        return canManage && n > 0 && u.id !== staff.id ? (
          <span className="inline-flex items-center gap-3">
            <span>{n}</span>
            <Button
              variant="tertiary"
              size="sm"
              label={t.end}
              aria-label={t.endLabel(u.name)}
              onClick={() => {
                setEnding(u);
              }}
            />
          </span>
        ) : (
          n
        );
      },
    },
    {
      id: 'status',
      header: t.columns.status,
      cell: (u) => {
        const chip = USER_CHIP[u.status];
        return chip === undefined ? (
          <span>{u.status}</span>
        ) : (
          <StatusChip status={chip} label={t.status[chip]} size="sm" />
        );
      },
    },
  ];

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{t.title}</h1>
          <span className="t-d-body text-secondary">{t.sub}</span>
        </div>
        {canManage && (
          <Button
            size="sm"
            icon="plus"
            label={t.invite}
            onClick={() => {
              setInviting(true);
            }}
          />
        )}
      </div>
      {flash !== null && <Feedback kind="toast" tone="success" title={flash} />}
      <Tabs
        label={t.tabsLabel}
        items={USER_TABS.map((value) => ({
          value,
          label: t.tabs[value],
          ...(counts === null ? {} : { count: counts[value] }),
        }))}
        value={tab}
        onValueChange={(next) => {
          if (isUserTab(next)) go({ tab: next });
        }}
      >
        <div className="flex flex-col gap-4 pt-4">
          {summary.data !== undefined && (
            <span className="t-d-caption text-muted">
              {t.summary(summary.data.pending, summary.data.suspended)}
            </span>
          )}
          <div className="grid gap-3 md:grid-cols-[minmax(0,380px)_minmax(0,220px)]">
            <TextField
              kind="search"
              label={t.search}
              placeholder={t.searchPlaceholder}
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
              }}
            />
            <SelectField
              label={t.role}
              value={role ?? ''}
              onChange={(e) => {
                const next = e.target.value;
                go({ role: isRole(next) ? next : undefined });
              }}
            >
              <option value="">{t.allRoles}</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {en.roles[r]}
                </option>
              ))}
            </SelectField>
          </div>
          {list.isError ? (
            <ErrorScreen
              error={list.error}
              onRetry={() => void list.refetch()}
              onHome={() => void navigate({ to: '/' })}
            />
          ) : list.isPending ? (
            <SkeletonTable label={t.loading} rows={6} />
          ) : (
            <Table
              caption={t.caption}
              rows={rows}
              rowKey={(u) => u.id}
              minWidth={960}
              rowTone={(u) => (isSkipaTeam(u) ? 'new' : undefined)}
              footer={
                <div className="flex items-center justify-between gap-3">
                  <span className="t-d-caption text-muted">{t.shown(rows.length)}</span>
                  {list.hasNextPage && (
                    <Button
                      variant="secondary"
                      size="sm"
                      label={t.more}
                      loading={list.isFetchingNextPage}
                      onClick={() => void list.fetchNextPage()}
                    />
                  )}
                </div>
              }
              empty={
                filtered ? (
                  <State
                    art="inbox"
                    title={t.noMatch}
                    body={t.noMatchBody}
                    action={{
                      label: t.clear,
                      variant: 'secondary',
                      onClick: () => {
                        setTyped('');
                        go({ role: undefined });
                      },
                    }}
                  />
                ) : (
                  <State art="inbox" title={t.empty} body={t.emptyBody} />
                )
              }
              columns={columns}
            />
          )}
        </div>
      </Tabs>
      <span className="t-d-caption text-muted">{t.note}</span>
      {inviting && (
        <InvitePanel
          onClose={() => {
            setInviting(false);
          }}
          onDone={(m) => {
            setInviting(false);
            show(m);
          }}
        />
      )}
      {ending !== null && (
        <EndSessionsDialog
          user={ending}
          onClose={() => {
            setEnding(null);
          }}
          onDone={(m) => {
            setEnding(null);
            show(m);
          }}
        />
      )}
    </main>
  );
}

interface Search {
  role?: Role;
  tab?: UserTab;
}

export const Route = createFileRoute('/_app/users')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(isRole(s.role) ? { role: s.role } : {}),
    ...(isUserTab(s.tab) && s.tab !== 'all' ? { tab: s.tab } : {}),
  }),
  component: Users,
});
