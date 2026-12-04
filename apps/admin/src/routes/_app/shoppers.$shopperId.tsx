// A shopper (SA-Shoppers detail, RB-05): masked until this admin gives a reason; then name, number
// and email for 30 minutes, with a banner saying so. Super admins suspend an abusive account.
//
// Not shown, for want of contract fields (progress log, gap 84): orders across stores, total spent,
// stars by store, open refunds, consent per store, devices, and "Export data (logged)".
import { ApiError } from '@skipa/api-client';
import { hasPermission } from '@skipa/domain/rbac';
import {
  Breadcrumbs,
  Button,
  Feedback,
  Icon,
  SkeletonRows,
  State,
  type RenderLink,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { GateDialog, SuspendDialog } from '../../features/shoppers/Dialogs.tsx';
import { useGrant } from '../../features/shoppers/grants.ts';
import { shopperQuery, type ShopperAdmin } from '../../features/shoppers/shoppers.ts';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { phone, watDate, watTime } from '../../lib/format.ts';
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

function ShopperPage({ shopper, shopperId }: { shopper: ShopperAdmin; shopperId: string }) {
  const staff = useStaff();
  const grant = useGrant(shopperId);
  const [dialog, setDialog] = useState<'gate' | 'suspend' | null>(null);
  const [message, show] = useFlash();
  const canSuspend = staff !== null && hasPermission(staff.role, 'admin.users');
  const open = grant !== undefined && typeof shopper.phone === 'string';
  const joined = shopper.createdAt === undefined ? '—' : watDate(shopper.createdAt);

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
          note={t.stats.receiptsNote}
        />
        <Stat label={t.stats.stars} value={String(shopper.stars)} note={t.stats.starsNote} />
        <Stat
          label={t.stats.stores}
          value={String(shopper.storesVisited ?? '—')}
          note={t.stats.storesNote}
        />
        <Stat label={t.stats.joined} value={joined} note={t.stats.joinedNote} />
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
