// Billing · Monthly fee (SA-Billing, SA-08, D-24): each store's statement for a month (the month
// before this one at first): plan, rate, settled sales, the fee, what Paystack's split took, and
// whether they match (RECON-005 when not). The store's plan and pilot end come from the store list.
//
// AD-08: refunds don't give the fee back, so there is no refunds column or "fee base" (the canvas
// predates it). "Export (logged)" comes with exports in a later part.
import { Kpi, SelectField, SkeletonTable, State, StatusChip, Table } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { previousMonth } from '@skipa/domain/recon';
import { watDate } from '@skipa/domain/time';

import { ErrorScreen } from '../../errors.tsx';
import {
  BILLING_CHIP,
  billingMonths,
  billingQuery,
  monthOf,
  type BillingStatement,
} from '../../features/money/money.ts';
import { storesQuery } from '../../features/stores/stores.ts';
import { en } from '../../i18n/en.ts';
import { calendarDate, naira, percentOfBps, useMinute } from '../../lib/format.ts';
import { kpiLink } from '../../lib/kpiLink.tsx';

const t = en.billing;

const monthName = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
/** "2026-11-01" → "November 2026". */
const nameOf = (month: string): string => monthName.format(new Date(`${month}T00:00:00Z`));

function MonthlyFee() {
  const navigate = useNavigate();
  const now = useMinute();
  const search = Route.useSearch();
  const months = billingMonths(now);
  const month = monthOf(search.month) ?? months[0] ?? previousMonth(watDate(now));
  const list = useQuery(billingQuery(month));
  const stores = useQuery(storesQuery({ q: '', status: null }));
  const storeOf = (id: string) => stores.data?.find((o) => o.id === id);

  const rows = list.data ?? [];
  const paying = rows.filter((r) => r.status !== 'pilot_no_fee');
  const fee = paying.reduce((n, r) => n + r.feeExpectedKobo, 0);
  const split = paying.reduce((n, r) => n + r.feeSplitByPaystackKobo, 0);
  const mismatches = rows.filter((r) => r.status === 'mismatch').length;
  const today = watDate(now);
  const pilots = (stores.data ?? []).filter((o) => o.plan === 'pilot' && o.status !== 'ended');
  const nextEnd =
    pilots
      .map((o) => o.pilotEndsOn ?? null)
      .filter((d): d is string => d !== null && d >= today)
      .sort()[0] ?? null;
  const k = t.figures;
  const common = { renderLink: kpiLink, loading: list.isPending, loadingLabel: t.loading };
  const href = `/billing?month=${month.slice(0, 7)}`;

  const plan = (r: BillingStatement): string => {
    const o = storeOf(r.organisationId);
    if (o === undefined) return r.status === 'pilot_no_fee' ? t.plan.pilot(null) : t.plan.paid;
    return o.plan === 'pilot'
      ? t.plan.pilot(
          o.pilotEndsOn === null || o.pilotEndsOn === undefined
            ? null
            : calendarDate(o.pilotEndsOn),
        )
      : t.plan.paid;
  };

  return (
    <div className="flex flex-col gap-4 xl:gap-6">
      <SelectField
        label={t.month}
        className="max-w-[240px]"
        value={month}
        onChange={(e) => {
          void navigate({
            to: '/billing',
            search: e.target.value === months[0] ? {} : { month: e.target.value.slice(0, 7) },
            replace: true,
          });
        }}
      >
        {months.map((m) => (
          <option key={m} value={m}>
            {nameOf(m)}
          </option>
        ))}
      </SelectField>

      {list.isError ? (
        <ErrorScreen
          error={list.error}
          onRetry={() => void list.refetch()}
          onHome={() => void navigate({ to: '/' })}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Kpi
              {...common}
              label={k.fee}
              value={naira(fee)}
              delta={{ text: k.feeDetail(paying.length), glyph: 'store', tone: 'neutral' }}
              definition={k.feeDef}
              href={href}
            />
            <Kpi
              {...common}
              label={k.split}
              value={naira(split)}
              alert={split !== fee}
              delta={{
                text:
                  split === fee
                    ? k.splitMatched
                    : split < fee
                      ? k.splitShort(naira(fee - split))
                      : k.splitOver(naira(split - fee)),
                glyph: split === fee ? 'check' : 'alert',
                tone: split === fee ? 'good' : 'bad',
              }}
              definition={k.splitDef}
              href={href}
            />
            <Kpi
              {...common}
              label={k.mismatches}
              value={String(mismatches)}
              alert={mismatches > 0}
              delta={{
                text: k.mismatchesDetail(mismatches),
                glyph: mismatches > 0 ? 'alert' : 'check',
                tone: mismatches > 0 ? 'bad' : 'good',
              }}
              definition={k.mismatchesDef}
              href={href}
            />
            <Kpi
              {...common}
              loading={stores.isPending}
              label={k.pilots}
              value={String(pilots.length)}
              delta={{
                text: k.pilotsDetail(nextEnd === null ? null : calendarDate(nextEnd)),
                glyph: 'clock',
                tone: 'neutral',
              }}
              definition={k.pilotsDef}
              href="/stores"
            />
          </div>

          {list.isPending ? (
            <SkeletonTable label={t.loading} rows={4} />
          ) : (
            <Table
              caption={t.caption(nameOf(month))}
              rows={rows}
              rowKey={(r) => r.organisationId}
              minWidth={900}
              rowTone={(r) => (r.status === 'mismatch' ? 'mismatch' : undefined)}
              empty={<State art="receipt" title={t.empty} body={t.emptyBody} />}
              columns={[
                {
                  id: 'store',
                  header: t.columns.store,
                  cell: (r) => (
                    <b className="t-d-label">
                      {r.storeName ?? storeOf(r.organisationId)?.name ?? '—'}
                    </b>
                  ),
                },
                { id: 'plan', header: t.columns.plan, cell: plan },
                {
                  id: 'rate',
                  header: t.columns.rate,
                  align: 'right',
                  cell: (r) => (r.feeRateBps === 0 ? '—' : `${percentOfBps(r.feeRateBps)}%`),
                },
                {
                  id: 'sales',
                  header: t.columns.sales,
                  align: 'right',
                  cell: (r) => naira(r.settledSalesKobo),
                },
                {
                  id: 'fee',
                  header: t.columns.fee,
                  align: 'right',
                  cell: (r) => <b>{naira(r.feeExpectedKobo)}</b>,
                },
                {
                  id: 'split',
                  header: t.columns.split,
                  align: 'right',
                  cell: (r) => (
                    <span
                      className={
                        r.status === 'mismatch' ? 'font-bold text-status-error-text' : undefined
                      }
                    >
                      {naira(r.feeSplitByPaystackKobo)}
                    </span>
                  ),
                },
                {
                  id: 'status',
                  header: t.columns.status,
                  cell: (r) => (
                    <StatusChip
                      status={BILLING_CHIP[r.status]}
                      label={t.chips[r.status]}
                      size="sm"
                    />
                  ),
                },
              ]}
            />
          )}
        </>
      )}

      <div className="grid gap-4 xl:grid-cols-2 xl:gap-6">
        <section className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-[18px]">
          <h2 className="t-d-h3 m-0">{t.howTitle}</h2>
          <p className="t-d-body m-0 text-secondary">{t.how}</p>
        </section>
        <section className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-[18px]">
          <h2 className="t-d-h3 m-0">{t.collectTitle}</h2>
          <p className="t-d-body m-0 text-secondary">{t.collect}</p>
        </section>
      </div>
    </div>
  );
}

interface Search {
  month?: string;
}

export const Route = createFileRoute('/_app/billing/')({
  validateSearch: (s: Record<string, unknown>): Search =>
    monthOf(s.month) === null ? {} : { month: String(s.month).slice(0, 7) },
  component: MonthlyFee,
});
