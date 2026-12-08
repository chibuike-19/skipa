// A shopper (SA-Shoppers detail, RB-05): visits, total spent, stars, open refunds and devices for any
// admin; masked until this admin gives a reason, then for 30 minutes the name, number and email, the
// stores used (stars and consent at each) and the orders across them, with a banner saying so
// (gap 84). Super admins suspend an abusive account. "Export data (logged)" isn't built yet.
import { ApiError } from '@skipa/api-client';
import { hasPermission } from '@skipa/domain/rbac';
import {
  Breadcrumbs,
  Button,
  Feedback,
  Icon,
  SkeletonRows,
  State,
  StatusChip,
  Table,
  type RenderLink,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import { GateDialog, SuspendDialog } from '../../features/shoppers/Dialogs.tsx';
import { useGrant } from '../../features/shoppers/grants.ts';
import {
  shopperOrdersQuery,
  shopperQuery,
  type ShopperAdmin,
} from '../../features/shoppers/shoppers.ts';
import { STATUS_CHIP } from '../../features/transactions/transactions.ts';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { naira, phone, watDate, watDayTime, watTime } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';
import { ShopperStatus } from './shoppers.index.tsx';

const t = en.shopper;

const link: RenderLink = ({ href, children, ...rest }) => (
  <Link to={href} {...rest}>
    {children}
  </Link>
);

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex flex-col gap-[2px] rounded-lg border border-subtle bg-surface px-[18px] py-[14px]">
      <span className="t-d-label text-secondary">{label}</span>
      <span className="t-d-kpi">{value}</span>
      <span className="t-d-caption text-muted">{note}</span>
    </div>
  );
}

function Side({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-[18px]"
    >
      <h2 className="t-d-h3 m-0">{title}</h2>
      {children}
    </section>
  );
}

/** The shopper's orders at every store: read with the grant, so only while the details are open. */
function Orders({ shopperId }: { shopperId: string }) {
  const navigate = useNavigate();
  const orders = useQuery(shopperOrdersQuery(shopperId));
  const o = t.orders;
  if (orders.isError)
    return <Feedback kind="alert" tone="error" title={describeError(orders.error).body} />;
  if (orders.data === undefined) return <SkeletonRows rows={3} label={o.loading} />;
  return (
    <Table
      caption={o.caption}
      rows={orders.data.data}
      rowKey={(r) => r.id}
      minWidth={560}
      onRowClick={(r) => {
        if (r.orderId !== undefined)
          void navigate({ to: '/transactions/$orderId', params: { orderId: r.orderId } });
      }}
      empty={<span className="t-d-body text-secondary">{o.none}</span>}
      columns={[
        {
          id: 'receipt',
          header: o.columns.receipt,
          cell: (r) => <span className="t-ref text-[13px]">{r.receiptNumber}</span>,
        },
        { id: 'store', header: o.columns.store, cell: (r) => `${r.storeName} ${r.branchName}` },
        { id: 'when', header: o.columns.when, cell: (r) => watDayTime(r.issuedAt) },
        {
          id: 'amount',
          header: o.columns.amount,
          align: 'right',
          cell: (r) => <b>{naira(r.totalKobo)}</b>,
        },
        {
          id: 'state',
          header: o.columns.state,
          cell: (r) => <StatusChip status={STATUS_CHIP[r.status]} size="sm" />,
        },
      ]}
    />
  );
}

function ShopperPage({ shopper, shopperId }: { shopper: ShopperAdmin; shopperId: string }) {
  const staff = useStaff();
  const grant = useGrant(shopperId);
  const [dialog, setDialog] = useState<'gate' | 'suspend' | null>(null);
  const [message, show] = useFlash();
  const canSuspend = staff !== null && hasPermission(staff.role, 'admin.users');
  const open = grant !== undefined && typeof shopper.phone === 'string';
  const joined = shopper.createdAt === undefined ? '—' : watDate(shopper.createdAt);
  // Which stores, and what they know, comes only with the grant (null without).
  const stores = open ? (shopper.stores ?? []) : [];

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <Breadcrumbs
        renderLink={link}
        items={[
          { label: t.crumb, href: '/shoppers' },
          { label: shopper.name ?? shopper.phoneMasked },
        ]}
      />
      {open ? (
        <div
          role="status"
          className="flex items-center gap-[10px] rounded-md border border-(--ochre-500) bg-(--ochre-50) px-4 py-[10px]"
        >
          <Icon glyph="eye" size={18} />
          <span className="t-d-body">{t.openBanner(grant.reason, watTime(grant.expiresAt))}</span>
        </div>
      ) : (
        <Feedback
          kind="alert"
          tone="info"
          title={t.masked}
          body={t.maskedBody}
          action={{
            label: t.openDetails,
            onClick: () => {
              setDialog('gate');
            },
          }}
        />
      )}
      {message !== null && <Feedback kind="toast" tone="success" title={message} />}
      {shopper.status === 'suspended' && (
        <Feedback kind="alert" tone="warning" title={t.suspended} />
      )}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-3">
            <h1 className="t-d-h1 m-0">{shopper.name ?? '—'}</h1>
            <ShopperStatus status={shopper.status} />
          </div>
          <span className="t-d-body text-secondary">
            {t.sub(
              typeof shopper.phone === 'string' ? phone(shopper.phone) : shopper.phoneMasked,
              joined,
            )}
            {open && typeof shopper.email === 'string' ? ` · ${shopper.email}` : ''}
            {typeof shopper.privacyNoticeVersion === 'string'
              ? ` · ${t.notice(shopper.privacyNoticeVersion)}`
              : ''}
          </span>
        </div>
        {canSuspend && shopper.status === 'active' && (
          <Button
            variant="secondary"
            size="sm"
            icon="lock"
            label={t.suspend}
            onClick={() => {
              setDialog('suspend');
            }}
          />
        )}
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat
          label={t.stats.receipts}
          value={String(shopper.receipts)}
          note={t.stats.receiptsNote(shopper.storesVisited ?? stores.length)}
        />
        <Stat
          label={t.stats.spent}
          value={shopper.totalSpentKobo === undefined ? '—' : naira(shopper.totalSpentKobo)}
          note={t.stats.spentNote(
            typeof shopper.lastVisitAt === 'string' ? watDate(shopper.lastVisitAt) : null,
          )}
        />
        <Stat
          label={t.stats.stars}
          value={String(shopper.stars)}
          note={
            stores.length === 0
              ? t.stats.starsNote
              : t.stats.starsBy(stores.map((s) => `${String(s.stars)} ${s.name}`))
          }
        />
        <Stat
          label={t.stats.refunds}
          value={t.stats.refundsValue(shopper.openRefunds ?? 0)}
          note={t.stats.refundsNote}
        />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-labelledby="orders-title" className="flex flex-col gap-[10px]">
          <h2 id="orders-title" className="t-d-h3 m-0">
            {t.orders.title}
          </h2>
          {open ? (
            <Orders shopperId={shopperId} />
          ) : (
            <p className="t-d-body m-0 rounded-lg border border-subtle bg-surface px-5 py-4 text-secondary">
              {t.orders.locked}
            </p>
          )}
        </section>
        <aside className="flex flex-col gap-4">
          <Side title={t.consent.title}>
            {open && stores.length > 0 ? (
              <dl className="t-d-body m-0 grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-2">
                {stores.map((s) => (
                  <div key={s.organisationId} className="contents">
                    <dt className="text-secondary">{s.name}</dt>
                    <dd className="m-0">{s.sharesProfile ? t.consent.shares : t.consent.doesnt}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="t-d-body m-0 text-secondary">{t.consent.locked}</p>
            )}
          </Side>
          <Side title={t.devices.title}>
            <p className="t-d-body m-0">{t.devices.count(shopper.devices ?? 0)}</p>
            <p className="t-d-caption m-0 text-muted">{t.devices.note}</p>
          </Side>
        </aside>
      </div>

      {dialog === 'gate' && (
        <GateDialog
          shopperId={shopperId}
          onClose={() => {
            setDialog(null);
          }}
          onOpened={() => {
            setDialog(null);
          }}
        />
      )}
      {dialog === 'suspend' && (
        <SuspendDialog
          shopperId={shopperId}
          onClose={() => {
            setDialog(null);
          }}
          onDone={() => {
            setDialog(null);
            show(t.done);
          }}
        />
      )}
    </main>
  );
}

function Shopper() {
  const { shopperId } = Route.useParams();
  const navigate = useNavigate();
  const grant = useGrant(shopperId);
  const shopper = useQuery(shopperQuery(shopperId, grant !== undefined));
  if (shopper.isPending)
    return (
      <main className="px-6 py-5 xl:px-10 xl:py-7">
        <SkeletonRows rows={6} label={t.loading} />
      </main>
    );
  if (shopper.isError)
    return (
      <main className="px-6 py-5 xl:px-10 xl:py-7">
        {shopper.error instanceof ApiError && shopper.error.code === 'SYS-404' ? (
          <State
            art="inbox"
            title={t.notFound}
            body={t.notFoundBody}
            action={{ label: t.back, onClick: () => void navigate({ to: '/shoppers' }) }}
          />
        ) : (
          <ErrorScreen
            error={shopper.error}
            onRetry={() => void shopper.refetch()}
            onHome={() => void navigate({ to: '/' })}
          />
        )}
      </main>
    );
  return <ShopperPage shopper={shopper.data} shopperId={shopperId} />;
}

export const Route = createFileRoute('/_app/shoppers/$shopperId')({ component: Shopper });
