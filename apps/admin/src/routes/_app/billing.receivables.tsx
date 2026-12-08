// Billing · Owed by stores (8.4, AD-09, brief §6.4's new panel): what each store owes Skipa for
// chargebacks it lost and bears, which Skipa's reserve covered, largest first. A row opens the
// chargebacks and payments behind the balance (the latest 20). A super admin (`admin.billing`;
// lead, 8 Dec 2026) records what the store paid, with how and when: a new entry that lowers the
// balance, audited; never more than it owes (SYS-409). A mistake is put right with another entry.
import { ApiError } from '@skipa/api-client';
import { hasPermission } from '@skipa/domain/rbac';
import {
  Button,
  Feedback,
  Kpi,
  SidePanel,
  SkeletonTable,
  State,
  Table,
  TextField,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import {
  koboOf,
  receivablesQuery,
  useRecordReceivablePayment,
  type Receivable,
} from '../../features/money/money.ts';
import { badField } from '../../features/stores/stores.ts';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { naira, watDate } from '../../lib/format.ts';
import { kpiLink } from '../../lib/kpiLink.tsx';
import { useStaff } from '../../session.ts';

const t = en.receivables;
const REASON_MIN = 10;

/** "+₦18,500" / "−₦9,800". */
const signed = (kobo: number): string => (kobo < 0 ? `−${naira(-kobo)}` : `+${naira(kobo)}`);

function PaymentForm({ store, onDone }: { store: Receivable; onDone: (msg: string) => void }) {
  const f = t.form;
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const record = useRecordReceivablePayment();
  const owed = naira(store.balanceKobo);
  const kobo = koboOf(amount, false);
  const amountBad = kobo === null || kobo === 0 || kobo > store.balanceKobo;
  const reasonBad = reason.trim().length < REASON_MIN;
  const server = badField(record.error);
  const over = record.error instanceof ApiError && record.error.code === 'SYS-409';
  const amountError =
    (tried && amountBad) || server === 'amountKobo' ? f.errors.amount(owed) : undefined;
  const reasonError = (tried && reasonBad) || server === 'reason' ? f.errors.reason : undefined;
  const name = store.storeName ?? store.organisationId;

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (kobo === null || amountBad || reasonBad || record.isPending) return;
        record.mutate(
          { organisationId: store.organisationId, amountKobo: kobo, reason: reason.trim() },
          {
            onSuccess: () => {
              onDone(f.done(name, naira(kobo)));
            },
          },
        );
      }}
    >
      <h3 className="t-d-h4 m-0">{t.panel.record}</h3>
      <TextField
        label={f.amount}
        hint={f.amountHint(owed)}
        inputMode="decimal"
        value={amount}
        {...(amountError === undefined ? {} : { error: amountError })}
        onChange={(e) => {
          setAmount(e.target.value);
        }}
      />
      <TextField
        label={f.reason}
        hint={f.reasonHint}
        maxLength={500}
        value={reason}
        {...(reasonError === undefined ? {} : { error: reasonError })}
        onChange={(e) => {
          setReason(e.target.value);
        }}
      />
      {record.error !== null && server === null && (
        <Feedback
          kind="alert"
          tone="error"
          title={over ? f.errors.over : describeError(record.error).body}
        />
      )}
      <div className="flex justify-end">
        <Button type="submit" label={f.submit} loading={record.isPending} />
      </div>
    </form>
  );
}

function StorePanel({
  store,
  canRecord,
  onClose,
  onDone,
}: {
  store: Receivable;
  canRecord: boolean;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const p = t.panel;
  const items = store.items ?? [];
  return (
    <SidePanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={store.storeName ?? store.organisationId}
    >
      <div className="flex flex-col gap-5">
        <b className="t-d-h3">{p.owes(naira(store.balanceKobo))}</b>
        <section className="flex flex-col gap-2">
          <h3 className="t-d-h4 m-0">{p.itemsTitle}</h3>
          <span className="t-d-caption text-muted">{p.itemsNote}</span>
          {items.length === 0 ? (
            <span className="t-d-body text-secondary">{p.noItems}</span>
          ) : (
            <ul className="m-0 flex list-none flex-col p-0" aria-label={p.itemsTitle}>
              {items.map((i) => (
                <li
                  key={i.id}
                  className="flex items-start justify-between gap-4 border-t border-subtle py-2 first:border-t-0"
                >
                  <span className="flex min-w-0 flex-col">
                    <b className="t-d-label">
                      {p.kinds[i.kind]}
                      {i.orderNumber !== null && (
                        <span className="t-ref ml-2 text-[12px] font-normal">{i.orderNumber}</span>
                      )}
                    </b>
                    <span className="t-d-caption text-secondary">
                      {[
                        watDate(i.createdAt),
                        i.reason,
                        i.recordedByName === null ? null : p.by(i.recordedByName),
                      ]
                        .filter((x) => x !== null)
                        .join(' · ')}
                    </span>
                  </span>
                  <b
                    className={
                      i.amountKobo < 0 ? 'text-status-success-text' : 'text-status-error-text'
                    }
                  >
                    {signed(i.amountKobo)}
                  </b>
                </li>
              ))}
            </ul>
          )}
        </section>
        {canRecord ? (
          <PaymentForm store={store} onDone={onDone} />
        ) : (
          <span className="t-d-caption text-muted">{p.readOnly}</span>
        )}
      </div>
    </SidePanel>
  );
}

function Receivables() {
  const navigate = useNavigate();
  const list = useQuery(receivablesQuery);
  const staff = useStaff();
  const canRecord = staff !== null && hasPermission(staff.role, 'admin.billing');
  const [openId, setOpenId] = useState<string | null>(null);
  const [flash, show] = useFlash();
  if (list.isError)
    return (
      <ErrorScreen
        error={list.error}
        onRetry={() => void list.refetch()}
        onHome={() => void navigate({ to: '/' })}
      />
    );
  const rows = list.data ?? [];
  const total = rows.reduce((n, r) => n + r.balanceKobo, 0);
  const opened = rows.find((r) => r.organisationId === openId);

  return (
    <div className="flex flex-col gap-4 xl:gap-6">
      {flash !== null && <Feedback kind="toast" tone="success" title={flash} />}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">
        <Kpi
          renderLink={kpiLink}
          loading={list.isPending}
          loadingLabel={t.loading}
          label={t.total}
          value={naira(total)}
          delta={{ text: t.totalDetail(rows.length), glyph: 'store', tone: 'neutral' }}
          definition={t.totalDef}
          href="/billing/receivables"
        />
      </div>
      {list.isPending ? (
        <SkeletonTable label={t.loading} rows={3} />
      ) : (
        <Table
          caption={t.caption}
          rows={rows}
          rowKey={(r) => r.organisationId}
          minWidth={720}
          empty={<State art="receipt" title={t.empty} body={t.emptyBody} />}
          columns={[
            {
              id: 'store',
              header: t.columns.store,
              cell: (r) => (
                <Link
                  to="/stores/$organisationId"
                  params={{ organisationId: r.organisationId }}
                  className="t-d-label text-primary underline-offset-2 hover:underline"
                >
                  {r.storeName ?? r.organisationId}
                </Link>
              ),
            },
            {
              id: 'owed',
              header: t.columns.owed,
              align: 'right',
              cell: (r) => <b>{naira(r.balanceKobo)}</b>,
            },
            {
              id: 'items',
              header: t.columns.items,
              align: 'right',
              cell: (r) => String(r.openItems ?? 0),
            },
            {
              id: 'latest',
              header: t.columns.latest,
              cell: (r) => {
                const latest = r.items?.[0];
                return latest === undefined ? (
                  '—'
                ) : (
                  <span className="t-d-caption text-secondary">
                    {`${t.panel.kinds[latest.kind]} ${signed(latest.amountKobo)} · ${watDate(latest.createdAt)}`}
                  </span>
                );
              },
            },
            {
              id: 'open',
              header: '',
              align: 'right',
              cell: (r) => (
                <Button
                  variant="secondary"
                  size="sm"
                  label={canRecord ? t.panel.record : t.panel.itemsTitle}
                  aria-label={t.open(r.storeName ?? r.organisationId)}
                  onClick={() => {
                    setOpenId(r.organisationId);
                  }}
                />
              ),
            },
          ]}
        />
      )}
      {opened !== undefined && (
        <StorePanel
          store={opened}
          canRecord={canRecord}
          onClose={() => {
            setOpenId(null);
          }}
          onDone={(msg) => {
            setOpenId(null);
            show(msg);
          }}
        />
      )}
    </div>
  );
}

export const Route = createFileRoute('/_app/billing/receivables')({ component: Receivables });
