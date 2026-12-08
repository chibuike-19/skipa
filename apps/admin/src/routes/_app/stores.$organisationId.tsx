// A store (SA-Stores detail, PRD 11.1): its status, plan and fee, Paystack subaccount, POS
// connection and headline figures, and the changes a super admin makes to it: edit (name, status,
// fee, with a reason), change plan, set up Paystack, add a branch. Support reads only.
//
// Not shown, for want of contract fields (progress log, gaps 77–79): the branch list (with each
// branch's sync and switch), loss against baseline, shopper rating, the agreement, payout bank and
// head office contact. "View as store" opens /view-as/:id (SA-ViewAs, super admin only).
import { ApiError } from '@skipa/api-client';
import { hasPermission } from '@skipa/domain/rbac';
import { Breadcrumbs, Button, Feedback, SkeletonRows, State, type RenderLink } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import {
  BranchPanel,
  EditStorePanel,
  PaystackPanel,
  PlanPanel,
} from '../../features/stores/StoreForms.tsx';
import { storeQuery, syncState, type Organisation } from '../../features/stores/stores.ts';
import { StoreStatus } from '../../features/stores/StoreStatus.tsx';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { calendarDate, naira, percentOfBps } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const t = en.store;

const link: RenderLink = ({ href, children, ...rest }) => (
  <Link to={href} {...rest}>
    {children}
  </Link>
);

function Stat({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  tone?: 'bad' | 'good';
}) {
  return (
    <div
      className={`flex flex-col gap-[2px] rounded-lg border bg-surface px-[18px] py-[14px] ${tone === 'bad' ? 'border-status-error' : 'border-subtle'}`}
    >
      <span className="t-d-label text-secondary">{label}</span>
      <span className={`t-d-kpi ${tone === 'bad' ? 'text-status-error-text' : ''}`}>{value}</span>
      <span
        className={`t-d-caption ${tone === 'bad' ? 'text-status-error-text' : tone === 'good' ? 'text-status-success-text' : 'text-muted'}`}
      >
        {note}
      </span>
    </div>
  );
}

function Card({
  title,
  rows,
  action,
}: {
  title: string;
  rows: [string, ReactNode][];
  action?: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-[18px]"
    >
      <h2 className="t-d-h3 m-0">{title}</h2>
      <dl className="t-d-body m-0 grid grid-cols-[116px_minmax(0,1fr)] gap-x-3 gap-y-2">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="m-0 font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      {action}
    </section>
  );
}

type Panel = 'edit' | 'plan' | 'paystack' | 'branch' | null;

function StorePage({ store }: { store: Organisation }) {
  const staff = useStaff();
  const navigate = useNavigate();
  const [panel, setPanel] = useState<Panel>(null);
  const [message, show] = useFlash();
  const canEdit = staff !== null && hasPermission(staff.role, 'admin.stores');
  const canBill = staff !== null && hasPermission(staff.role, 'admin.billing');
  const canViewAs = staff !== null && hasPermission(staff.role, 'admin.view_as');
  const sync = syncState(store);
  const pct = percentOfBps(store.platformFeeBps);
  const done = (text: string) => () => {
    setPanel(null);
    show(text);
  };

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <Breadcrumbs
        renderLink={link}
        items={[{ label: t.crumb, href: '/stores' }, { label: store.name }]}
      />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-[10px]">
            <h1 className="t-d-h1 m-0">{store.name}</h1>
            <StoreStatus status={store.status} size="md" />
          </div>
          <span className="t-d-body text-secondary">
            {t.sub(store.legalName ?? store.name, en.stores.plan[store.plan])}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {store.status === 'onboarding' && (
            <Link
              to="/onboarding"
              search={{ store: store.id }}
              className="t-d-label self-center text-link underline-offset-3"
            >
              {t.onboarding}
            </Link>
          )}
          {canViewAs && (
            <Button
              variant="secondary"
              size="sm"
              icon="eye"
              label={t.viewAs}
              onClick={() => {
                void navigate({
                  to: '/view-as/$organisationId',
                  params: { organisationId: store.id },
                });
              }}
            />
          )}
          {canBill && store.status !== 'ended' && (
            <Button
              variant="secondary"
              size="sm"
              icon="card"
              label={t.changePlan}
              onClick={() => {
                setPanel('plan');
              }}
            />
          )}
          {canEdit && store.status !== 'ended' && (
            <Button
              size="sm"
              icon="edit"
              label={t.edit}
              onClick={() => {
                setPanel('edit');
              }}
            />
          )}
        </div>
      </div>

      {message !== null && <Feedback kind="toast" tone="success" title={message} />}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat
          label={t.stats.sales}
          value={store.sales30dKobo === undefined ? en.stores.none : naira(store.sales30dKobo)}
          note={t.stats.salesNote}
        />
        <Stat
          label={t.stats.adoption}
          value={
            store.adoptionPct === null || store.adoptionPct === undefined
              ? en.stores.none
              : en.stores.adoption(
                  store.adoptionPct.toLocaleString('en-NG', { maximumFractionDigits: 1 }),
                )
          }
          note={
            store.adoptionPct === null || store.adoptionPct === undefined
              ? t.stats.adoptionNone
              : t.stats.adoptionNote
          }
        />
        <Stat
          label={t.stats.branches}
          value={String(store.branches ?? 0)}
          note={t.stats.branchesNote(store.branches ?? 0)}
        />
        <Stat
          label={t.stats.sync}
          value={en.stores.filters.posStates[sync]}
          note={t.stats.syncNote[sync]}
          {...(sync === 'failing'
            ? { tone: 'bad' as const }
            : sync === 'live'
              ? { tone: 'good' as const }
              : {})}
        />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-labelledby="branches-title" className="flex flex-col gap-[10px]">
          <div className="flex items-center justify-between gap-3">
            <h2 id="branches-title" className="t-d-h3 m-0">
              {t.branches.title}
            </h2>
            {canEdit && store.status !== 'ended' && (
              <Button
                variant="secondary"
                size="sm"
                icon="plus"
                label={t.branches.add}
                onClick={() => {
                  setPanel('branch');
                }}
              />
            )}
          </div>
          <div className="flex flex-col gap-1 rounded-lg border border-subtle bg-surface px-5 py-4">
            <b className="t-d-label">{t.branches.count(store.branches ?? 0)}</b>
            <span className="t-d-caption text-secondary">{t.branches.note}</span>
          </div>
        </section>

        <aside className="flex flex-col gap-4">
          <Card
            title={t.planCard.title}
            rows={[
              [t.planCard.plan, en.stores.plan[store.plan]],
              ...(store.plan === 'pilot' && typeof store.pilotEndsOn === 'string'
                ? [[t.planCard.pilotEnds, calendarDate(store.pilotEndsOn)] as [string, string]]
                : []),
              [t.planCard.fee, store.plan === 'pilot' ? en.stores.noFee : t.planCard.feeValue(pct)],
              [t.planCard.paystack, store.paystackSubaccountCode ?? t.planCard.notSetUp],
            ]}
            action={
              canBill &&
              (store.paystackSubaccountCode === null ||
                store.paystackSubaccountCode === undefined) &&
              store.status !== 'ended' ? (
                <Button
                  variant="secondary"
                  size="sm"
                  label={t.planCard.setUp}
                  onClick={() => {
                    setPanel('paystack');
                  }}
                />
              ) : undefined
            }
          />
          <Card
            title={t.posCard.title}
            rows={
              store.posConnector === null || store.posConnector === undefined
                ? [[t.posCard.system, t.posCard.none]]
                : [
                    [
                      t.posCard.system,
                      en.stores.connectors[store.posConnector] ?? store.posConnector,
                    ],
                    ...(store.posMode === null || store.posMode === undefined
                      ? []
                      : [[t.posCard.mode, t.posCard.modes[store.posMode]] as [string, string]]),
                    [t.posCard.sync, en.stores.filters.posStates[sync]],
                  ]
            }
          />
        </aside>
      </div>

      {panel === 'edit' && (
        <EditStorePanel
          store={store}
          onClose={() => {
            setPanel(null);
          }}
          onDone={done(t.done.edited)}
        />
      )}
      {panel === 'plan' && (
        <PlanPanel
          store={store}
          onClose={() => {
            setPanel(null);
          }}
          onDone={done(t.done.plan)}
        />
      )}
      {panel === 'paystack' && (
        <PaystackPanel
          store={store}
          onClose={() => {
            setPanel(null);
          }}
          onDone={done(t.done.paystack)}
        />
      )}
      {panel === 'branch' && (
        <BranchPanel
          store={store}
          onClose={() => {
            setPanel(null);
          }}
          onDone={(name) => {
            done(t.done.branch(name))();
          }}
        />
      )}
    </main>
  );
}

function Store() {
  const { organisationId } = Route.useParams();
  const navigate = useNavigate();
  const store = useQuery(storeQuery(organisationId));
  if (store.isPending)
    return (
      <main className="px-6 py-5 xl:px-10 xl:py-7">
        <SkeletonRows rows={6} label={t.loading} />
      </main>
    );
  if (store.isError) {
    const missing = store.error instanceof ApiError && store.error.code === 'SYS-404';
    return (
      <main className="px-6 py-5 xl:px-10 xl:py-7">
        {missing ? (
          <State
            art="inbox"
            title={t.notFound}
            body={t.notFoundBody}
            action={{
              label: t.back,
              onClick: () => void navigate({ to: '/stores' }),
            }}
          />
        ) : (
          <ErrorScreen
            error={store.error}
            onRetry={() => void store.refetch()}
            onHome={() => void navigate({ to: '/' })}
          />
        )}
      </main>
    );
  }
  return <StorePage store={store.data} />;
}

export const Route = createFileRoute('/_app/stores/$organisationId')({ component: Store });
