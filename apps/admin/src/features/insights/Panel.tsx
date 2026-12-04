// One platform report as the canvas lays it out (SA-Analytics, SA-Loss): tiles with each figure's
// definition (AN-08) and change on the period before, then two charts that read as tables.
import { Chart, Kpi, type ChartRow, type ChartSeries, type Glyph } from '@skipa/ui';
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
  share,
  storeTotals,
  total,
  type Report,
  type ReportPoint,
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
        tiles.length === 4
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

/** Tiles and charts for an analytics tab. */
export function analyticsPanel(tab: string, d: PanelData): { tiles: Tile[]; charts: ReactNode[] } {
  const r = d.report;
  const t = a.tiles;
  const c = a.charts;
  const sum = (key: string) => total(r, key) ?? 0;
  switch (tab) {
    case 'growth': {
      const branches = total(r, 'branches_live');
      return {
        tiles: [
          {
            key: 'stores_live',
            label: t.storesLive,
            value: count(sum('stores_live')),
            ...(branches === null ? {} : { sub: t.branchesLive(branches) }),
            definition: t.storesLiveDef,
          },
          countTile(d, 'devices', t.devices),
          countTile(d, 'registrations', t.registrations),
          rateTile(
            'registered_share',
            t.registeredShare,
            ratioOf(total(r, 'registrations'), total(r, 'devices')),
            t.registeredShareDef,
          ),
        ],
        charts: [
          barOf(r, 'devices', c.devices, c.devicesSummary(sum('devices')), { sub: c.allStores }),
          lineOf(r, ['devices', 'registrations'], c.growth, c.growthSummary, { sub: c.allStores }),
        ],
      };
    }
    case 'engagement': {
      const perVisitor = ratioOf(total(r, 'sessions'), total(r, 'visitors'));
      return {
        tiles: [
          countTile(d, 'sessions', t.sessions),
          countTile(d, 'visitors', t.visitors),
          {
            key: 'per_visitor',
            label: t.perVisitor,
            value:
              perVisitor === null
                ? null
                : perVisitor.toLocaleString('en-NG', { maximumFractionDigits: 1 }),
            sub: t.perVisitorSub,
            definition: t.perVisitorDef,
          },
        ],
        charts: [
          barOf(r, 'sessions', c.sessions, c.sessionsSummary(sum('sessions')), {
            sub: c.allStores,
          }),
          lineOf(r, ['sessions', 'visitors'], c.engagement, c.engagementSummary, {
            sub: c.allStores,
          }),
        ],
      };
    }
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
        ],
        charts: [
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
          rateTile(
            'success_rate',
            t.success,
            total(r, 'success_rate'),
            definition(r, 'success_rate'),
            { sub: t.successSub, alertBelow: 0.9 },
          ),
          countTile(d, 'failed', t.failed, { upIsGood: false }),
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
            key: 'sales',
            label: t.sales,
            value: naira(all),
            sub: t.salesSub(stores.length),
            definition: definition(r, 'sales_kobo') ?? t.salesDef,
          },
        ],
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
