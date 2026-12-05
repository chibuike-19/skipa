// Users and roles (Admin-A10, SA-Users; 11.1): every store and Skipa user, newest first, with role,
// how they sign in (email code, or phone code for exit checkers: no passwords), last sign-in, live
// sessions and status. Search by name or email; filter by role (in the URL). Read only: stores
// invite and remove their own people on their dashboard.
//
// Not shown, for want of contract fields (progress log, gap 100): inviting a Skipa team member,
// counts for the canvas's tabs (all, Skipa team, active sessions), and ending someone's sessions.
import {
  Button,
  SelectField,
  SkeletonTable,
  State,
  StatusChip,
  Table,
  TextField,
  type TableColumn,
} from '@skipa/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useDeferredValue, useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import {
  isRole,
  isSkipaTeam,
  ROLES,
  signsInWith,
  USER_CHIP,
  usersQuery,
  type Role,
  type User,
} from '../../features/users/users.ts';
import { en } from '../../i18n/en.ts';
import { age, useMinute } from '../../lib/format.ts';

const t = en.users;

function Users() {
  const navigate = useNavigate();
  const { role } = Route.useSearch();
  const [typed, setTyped] = useState('');
  const q = useDeferredValue(typed.trim());
  const now = useMinute();
  const list = useInfiniteQuery(usersQuery({ q, role: role ?? null }));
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
      cell: (u) => u.activeSessions ?? 0,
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
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="t-d-h1 m-0">{t.title}</h1>
        <span className="t-d-body text-secondary">{t.sub}</span>
      </div>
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
            void navigate({
              to: '/users',
              search: isRole(next) ? { role: next } : {},
              replace: true,
            });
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
                    void navigate({ to: '/users', search: {}, replace: true });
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
      <span className="t-d-caption text-muted">{t.note}</span>
    </main>
  );
}

interface Search {
  role?: Role;
}

export const Route = createFileRoute('/_app/users')({
  validateSearch: (s: Record<string, unknown>): Search => (isRole(s.role) ? { role: s.role } : {}),
  component: Users,
});
