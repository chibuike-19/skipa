// One analytics tab (SD-Analytics): four tiles with each figure's definition (AN-08) and change on
// the period before, the API's "What stands out" notes, then two charts that can be read as tables
// and the tab's breakdowns (Breakdowns.tsx). Figures are the API's (AN-10);
// shares and the funnel's drops divide one API total by another.
import {
  Chart,
  Kpi,
  type ChartRow,
  type ChartSeries,
  type Glyph,
  type RenderLink,
} from '@skipa/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { en } from '../../i18n/en.ts';
import { naira } from '../../lib/format.ts';
import {
  bucketLabel,
  change,
  definition,
  series,
  total,
  type Period,
  type Range,
  type Report,
  type ReportPoint,
  type ReportTab,
} from './analytics.ts';

const a = en.analytics;
const tl = a.tiles;
const ch = a.charts;

const link: RenderLink = ({ href, children, ...rest }) => (
  <Link to="/$" params={{ _splat: href.slice(1) }} {...rest}>
    {children}
  </Link>
);

const count = (n: number) => n.toLocaleString('en-NG');
/** 0.0263 → "2.6%"; 0.71 → "71%". */
export const share = (ratio: number) => {
  const tenths = Math.round(ratio * 1_000);
  return tenths < 100 && tenths !== 0
    ? `${String(Math.trunc(tenths / 10))}.${String(Math.abs(tenths) % 10)}%`
    : `${String(Math.round(ratio * 100))}%`;
};
/** Axis money: ₦2.8m, ₦212k, ₦950. */
export function nairaShort(kobo: number): string {
  const n = kobo / 100;
  if (n >= 10_000_000) return `₦${String(Math.round(n / 1_000_000))}m`;
  if (n >= 1_000_000) {
    const tenths = Math.round(n / 100_000);
    return `₦${String(Math.trunc(tenths / 10))}.${String(tenths % 10)}m`;
  }
  if (n >= 1_000) return `₦${String(Math.round(n / 1_000))}k`;
  return `₦${String(Math.round(n))}`;
}
const ratioOf = (a1: number | null, b1: number | null) =>
  a1 === null || b1 === null || b1 === 0 ? null : a1 / b1;

interface Tile {
  key: string;
  label: string;
  value: string | null;
  sub?: string;
  /** Change on the previous period, and whether a rise is good news. */
  change?: { pct: number | null; upIsGood: boolean };
  definition: string | undefined;
  href: string;
  alert?: boolean;
}

interface Ctx {
  tab: ReportTab;
  period: Period;
  range: Range;
  report: Report;
  previous: Report | undefined;
}

function toSeries(ctx: Ctx, key: string, name = a.series[key] ?? key): ChartSeries {
  return {
    key,
    name,
    points: series(ctx.report, key).map((p) => ({
      x: p.x,
      label: bucketLabel(p.x, ctx.range.granularity),
      y: p.y,
    })),
  };
}

function peakOf(points: ReportPoint[]): ReportPoint | null {
  let best: ReportPoint | null = null;
  for (const p of points) if (p.y > 0 && (best === null || p.y > best.y)) best = p;
  return best;
}

const by = (ctx: Ctx) => a.by[ctx.range.granularity] ?? '';

function tiles(ctx: Ctx): Tile[] {
  const t = (key: string) => total(ctx.report, key);
  const before = (key: string) => total(ctx.previous, key);
  const def = (key: string) => definition(ctx.report, key);
  const delta = (key: string, upIsGood = true) => ({
    pct: change(t(key), before(key)),
    upIsGood,
  });
  const n = (key: string) => {
    const v = t(key);
    return v === null ? null : count(v);
  };
  switch (ctx.tab) {
    case 'traffic': {
      const peak = peakOf(series(ctx.report, 'sessions'));
      return [
        {
          key: 'sessions',
          label: tl.sessions,
          value: n('sessions'),
          change: delta('sessions'),
          definition: def('sessions'),
          href: '/live',
        },
        {
          key: 'visitors',
          label: tl.visitors,
          value: n('visitors'),
          sub: tl.visitorsSub,
          change: delta('visitors'),
          definition: def('visitors'),
          href: '/live',
        },
        {
          key: 'busiest',
          label: tl.busiest[ctx.range.granularity] ?? '',
          value: peak === null ? null : bucketLabel(peak.x, ctx.range.granularity),
          ...(peak === null ? {} : { sub: tl.busiestSub(peak.y) }),
          definition: a.defs.busiest,
          href: '/live',
        },
      ];
    }
    case 'funnel': {
      const steps = funnelSteps(ctx.report);
      const drop = biggestDrop(steps);
      const paid = t('paid');
      const exited = t('exited');
      const exitShare = ratioOf(exited, paid);
      const conversion = t('conversion_rate');
      return [
        {
          key: 'conversion',
          label: tl.conversion,
          value: conversion === null ? null : share(conversion),
          change: {
            pct: change(conversion, total(ctx.previous, 'conversion_rate')),
            upIsGood: true,
          },
          definition: def('conversion_rate'),
          href: '/analytics/funnel',
        },
        {
          key: 'drop',
          label: tl.biggestDrop,
          value: drop === null ? null : `−${String(drop.pct)}%`,
          ...(drop === null ? {} : { sub: tl.biggestDropSub(drop.from, drop.to) }),
          definition: a.defs.biggestDrop,
          href: '/analytics/funnel',
          alert: drop !== null,
        },
        {
          key: 'exited',
          label: tl.paidToExited,
          value: exitShare === null ? null : share(exitShare),
          ...(paid === null || exited === null ? {} : { sub: tl.paidToExitedSub(paid - exited) }),
          definition: a.defs.paidToExited,
          href: '/exit-checks',
        },
        {
          key: 'paid',
          label: tl.paid,
          value: n('paid'),
          change: delta('paid'),
          definition: def('paid'),
          href: '/receipts',
        },
      ];
    }
    case 'sales': {
      const sales = t('sales_kobo');
      const basket = t('avg_basket_kobo');
      return [
        {
          key: 'sales',
          label: tl.sales,
          value: sales === null ? null : naira(sales),
          sub: tl.salesSub,
          change: delta('sales_kobo'),
          definition: def('sales_kobo'),
          href: '/receipts',
        },
        {
          key: 'receipts',
          label: tl.receipts,
          value: n('receipts'),
          change: delta('receipts'),
          definition: def('receipts'),
          href: '/receipts',
        },
        {
          key: 'basket',
          label: tl.avgBasket,
          value: basket === null ? null : naira(basket),
          change: delta('avg_basket_kobo'),
          definition: def('avg_basket_kobo'),
          href: '/receipts',
        },
      ];
    }
    case 'products': {
      const top = topProducts(ctx.report)[0];
      return [
        {
          key: 'items',
          label: tl.itemsSold,
          value: n('items_sold'),
          change: delta('items_sold'),
          definition: def('items_sold'),
          href: '/catalogue',
        },
        {
          key: 'top',
          label: tl.topProduct,
          value: top?.name ?? null,
          ...(top === undefined ? {} : { sub: tl.topProductSub(top.quantity) }),
          definition: a.defs.topProduct,
          href: '/catalogue',
        },
      ];
    }
    case 'exit': {
      const flagged = t('flagged');
      const flaggedShare = ratioOf(flagged, t('checks'));
      const mismatch = t('mismatch_rate');
      return [
        {
          key: 'checks',
          label: tl.checks,
          value: n('checks'),
          change: delta('checks'),
          definition: def('checks'),
          href: '/exit-checks',
        },
        {
          key: 'flagged',
          label: tl.flaggedRate,
          value: flaggedShare === null ? null : share(flaggedShare),
          ...(flagged === null ? {} : { sub: tl.flaggedRateSub(flagged) }),
          definition: a.defs.flaggedRate,
          href: '/exit-checks',
        },
        {
          key: 'mismatch',
          label: tl.mismatchRate,
          value: mismatch === null ? null : share(mismatch),
          sub: tl.mismatchRateSub,
          definition: def('mismatch_rate'),
          href: '/exit-checks',
          alert: mismatch !== null && mismatch > 0.02,
        },
        {
          key: 'random',
          label: tl.random,
          value: n('random'),
          definition: def('random'),
          href: '/exit-checks',
        },
      ];
    }
    case 'payments': {
      const rate = t('success_rate');
      const secs = t('avg_confirm_s');
      return [
        {
          key: 'rate',
          label: tl.successRate,
          value: rate === null ? null : share(rate),
          sub: tl.successRateSub,
          definition: def('success_rate'),
          href: '/receipts',
        },
        {
          key: 'succeeded',
          label: tl.succeeded,
          value: n('succeeded'),
          change: delta('succeeded'),
          definition: def('succeeded'),
          href: '/receipts',
        },
        {
          key: 'failed',
          label: tl.failed,
          value: n('failed'),
          change: delta('failed', false),
          definition: def('failed'),
          href: '/receipts',
        },
        {
          key: 'confirm',
          label: tl.confirmTime,
          value: secs === null ? null : tl.seconds(secs),
          definition: def('avg_confirm_s'),
          href: '/receipts',
        },
      ];
    }
    case 'shoppers': {
      const reg = t('registered');
      const mix = ratioOf(reg, reg === null ? null : reg + (t('guest') ?? 0));
      return [
        {
          key: 'registered',
          label: tl.registered,
          value: n('registered'),
          change: delta('registered'),
          definition: def('registered'),
          href: '/shoppers',
        },
        {
          key: 'guest',
          label: tl.guest,
          value: n('guest'),
          change: delta('guest'),
          definition: def('guest'),
          href: '/shoppers',
        },
        {
          key: 'share',
          label: tl.registeredShare,
          value: mix === null ? null : share(mix),
          sub: tl.registeredShareSub,
          definition: a.defs.registeredShare,
          href: '/shoppers',
        },
      ];
    }
    case 'support': {
      const reply = t('median_first_reply_min');
      return [
        {
          key: 'tickets',
          label: tl.tickets,
          value: n('tickets'),
          change: delta('tickets', false),
          definition: def('tickets'),
          href: '/support',
        },
        {
          key: 'resolved',
          label: tl.resolved,
          value: n('resolved'),
          definition: def('resolved'),
          href: '/support',
        },
        {
          key: 'reply',
          label: tl.firstReply,
          value: reply === null ? null : tl.minutes(reply),
          sub: tl.firstReplySub,
          definition: def('median_first_reply_min'),
          href: '/support',
          alert: reply !== null && reply > 15,
        },
        {
          key: 'open',
          label: tl.open,
          value: n('open'),
          definition: a.defs.open,
          href: '/support',
        },
      ];
    }
  }
}

const FUNNEL = ['sessions', 'scanned', 'checkout', 'paid', 'exited'] as const;

function funnelSteps(report: Report) {
  return FUNNEL.map((key) => ({ key, value: total(report, key) ?? 0 }));
}

function biggestDrop(steps: { key: string; value: number }[]) {
  let best: { from: string; to: string; pct: number; index: number } | null = null;
  steps.forEach((s, i) => {
    const prev = steps[i - 1];
    if (prev === undefined || prev.value === 0) return;
    const pct = Math.round((1 - s.value / prev.value) * 100);
    if (pct > 0 && (best === null || pct > best.pct))
      best = {
        from: a.steps[prev.key] ?? '',
        to: (a.steps[s.key] ?? '').toLowerCase(),
        pct,
        index: i,
      };
  });
  return best as { from: string; to: string; pct: number; index: number } | null;
}

function topProducts(report: Report): { name: string; quantity: number; salesKobo: number }[] {
  const top = report.totals.top;
  return Array.isArray(top)
    ? (top as { name: string; quantity: number; salesKobo: number }[]).filter(
        (p) => typeof p.name === 'string' && typeof p.quantity === 'number',
      )
    : [];
}

function byChannel(report: Report): { channel: string; succeeded: number; failed: number }[] {
  const rows = report.totals.byChannel;
  return Array.isArray(rows)
    ? (rows as { channel: string; succeeded: number; failed: number }[])
    : [];
}

const toggle = { table: a.viewTable, chart: a.viewChart };

/** The two charts of a tab. The exit tab's first slot is taken by the loss report for pilots. */
function charts(ctx: Ctx): [ReactNode, ReactNode] {
  const xHeader = a.x[ctx.range.granularity] ?? '';
  const bar = (
    key: string,
    title: string,
    sub: string,
    summary: string,
    format?: (n: number) => string,
  ) => (
    <Chart
      kind="bar"
      title={title}
      sub={sub}
      summary={summary}
      series={[toSeries(ctx, key)]}
      toggleLabels={toggle}
      xHeader={xHeader}
      {...(format === undefined ? {} : { format })}
    />
  );
  const line = (keys: string[], title: string, sub: string, summary: string) => (
    <Chart
      kind="line"
      title={title}
      sub={sub}
      summary={summary}
      series={keys.map((k) => toSeries(ctx, k))}
      toggleLabels={toggle}
      xHeader={xHeader}
    />
  );
  const sum = (key: string) => total(ctx.report, key) ?? 0;
  switch (ctx.tab) {
    case 'traffic': {
      const peak = peakOf(series(ctx.report, 'sessions'));
      return [
        bar(
          'sessions',
          ch.traffic(by(ctx)),
          ch.trafficSub,
          ch.trafficSummary(
            peak === null ? '' : bucketLabel(peak.x, ctx.range.granularity),
            peak?.y ?? 0,
          ),
        ),
        line(['sessions', 'visitors'], ch.visitors, ch.visitorsSub, ch.visitorsSummary),
      ];
    }
    case 'funnel': {
      const steps = funnelSteps(ctx.report);
      const drop = biggestDrop(steps);
      const rows: ChartRow[] = steps.map((s, i) => {
        const prev = steps[i - 1];
        const pct =
          prev === undefined || prev.value === 0
            ? null
            : Math.round((1 - s.value / prev.value) * 100);
        return {
          label: a.steps[s.key] ?? s.key,
          value: s.value,
          ...(pct === null ? {} : { note: ch.fromPrevious(Math.max(0, pct)) }),
          bad: drop?.index === i,
        };
      });
      return [
        <Chart
          key="funnel"
          kind="rows"
          title={ch.funnel}
          sub={ch.funnelSub}
          summary={ch.funnel}
          rows={rows}
          labelHeader={ch.funnelStep}
          valueHeader={ch.funnelValue}
          max={steps[0]?.value ?? 0}
        />,
        line(['sessions', 'paid'], ch.paidOverTime, ch.paidOverTimeSub, ch.paidOverTimeSummary),
      ];
    }
    case 'sales': {
      const before = series(ctx.previous, 'sales_kobo');
      const now = toSeries(ctx, 'sales_kobo', a.salesThis[ctx.period]);
      const prev: ChartSeries = {
        key: 'before',
        name: a.salesBefore[ctx.period],
        points: now.points.map((p, i) => ({ ...p, y: before[i]?.y ?? 0 })),
      };
      return [
        <Chart
          key="sales"
          kind="line"
          title={ch.sales(by(ctx))}
          sub={ch.salesSub(a.salesThis[ctx.period])}
          summary={ch.salesSummary(
            naira(sum('sales_kobo')),
            naira(total(ctx.previous, 'sales_kobo') ?? 0),
          )}
          series={ctx.previous === undefined ? [now] : [now, prev]}
          format={nairaShort}
          toggleLabels={toggle}
          xHeader={xHeader}
        />,
        bar('receipts', ch.receipts(by(ctx)), ch.receiptsSub, ch.receiptsSummary(sum('receipts'))),
      ];
    }
    case 'products': {
      const rows: ChartRow[] = topProducts(ctx.report).map((p) => ({
        label: p.name,
        value: p.quantity,
        note: naira(p.salesKobo),
      }));
      return [
        <Chart
          key="top"
          kind="rows"
          title={ch.topProducts}
          sub={ch.topProductsSub}
          summary={ch.topProducts}
          rows={rows}
          labelHeader={ch.product}
          valueHeader={ch.units}
        />,
        bar(
          'items_sold',
          ch.itemsSold(by(ctx)),
          ch.itemsSoldSub,
          ch.itemsSoldSummary(sum('items_sold')),
        ),
      ];
    }
    case 'exit':
      return [
        bar(
          'mismatches',
          ch.mismatches(by(ctx)),
          ch.mismatchesSub,
          ch.mismatchesSummary(sum('mismatches')),
        ),
        line(
          ['checks', 'flagged', 'mismatches'],
          ch.exitOverTime,
          ch.exitOverTimeSub,
          ch.exitOverTimeSummary,
        ),
      ];
    case 'payments': {
      const rows: ChartRow[] = byChannel(ctx.report).map((c) => {
        const all = c.succeeded + c.failed;
        const rate = all === 0 ? 0 : c.succeeded / all;
        return {
          label: a.channels[c.channel] ?? c.channel,
          value: rate * 100,
          display: all === 0 ? '—' : share(rate),
          note: ch.failedN(c.failed),
          bad: all > 0 && rate < 0.9,
        };
      });
      return [
        <Chart
          key="channels"
          kind="rows"
          title={ch.channels}
          sub={ch.channelsSub}
          summary={ch.channels}
          rows={rows}
          labelHeader={ch.method}
          valueHeader={ch.success}
          max={100}
        />,
        line(['succeeded', 'failed'], ch.payments, ch.paymentsSub, ch.paymentsSummary),
      ];
    }
    case 'shoppers': {
      const rows: ChartRow[] = ['registered', 'guest'].map((k) => ({
        label: a.series[k] ?? k,
        value: sum(k),
      }));
      return [
        <Chart
          key="mix"
          kind="rows"
          title={ch.shopperMix}
          sub={ch.shopperMixSub}
          summary={ch.shopperMix}
          rows={rows}
          labelHeader={ch.shopper}
          valueHeader={ch.baskets}
        />,
        line(
          ['registered', 'guest'],
          ch.shoppersOverTime,
          ch.shoppersOverTimeSub,
          ch.shoppersOverTimeSummary,
        ),
      ];
    }
    case 'support':
      return [
        line(['tickets', 'resolved'], ch.tickets, ch.ticketsSub, ch.ticketsSummary),
        bar('tickets', ch.ticketsBy(by(ctx)), ch.ticketsBySub, ch.ticketsBySummary(sum('tickets'))),
      ];
  }
}

function deltaOf(tile: Tile, period: Period) {
  const c = tile.change;
  if (c?.pct === undefined || c.pct === null) return undefined;
  const glyph: Glyph = c.pct > 0 ? 'chevron-up' : c.pct < 0 ? 'chevron-down' : 'info';
  // Good news in green; anything else stays neutral: the period in view includes today so far, so a
  // fall is often only the day not being over. Red is kept for thresholds (tile.alert).
  const good = c.pct !== 0 && c.pct > 0 === c.upIsGood;
  return {
    text: a.change(c.pct, a.previous[period]),
    glyph,
    tone: good ? ('good' as const) : ('neutral' as const),
  };
}

export function ReportPanel({
  tab,
  period,
  range,
  report,
  previous,
  loss,
  notes,
  breakdowns,
}: {
  tab: ReportTab;
  period: Period;
  range: Range;
  report: Report;
  previous: Report | undefined;
  /** The pilot loss report, shown above the exit tab's charts. */
  loss?: ReactNode;
  /** "What stands out", under the tiles. */
  notes?: ReactNode;
  /** The tab's breakdowns, under the charts. */
  breakdowns?: ReactNode;
}) {
  const ctx: Ctx = { tab, period, range, report, previous };
  const list = tiles(ctx);
  const [first, second] = charts(ctx);
  return (
    <div className="flex flex-col gap-4 xl:gap-6">
      <div
        className={
          list.length === 4
            ? 'grid grid-cols-2 gap-4 xl:grid-cols-4'
            : list.length === 3
              ? 'grid grid-cols-2 gap-4 xl:grid-cols-3'
              : 'grid grid-cols-2 gap-4'
        }
      >
        {list.map((tile) => {
          const delta = deltaOf(tile, period);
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
              href={tile.href}
              alert={tile.alert === true}
              renderLink={link}
            />
          );
        })}
      </div>
      {notes}
      {loss}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
        {first}
        {second}
      </div>
      {breakdowns}
    </div>
  );
}
