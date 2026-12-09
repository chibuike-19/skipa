// One platform report as the canvas lays it out (SA-Analytics, SA-Loss): tiles with each figure's
// definition (AN-08) and change on the period before, then two charts that read as tables.
import {
  Chart,
  Kpi,
  Table,
  type ChartRow,
  type ChartSeries,
  type Glyph,
  type TableColumn,
} from '@skipa/ui';
import type { ReactNode } from 'react';

import { en } from '../../i18n/en.ts';
import { naira } from '../../lib/format.ts';
import { kpiLink } from '../../lib/kpiLink.tsx';
import {
  bucketLabel,
  byWeek,
  change,
  definition,
  nairaShort,
  ratioOf,
  series,
  list,
  share,
  storeTotals,
  total,
  type Channel,
  type Cohort,
  type ConversionSplit,
  type Report,
  type ReportPoint,
  type StoreRow,
} from './insights.ts';

const a = en.analytics;
const count = (n: number) => n.toLocaleString('en-NG');

export interface Tile {
  key: string;
  label: string;
  value: string | null;
  /** A note under the figure when there's no change to show. */
  sub?: string;
  /** Change on the period before, and whether a rise is good news. */
  change?: { pct: number | null; upIsGood: boolean };
  definition: string | undefined;
  alert?: boolean;
}

export interface PanelData {
  report: Report;
  previous: Report | undefined;
  /** "the 30 days before" */
  before: string;
}

/** A count tile from a total, with its change on the period before. */
export function countTile(
  d: PanelData,
  key: string,
  label: string,
  options: { upIsGood?: boolean; money?: boolean; alertAbove?: number } = {},
): Tile {
  const now = total(d.report, key);
  return {
    key,
    label,
    value: now === null ? null : options.money === true ? naira(now) : count(now),
    change: { pct: change(now, total(d.previous, key)), upIsGood: options.upIsGood ?? true },
    definition: definition(d.report, key),
    alert: options.alertAbove !== undefined && now !== null && now > options.alertAbove,
  };
}

/** A rate tile: one total over another, or the API's own rate. */
export function rateTile(
  key: string,
  label: string,
  ratio: number | null,
  def: string | undefined,
  options: { sub?: string; alertBelow?: number } = {},
): Tile {
  return {
    key,
    label,
    value: ratio === null ? null : share(ratio),
    ...(options.sub === undefined ? {} : { sub: options.sub }),
    definition: def,
    alert: options.alertBelow !== undefined && ratio !== null && ratio < options.alertBelow,
  };
}

function deltaOf(tile: Tile, before: string) {
  const c = tile.change;
  if (c?.pct === undefined || c.pct === null) return undefined;
  const glyph: Glyph = c.pct > 0 ? 'chevron-up' : c.pct < 0 ? 'chevron-down' : 'info';
  // Good news in green, the rest neutral: the period includes today so far, so a fall is often only
  // the day not being over. Red is kept for thresholds (tile.alert).
  const good = c.pct !== 0 && c.pct > 0 === c.upIsGood;
  return {
    text: a.change(c.pct, before),
    glyph,
    tone: good ? ('good' as const) : ('neutral' as const),
  };
}

export function Tiles({ tiles, before, href }: { tiles: Tile[]; before: string; href: string }) {
  return (
    <div
      className={
        tiles.length % 4 === 0
          ? 'grid grid-cols-2 gap-4 xl:grid-cols-4'
          : 'grid grid-cols-2 gap-4 xl:grid-cols-3'
      }
    >
      {tiles.map((tile) => {
        const delta = deltaOf(tile, before);
        return (
          <Kpi
            key={tile.key}
            label={tile.label}
            value={tile.value ?? '—'}
            {...(delta === undefined
              ? tile.sub === undefined
                ? {}
                : { delta: { text: tile.sub, glyph: 'info' as const, tone: 'neutral' as const } }
              : { delta })}
            definition={tile.definition ?? tile.label}
            href={href}
            alert={tile.alert === true}
            renderLink={kpiLink}
          />
        );
      })}
    </div>
  );
}

const toggle = { table: a.viewTable, chart: a.viewChart };

const toChart = (key: string, points: readonly ReportPoint[], week = false): ChartSeries => ({
  key,
  name: a.series[key] ?? key,
  points: points.map((p) => ({ x: p.x, label: bucketLabel(p.x, week), y: p.y })),
});

/** A bar chart of one series by day (or by week). */
export function barOf(
  report: Report,
  key: string,
  title: string,
  summary: string,
  options: { sub?: string; week?: boolean; format?: (n: number) => string } = {},
): ReactNode {
  const week = options.week === true;
  const points = week ? byWeek(series(report, key)) : series(report, key);
  return (
    <Chart
      kind="bar"
      title={title}
      {...(options.sub === undefined ? {} : { sub: options.sub })}
      summary={summary}
      series={[toChart(key, points, week)]}
      toggleLabels={toggle}
      xHeader={week ? a.weekHeader : a.dayHeader}
      {...(options.format === undefined ? {} : { format: options.format })}
    />
  );
}

/** A line chart of several series by day (or by week, for rare events). */
export function lineOf(
  report: Report,
  keys: readonly string[],
  title: string,
  summary: string,
  options: { sub?: string; week?: boolean; format?: (n: number) => string } = {},
): ReactNode {
  const week = options.week === true;
  return (
    <Chart
      kind="line"
      title={title}
      {...(options.sub === undefined ? {} : { sub: options.sub })}
      summary={summary}
      series={keys.map((k) =>
        toChart(k, week ? byWeek(series(report, k)) : series(report, k), week),
      )}
      toggleLabels={toggle}
      xHeader={week ? a.weekHeader : a.dayHeader}
      {...(options.format === undefined ? {} : { format: options.format })}
    />
  );
}

/** A table with its title and note above it, in the charts' card. */
export function TitledTable<Row>(props: {
  title: string;
  sub: string;
  columns: TableColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  empty: string;
  minWidth?: number;
}) {
  return (
    <Table
      caption={props.title}
      toolbar={
        <div className="flex min-w-0 flex-col">
          <h2 className="t-d-h3 m-0">{props.title}</h2>
          <span className="t-d-caption text-muted">{props.sub}</span>
        </div>
      }
      columns={props.columns}
      rows={props.rows}
      rowKey={props.rowKey}
      minWidth={props.minWidth ?? 640}
      empty={<p className="t-d-body m-0 px-4 py-6 text-secondary">{props.empty}</p>}
    />
  );
}

/** A p75 time tile: "1.9 s", red over its target. */
function timeTile(r: Report, key: string, label: string, sub: string, targetMs?: number): Tile {
  const ms = total(r, key);
  return {
    key,
    label,
    value: ms === null ? null : a.seconds(ms / 1000),
    sub,
    definition: definition(r, key),
    alert: targetMs !== undefined && ms !== null && ms > targetMs,
  };
}

const right = 'right' as const;

/** Weekly cohorts: shoppers back n weeks after their first, shaded by share (SA-Analytics). */
function cohortTable(r: Report): ReactNode {
  const cohorts = list<Cohort>(r, 'cohorts');
  const weeks = Math.min(6, Math.max(0, ...cohorts.map((c) => c.retained.length)));
  const columns: TableColumn<Cohort>[] = [
    {
      id: 'week',
      header: a.cohorts.week,
      cell: (c) => <span className="font-semibold">{bucketLabel(c.week, true)}</span>,
    },
    { id: 'shoppers', header: a.cohorts.shoppers, align: right, cell: (c) => count(c.shoppers) },
    ...Array.from({ length: weeks }, (_, i): TableColumn<Cohort> => ({
      id: `w${String(i + 1)}`,
      header: a.cohorts.later(i + 1),
      align: right,
      cell: (c) => {
        const back = c.retained[i];
        if (back === undefined || c.shoppers === 0) return <span className="text-muted">—</span>;
        const ratio = back / c.shoppers;
        return (
          <span
            className="inline-block min-w-[52px] rounded-sm px-2 py-1 text-right font-semibold"
            style={{
              background: `color-mix(in srgb, var(--chart-1) ${String(Math.round(8 + ratio * 70))}%, transparent)`,
            }}
          >
            {share(ratio)}
          </span>
        );
      },
    })),
  ];
  return (
    <TitledTable
      title={a.cohorts.title}
      sub={a.cohorts.sub}
      columns={columns}
      rows={cohorts}
      rowKey={(c) => c.week}
      empty={a.cohorts.empty}
    />
  );
}

/** Check-in to paid by network or browser; red 10 points or more under all stores'. */
function splitRows(r: Report, key: 'byNetwork' | 'byBrowser', title: string): ReactNode {
  const all = total(r, 'conversion_rate');
  const rows: ChartRow[] = list<ConversionSplit>(r, key).map((x) => {
    const name = key === 'byNetwork' ? x.network : x.browser;
    const rate = x.conversionRate;
    return {
      label:
        name === undefined || name === null ? a.split.unknown : (a.split.networks[name] ?? name),
      value: rate === null ? 0 : Math.round(rate * 1000) / 10,
      display: rate === null ? '—' : share(rate),
      note: a.split.checkIns(x.sessions),
      bad: rate !== null && all !== null && rate <= all - 0.1,
    };
  });
  return (
    <Chart
      key={key}
      kind="rows"
      title={title}
      sub={a.split.sub}
      summary={title}
      rows={rows}
      max={100}
      labelHeader={key === 'byNetwork' ? a.split.network : a.split.browser}
      valueHeader={a.split.rate}
    />
  );
}

/** Each store side by side (13.4): sales, check-ins, adoption, conversion, rating, mismatches. */
function storesTable(stores: StoreRow[]): ReactNode {
  const pct = (x: number | null) => (x === null ? '—' : share(x));
  const columns: TableColumn<StoreRow>[] = [
    {
      id: 'name',
      header: a.stores.store,
      cell: (s) => <span className="font-semibold">{s.name}</span>,
    },
    { id: 'sales', header: a.stores.sales, align: right, cell: (s) => naira(s.salesKobo) },
    { id: 'sessions', header: a.stores.sessions, align: right, cell: (s) => count(s.sessions) },
    {
      id: 'adoption',
      header: a.stores.adoption,
      align: right,
      cell: (s) =>
        s.adoptionPct === null ? (
          <span className="text-muted">{a.stores.notMeasured}</span>
        ) : (
          `${String(s.adoptionPct)}%`
        ),
    },
    {
      id: 'conversion',
      header: a.stores.conversion,
      align: right,
      cell: (s) => pct(s.conversionRate),
    },
    {
      id: 'rating',
      header: a.stores.rating,
      align: right,
      cell: (s) =>
        s.averageRating === null
          ? '—'
          : s.averageRating.toLocaleString('en-NG', {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            }),
    },
    {
      id: 'mismatch',
      header: a.stores.mismatch,
      align: right,
      cell: (s) => (
        <span
          className={
            s.mismatchRate !== null && s.mismatchRate > MISMATCH_LIMIT
              ? 'font-semibold text-status-error-text'
              : ''
          }
        >
          {pct(s.mismatchRate)}
        </span>
      ),
    },
  ];
  return (
    <TitledTable
      title={a.stores.title}
      sub={a.stores.sub}
      columns={columns}
      rows={stores}
      rowKey={(s) => s.organisationId}
      empty={a.stores.empty}
      minWidth={760}
    />
  );
}

/** Mismatches over 3% of checks are marked (SA-Analytics, SA-Loss). */
export const MISMATCH_LIMIT = 0.03;

/** The best store by one figure, and that figure. */
function best(stores: StoreRow[], by: (s: StoreRow) => number | null) {
  let top: { name: string; value: number } | null = null;
  for (const s of stores) {
    const v = by(s);
    if (v !== null && (top === null || v > top.value)) top = { name: s.name, value: v };
  }
  return top;
}

/** Tiles and charts for an analytics tab; `wide` goes above the charts at full width. */
export function analyticsPanel(
  tab: string,
  d: PanelData,
): { tiles: Tile[]; charts: ReactNode[]; wide?: ReactNode } {
  const r = d.report;
  const t = a.tiles;
  const c = a.charts;
  const sum = (key: string) => total(r, key) ?? 0;
  switch (tab) {
    case 'growth': {
      const branches = total(r, 'branches_live');
      const registeredOfActive = ratioOf(
        total(r, 'registered_shoppers'),
        total(r, 'active_shoppers'),
      );
      return {
        tiles: [
          {
            key: 'stores_live',
            label: t.storesLive,
            value: count(sum('stores_live')),
            ...(branches === null ? {} : { sub: t.branchesLive(branches) }),
            definition: t.storesLiveDef,
          },
          countTile(d, 'active_shoppers', t.active),
          {
            ...countTile(d, 'registered_shoppers', t.registered),
            ...(registeredOfActive === null
              ? {}
              : { sub: t.registeredSub(share(registeredOfActive)) }),
          },
          countTile(d, 'devices', t.devices),
        ],
        charts: [
          barOf(r, 'devices', c.devices, c.devicesSummary(sum('devices')), { sub: c.allStores }),
          lineOf(r, ['devices', 'registrations'], c.growth, c.growthSummary, { sub: c.allStores }),
        ],
      };
    }
    case 'retention':
      return {
        tiles: [
          rateTile(
            'week2_retention',
            t.week2,
            total(r, 'week2_retention'),
            definition(r, 'week2_retention') ?? t.week2Def,
            { sub: t.week2Sub },
          ),
          countTile(d, 'active_shoppers', t.active),
          countTile(d, 'cross_store_shoppers', t.crossStore),
          rateTile(
            'registered_share',
            t.registeredShare,
            ratioOf(total(r, 'registrations'), total(r, 'devices')),
            t.registeredShareDef,
          ),
        ],
        wide: cohortTable(r),
        charts: [],
      };
    case 'conversion':
      return {
        tiles: [
          rateTile(
            'conversion_rate',
            t.conversion,
            total(r, 'conversion_rate'),
            definition(r, 'conversion_rate') ?? t.conversionDef,
            { sub: t.conversionSub },
          ),
          countTile(d, 'sessions', t.sessions),
          countTile(d, 'paid', t.paid),
        ],
        charts: [
          splitRows(r, 'byNetwork', c.byNetwork),
          splitRows(r, 'byBrowser', c.byBrowser),
          lineOf(r, ['sessions', 'paid'], c.conversion, c.conversionSummary, { sub: c.allStores }),
          barOf(r, 'paid', c.paid, c.paidSummary(sum('paid')), { sub: c.allStores }),
        ],
      };
    case 'revenue':
      return {
        tiles: [
          countTile(d, 'sales_kobo', t.sales, { money: true }),
          countTile(d, 'skipa_fee_kobo', t.fee, { money: true }),
          rateTile(
            'fee_share',
            t.feeShare,
            ratioOf(total(r, 'skipa_fee_kobo'), total(r, 'sales_kobo')),
            t.feeShareDef,
            { sub: t.feeShareSub },
          ),
          countTile(d, 'skipa_cost_kobo', t.cost, { money: true, upIsGood: false }),
          countTile(d, 'pilot_sales_kobo', t.pilotSales, { money: true }),
        ],
        charts: [
          <Chart
            key="channel"
            kind="rows"
            title={c.byChannel}
            sub={c.allStoresTotal}
            summary={c.byChannel}
            rows={list<Channel>(r, 'byChannel').map((x) => ({
              label: c.channels[x.channel] ?? x.channel,
              value: x.salesKobo,
              display: naira(x.salesKobo),
              note: c.receipts(x.receipts),
            }))}
            labelHeader={c.channel}
            valueHeader={c.salesHeader}
            format={nairaShort}
          />,
          lineOf(r, ['sales_kobo'], c.sales, c.salesSummary(naira(sum('sales_kobo'))), {
            sub: c.allStores,
            format: nairaShort,
          }),
          barOf(r, 'skipa_fee_kobo', c.fee, c.feeSummary(naira(sum('skipa_fee_kobo'))), {
            sub: c.feeSub,
            format: nairaShort,
          }),
        ],
      };
    case 'health':
      return {
        tiles: [
          timeTile(r, 'page_load_p75_ms', t.pageLoad, t.pageLoadSub, 3_000),
          timeTile(r, 'scan_p75_ms', t.scan, t.scanSub, 1_000),
          timeTile(r, 'payment_confirm_p75_ms', t.confirm, t.confirmSub),
          {
            key: 'errors_per_100_sessions',
            label: t.errors,
            value:
              total(r, 'errors_per_100_sessions')?.toLocaleString('en-NG', {
                maximumFractionDigits: 1,
              }) ?? null,
            sub: t.errorsSub,
            definition: definition(r, 'errors_per_100_sessions'),
          },
          rateTile(
            'pos_sync_success_rate',
            t.posSync,
            total(r, 'pos_sync_success_rate'),
            definition(r, 'pos_sync_success_rate'),
            { sub: t.posSyncSub },
          ),
          rateTile(
            'success_rate',
            t.success,
            total(r, 'success_rate'),
            definition(r, 'success_rate'),
            { sub: t.successSub, alertBelow: 0.9 },
          ),
          countTile(d, 'posting_failures', t.postings, { upIsGood: false, alertAbove: 0 }),
          countTile(d, 'exit_offline', t.offline, { upIsGood: false }),
        ],
        charts: [
          lineOf(r, ['succeeded', 'failed'], c.payments, c.paymentsSummary, { sub: c.allStores }),
          lineOf(r, ['posting_failures', 'exit_offline'], c.incidents, c.incidentsSummary, {
            sub: c.incidentsSub,
            week: true,
          }),
        ],
      };
    case 'compare': {
      const table = list<StoreRow>(r, 'stores');
      const rated = best(table, (s) => s.averageRating);
      const converting = best(table, (s) => s.conversionRate);
      const stores = storeTotals(r);
      const all = stores.reduce((n, s) => n + s.salesKobo, 0);
      const top = stores[0];
      const rows: ChartRow[] = stores.map((s) => ({
        label: s.name,
        value: s.salesKobo,
        display: naira(s.salesKobo),
        note: all === 0 ? '' : c.ofAll(share(s.salesKobo / all)),
      }));
      return {
        tiles: [
          {
            key: 'trading',
            label: t.trading,
            value: count(stores.length),
            sub: t.tradingSub,
            definition: t.tradingDef,
          },
          {
            key: 'top',
            label: t.top,
            value: top === undefined ? null : top.name,
            ...(top === undefined || all === 0
              ? {}
              : { sub: t.topSub(share(top.salesKobo / all)) }),
            definition: t.topDef,
          },
          {
            key: 'best_rating',
            label: t.bestRating,
            value:
              rated === null
                ? null
                : rated.value.toLocaleString('en-NG', {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  }),
            ...(rated === null ? {} : { sub: rated.name }),
            definition: t.bestRatingDef,
          },
          {
            key: 'best_conversion',
            label: t.bestConversion,
            value: converting === null ? null : share(converting.value),
            ...(converting === null ? {} : { sub: converting.name }),
            definition: t.bestConversionDef,
          },
        ],
        wide: storesTable(table),
        charts: [
          <Chart
            key="rank"
            kind="rows"
            title={c.ranked}
            sub={c.rankedSub}
            summary={c.ranked}
            rows={rows}
            labelHeader={c.store}
            valueHeader={c.salesHeader}
            format={nairaShort}
          />,
          <Chart
            key="mismatch"
            kind="rows"
            title={c.mismatch}
            sub={c.mismatchSub}
            summary={c.mismatch}
            rows={table.map((s) => ({
              label: s.name,
              value: s.mismatchRate === null ? 0 : Math.round(s.mismatchRate * 1000) / 10,
              display: s.mismatchRate === null ? '—' : share(s.mismatchRate),
              ...(s.mismatchRate !== null && s.mismatchRate > MISMATCH_LIMIT
                ? { note: c.mismatchOver, bad: true }
                : {}),
            }))}
            max={5}
            labelHeader={c.store}
            valueHeader={c.mismatchHeader}
          />,
          lineOf(
            r,
            stores.map((s) => s.name),
            c.byStore,
            c.byStoreSummary,
            { sub: c.byStoreSub, format: nairaShort },
          ),
        ],
      };
    }
    default:
      return {
        tiles: [
          countTile(d, 'home_views', t.homeViews),
          countTile(d, 'searches', t.searches),
          countTile(d, 'store_switches', t.switches),
        ],
        charts: [
          barOf(r, 'home_views', c.homeViews, c.homeViewsSummary(sum('home_views'))),
          lineOf(r, ['searches', 'store_switches'], c.home, c.homeSummary),
        ],
      };
  }
}
