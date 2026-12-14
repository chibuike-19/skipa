// Stores (SA-Stores list, PRD 11.1): every store with its city, plan and fee, branches live and
// onboarding, POS, sync and its failures in the last 24 hours, 30-day sales, adoption and status.
// Search and status go to the API; plan and POS filter the list here (the API has no filter for
// them). Super admins add a store from here; support reads only.
import { hasPermission } from '@skipa/domain/rbac';
import { Button, SelectField, SkeletonTable, State, Table, TextField } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useDeferredValue, useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { AddStorePanel } from '../../features/stores/StoreForms.tsx';
import {
  storesQuery,
  syncState,
  type Organisation,
  type OrgStatus,
  type SyncState,
} from '../../features/stores/stores.ts';
import { StoreStatus } from '../../features/stores/StoreStatus.tsx';
import { en } from '../../i18n/en.ts';
import { calendarDate, naira, percentOfBps } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const t = en.stores;
const STATUSES: readonly OrgStatus[] = ['onboarding', 'pilot', 'live', 'paused', 'ended'];
const SYNC_TONE: Record<SyncState, string> = {
  live: 'text-status-success-text',
  failing: 'text-status-error-text',
  testing: 'text-muted',
  none: 'text-muted',
};

function fee(o: Organisation): string {
  if (o.plan === 'pilot')
    return o.pilotEndsOn === null || o.pilotEndsOn === undefined
      ? t.noFee
      : t.feeUntil(calendarDate(o.pilotEndsOn));
  return t.fee(percentOfBps(o.platformFeeBps));
}

function pos(o: Organisation): string {
  if (o.posConnector === null || o.posConnector === undefined) return t.noPos;
  const name = t.connectors[o.posConnector] ?? o.posConnector;
  return o.posMode === null || o.posMode === undefined ? name : `${name} · ${t.posMode[o.posMode]}`;
}

function Stores() {
  const staff = useStaff();
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const q = useDeferredValue(typed.trim());
  const [status, setStatus] = useState<OrgStatus | null>(null);
  const [plan, setPlan] = useState<'pilot' | 'paid' | null>(null);
  const [sync, setSync] = useState<SyncState | null>(null);
  const [adding, setAdding] = useState(false);
  const stores = useQuery(storesQuery({ q, status }));
  const canAdd = staff !== null && hasPermission(staff.role, 'admin.stores');
  const filtered = q !== '' || status !== null || plan !== null || sync !== null;

  const rows = (stores.data ?? []).filter(
    (o) => (plan === null || o.plan === plan) && (sync === null || syncState(o) === sync),
  );

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{t.title}</h1>
          <span className="t-d-body text-secondary">{t.sub}</span>
        </div>
        {canAdd && (
          <Button
            size="sm"
            icon="plus"
            label={t.add}
            onClick={() => {
              setAdding(true);
            }}
          />
        )}
      </div>

      <div className="sk-filters grid gap-3 md:grid-cols-[minmax(0,380px)_repeat(3,minmax(0,170px))]">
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
          label={t.filters.status}
          value={status ?? ''}
          onChange={(e) => {
            setStatus(e.target.value === '' ? null : (e.target.value as OrgStatus));
          }}
        >
          <option value="">{t.filters.all}</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {t.status[s]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t.filters.plan}
          value={plan ?? ''}
          onChange={(e) => {
            setPlan(
              e.target.value === 'pilot' || e.target.value === 'paid' ? e.target.value : null,
            );
          }}
        >
          <option value="">{t.filters.all}</option>
          <option value="pilot">{t.filters.plans.pilot}</option>
          <option value="paid">{t.filters.plans.paid}</option>
        </SelectField>
        <SelectField
          label={t.filters.pos}
          value={sync ?? ''}
          onChange={(e) => {
            setSync(e.target.value === '' ? null : (e.target.value as SyncState));
          }}
        >
          <option value="">{t.filters.all}</option>
          {(['live', 'failing', 'testing', 'none'] as const).map((s) => (
            <option key={s} value={s}>
              {t.filters.posStates[s]}
            </option>
          ))}
        </SelectField>
      </div>

      {stores.isError ? (
        <ErrorScreen
          error={stores.error}
          onRetry={() => void stores.refetch()}
          onHome={() => void navigate({ to: '/' })}
        />
      ) : stores.isPending ? (
        <SkeletonTable label={t.loading} rows={5} />
      ) : (
        <Table
          caption={t.caption}
          rows={rows}
          rowKey={(o) => o.id}
          minWidth={980}
          rowTone={(o) => (o.syncHealth === 'failing' ? 'mismatch' : undefined)}
          onRowClick={(o) => {
            void navigate({ to: '/stores/$organisationId', params: { organisationId: o.id } });
          }}
          footer={<span className="t-d-caption text-muted">{t.count(rows.length)}</span>}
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
                    setStatus(null);
                    setPlan(null);
                    setSync(null);
                  },
                }}
              />
            ) : (
              <State art="inbox" title={t.empty} body={t.emptyBody} />
            )
          }
          columns={[
            {
              id: 'store',
              header: t.columns.store,
              cell: (o) => (
                <span className="flex flex-col">
                  <b className="t-d-label">{o.name}</b>
                  <span className="t-d-caption text-muted">
                    {o.city === null || o.city === undefined
                      ? o.legalName
                      : t.where(o.city, o.branches ?? 0)}
                  </span>
                </span>
              ),
            },
            {
              id: 'plan',
              header: t.columns.plan,
              cell: (o) => (
                <span className="flex flex-col">
                  <span>{t.plan[o.plan]}</span>
                  <span className="t-d-caption text-muted">{fee(o)}</span>
                </span>
              ),
            },
            {
              id: 'branches',
              header: t.columns.branches,
              cell: (o) =>
                o.branchesLive === undefined
                  ? String(o.branches ?? 0)
                  : t.branchesLive(o.branchesLive, o.branchesOnboarding ?? 0),
            },
            { id: 'pos', header: t.columns.pos, cell: pos },
            {
              id: 'sync',
              header: t.columns.sync,
              cell: (o) => {
                const s = syncState(o);
                const failures = o.syncFailures24h ?? 0;
                return (
                  <span className="flex flex-col">
                    <span className={`font-semibold ${SYNC_TONE[s]}`}>
                      {t.filters.posStates[s]}
                    </span>
                    {s !== 'none' && o.syncFailures24h !== undefined && (
                      <span
                        className={`t-d-caption ${failures > 0 ? 'text-status-error-text' : 'text-muted'}`}
                      >
                        {t.failures(failures)}
                      </span>
                    )}
                  </span>
                );
              },
            },
            {
              id: 'sales',
              header: t.columns.sales,
              align: 'right',
              cell: (o) => <b>{o.sales30dKobo === undefined ? t.none : naira(o.sales30dKobo)}</b>,
            },
            {
              id: 'adoption',
              header: t.columns.adoption,
              align: 'right',
              cell: (o) =>
                o.adoptionPct === null || o.adoptionPct === undefined
                  ? t.none
                  : t.adoption(o.adoptionPct.toLocaleString('en-NG', { maximumFractionDigits: 1 })),
            },
            {
              id: 'status',
              header: t.columns.status,
              cell: (o) => <StoreStatus status={o.status} />,
            },
          ]}
        />
      )}

      {adding && (
        <AddStorePanel
          onClose={() => {
            setAdding(false);
          }}
          onCreated={(store) => {
            setAdding(false);
            void navigate({ to: '/onboarding', search: { store: store.id, added: true } });
          }}
        />
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/stores/')({ component: Stores });
