// The breakdowns beside each analytics tab's charts (SD-Analytics, gaps 52–59) and "What stands
// out" (gap 60). Every figure and note is the API's (`totals` lists and `insights`); the dashboard
// only labels them and, for shares, divides one by the total.
import { Chart, Icon, Table, cx, type ChartRow, type TableColumn } from '@skipa/ui';
import type { ReactNode } from 'react';

import { en } from '../../i18n/en.ts';
import { naira, watWhen } from '../../lib/format.ts';
import { nairaShort, share } from './Report.tsx';
import { total, type Report, type ReportTab } from './analytics.ts';

const b = en.analytics.breakdowns;

export interface Insight {
  metric: string;
  change: number;
  tone: 'good' | 'bad';
  text: string;
}

/** The API's notes, at most 3 (ReportInsight). */
export function insightsOf(report: Report): Insight[] {
  const list = (report as { insights?: unknown }).insights;
  return Array.isArray(list) ? (list as Insight[]).filter((i) => typeof i.text === 'string') : [];
}

export function Notes({ report }: { report: Report }) {
  const notes = insightsOf(report);
  if (notes.length === 0) return null;
  return (
    <section aria-labelledby="stands-out" className="flex flex-col gap-3">
      <h2 id="stands-out" className="t-d-h3 m-0">
        {en.analytics.notes.title}
      </h2>
      <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 xl:grid-cols-3">
        {notes.map((n) => (
          <li
            key={n.metric}
            className={cx(
              'flex items-start gap-3 rounded-lg border-l-4 bg-surface px-4 py-3',
              n.tone === 'good' ? 'border-status-success' : 'border-status-error',
            )}
          >
            <Icon
              glyph={n.change > 0 ? 'chevron-up' : 'chevron-down'}
              size={18}
              className={n.tone === 'good' ? 'text-status-success-text' : 'text-status-error-text'}
            />
            <span className="flex flex-col gap-[2px]">
              <span className="sr-only">
                {n.tone === 'good' ? en.analytics.notes.good : en.analytics.notes.bad}:
              </span>
              <span className="t-d-body">{n.text}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A list in the totals, or [] when absent. */
function list<T>(report: Report, key: string): T[] {
  const v = report.totals[key];
  return Array.isArray(v) ? (v as T[]) : [];
}

/** Labels a code from a map, or shows it as sent ("Insufficient Funds"). */
const label = (map: Record<string, string>, code: string) => map[code] ?? code;

function Rows({
  title,
  sub,
  header,
  rows,
  format,
  max,
}: {
  title: string;
  sub: string;
  header: string;
  rows: ChartRow[];
  format?: (n: number) => string;
  max?: number;
}) {
  const empty = rows.every((r) => r.value === 0);
  return (
    <Chart
      kind="rows"
      title={title}
      sub={empty ? b.none : sub}
      summary={title}
      rows={empty ? [] : rows}
      labelHeader={header}
      valueHeader={b.count}
      {...(format === undefined ? {} : { format })}
      {...(max === undefined ? {} : { max })}
    />
  );
}

/** Counts with their share of the whole, largest first as the API sends them. */
const counted = <T,>(items: T[], name: (x: T) => string, n: (x: T) => number): ChartRow[] => {
  const all = items.reduce((s, x) => s + n(x), 0);
  return items.map((x) => ({ label: name(x), value: n(x), note: b.share(n(x), all) }));
};

interface Comment {
  receiptNumber: string;
  branchName: string;
  score: number;
  comment: string;
  ratedAt: string;
  shopperLabel: string;
}

function Comments({ report, now }: { report: Report; now: Date }) {
  const c = b.comments;
  const rows = list<Comment>(report, 'comments');
  const columns: TableColumn<Comment>[] = [
    { id: 'comment', header: c.comment, cell: (x) => `“${x.comment}”` },
    {
      id: 'rating',
      header: c.rating,
      align: 'right',
      cell: (x) => (
        <span className={cx(x.score <= 2 && 'text-status-error-text')}>{String(x.score)}</span>
      ),
    },
    {
      id: 'who',
      header: c.who,
      cell: (x) => (
        <span className="flex flex-col">
          <span>{x.shopperLabel}</span>
          <span className="t-d-caption text-muted">{x.branchName}</span>
        </span>
      ),
    },
    {
      id: 'when',
      header: c.when,
      cell: (x) => (
        <span className="flex flex-col">
          <span>{watWhen(x.ratedAt, now)}</span>
          <span className="t-d-caption text-muted">{x.receiptNumber}</span>
        </span>
      ),
    },
  ];
  return (
    <section aria-labelledby="comments" className="flex flex-col gap-2 xl:col-span-2">
      <div className="flex flex-col gap-[2px]">
        <h2 id="comments" className="t-d-h3 m-0">
          {c.title}
        </h2>
        <span className="t-d-caption text-muted">{c.sub}</span>
      </div>
      <Table
        caption={c.caption}
        columns={columns}
        rows={rows}
        rowKey={(x) => `${x.receiptNumber}${x.ratedAt}`}
        minWidth={640}
        empty={<span className="t-d-body text-muted">{c.none}</span>}
      />
    </section>
  );
}

/** The breakdown cards for a tab, or null when it has none. */
function cards(tab: ReportTab, report: Report, now: Date): ReactNode[] {
  const t = (key: string) => total(report, key) ?? 0;
  switch (tab) {
    case 'traffic':
      return [
        <Rows
          key="qr"
          title={b.qr.title}
          sub={b.qr.sub}
          header={b.qr.label}
          rows={counted(
            list<{ location: string | null; sessions: number }>(report, 'byQrLocation'),
            (x) => x.location ?? b.qr.unnamed,
            (x) => x.sessions,
          )}
        />,
      ];
    case 'funnel':
      return [
        <Rows
          key="reasons"
          title={b.abandon.title}
          sub={b.abandon.sub}
          header={b.abandon.label}
          rows={counted(
            list<{ reason: string; sessions: number }>(report, 'abandonReasons'),
            (x) => label(b.abandon.reasons, x.reason),
            (x) => x.sessions,
          )}
        />,
        <Rows
          key="screens"
          title={b.screens.title}
          sub={b.screens.sub}
          header={b.screens.label}
          rows={counted(
            list<{ screen: string; sessions: number }>(report, 'abandonedAt'),
            (x) => label(b.screens.names, x.screen),
            (x) => x.sessions,
          )}
        />,
        <Rows
          key="visitors"
          title={b.visitors.title}
          sub={b.visitors.sub}
          header={b.visitors.label}
          rows={counted(
            [
              { k: b.visitors.new, n: t('new_visitors') },
              { k: b.visitors.returning, n: t('returning_visitors') },
            ],
            (x) => x.k,
            (x) => x.n,
          )}
        />,
      ];
    case 'sales':
      return [
        <Rows
          key="category"
          title={b.category.title}
          sub={b.category.sub}
          header={b.category.label}
          format={nairaShort}
          rows={list<{ category: string; salesKobo: number; items: number }>(
            report,
            'byCategory',
          ).map((x) => ({
            label: x.category,
            value: x.salesKobo,
            display: nairaShort(x.salesKobo),
            note: b.category.items(x.items),
          }))}
        />,
      ];
    case 'products':
      return [
        <Rows
          key="not-found"
          title={b.notFound.title}
          sub={b.notFound.sub(t('not_found_scans'))}
          header={b.notFound.label}
          rows={list<{ barcode: string; scans: number; typed: boolean }>(report, 'notFound').map(
            (x) => ({
              label: x.barcode,
              value: x.scans,
              ...(x.typed ? { note: b.notFound.typed } : {}),
            }),
          )}
        />,
        <Rows
          key="not-included"
          title={b.notIncluded.title}
          sub={b.notIncluded.sub(t('not_included_scans'))}
          header={b.notIncluded.label}
          rows={list<{
            barcode: string;
            reason: string;
            productName: string | null;
            scans: number;
          }>(report, 'notIncluded').map((x) => ({
            label: x.productName ?? x.barcode,
            value: x.scans,
            note: label(b.notIncluded.reasons, x.reason),
          }))}
        />,
      ];
    case 'exit':
      return [
        <Rows
          key="checker"
          title={b.checker.title}
          sub={b.checker.sub}
          header={b.checker.label}
          rows={list<{ name: string; checks: number; mismatchRate: number | null }>(
            report,
            'byChecker',
          ).map((x) => ({
            label: x.name,
            value: (x.mismatchRate ?? 0) * 100,
            display: x.mismatchRate === null ? '—' : share(x.mismatchRate),
            note: b.checker.checks(x.checks),
            bad: (x.mismatchRate ?? 0) > 0.02,
          }))}
        />,
        <Rows
          key="reason"
          title={b.mismatch.title}
          sub={b.mismatch.sub}
          header={b.mismatch.label}
          rows={counted(
            list<{ reason: string; mismatches: number }>(report, 'byReason'),
            (x) => label(b.mismatch.reasons, x.reason),
            (x) => x.mismatches,
          )}
        />,
      ];
    case 'payments':
      return [
        <Rows
          key="failures"
          title={b.failures.title}
          sub={b.failures.sub}
          header={b.failures.label}
          rows={counted(
            list<{ reason: string; attempts: number }>(report, 'failureReasons'),
            (x) => x.reason,
            (x) => x.attempts,
          )}
        />,
        <Rows
          key="money"
          title={b.money.title}
          sub={b.money.sub}
          header={b.money.label}
          rows={[
            { label: b.money.refunds, value: t('refunds'), note: naira(t('refunds_kobo')) },
            {
              label: b.money.chargebacks,
              value: t('chargebacks'),
              note: naira(t('chargebacks_kobo')),
            },
            { label: b.money.lost, value: t('chargebacks_lost'), bad: t('chargebacks_lost') > 0 },
          ]}
        />,
      ];
    case 'shoppers':
      return [
        <Rows
          key="ratings"
          title={b.ratings.title}
          sub={b.ratings.sub(total(report, 'average_rating'), t('ratings'))}
          header={b.ratings.label}
          rows={counted(
            list<{ score: number; ratings: number }>(report, 'byRating'),
            (x) => b.ratings.stars(x.score),
            (x) => x.ratings,
          )}
        />,
        <Comments key="comments" report={report} now={now} />,
      ];
    case 'support':
      return [
        <Rows
          key="category"
          title={b.ticketCategory.title}
          sub={b.ticketCategory.sub}
          header={b.ticketCategory.label}
          rows={counted(
            list<{ category: string; tickets: number }>(report, 'byCategory'),
            (x) => label(en.support.categories, x.category),
            (x) => x.tickets,
          )}
        />,
        <Rows
          key="reply"
          title={b.reply.title}
          sub={b.reply.sub}
          header={b.reply.label}
          rows={list<{ branchName: string; tickets: number; medianFirstReplyMin: number | null }>(
            report,
            'byBranch',
          ).map((x) => ({
            label: x.branchName,
            value: x.medianFirstReplyMin ?? 0,
            display: x.medianFirstReplyMin === null ? '—' : b.reply.minutes(x.medianFirstReplyMin),
            note: b.reply.tickets(x.tickets),
            bad: (x.medianFirstReplyMin ?? 0) > 15,
          }))}
        />,
      ];
  }
}

export function Breakdowns({ tab, report, now }: { tab: ReportTab; report: Report; now: Date }) {
  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
      {cards(tab, report, now)}
    </div>
  );
}
