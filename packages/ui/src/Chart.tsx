// Charts (canvas Chart: line, bar, funnel; SD-Analytics). Drawn with SVG and CSS rather than a chart
// library, so the dashboards stay inside their bundle budget (brief §12). Every chart can be read as
// a table ("View as table"), and has a one-sentence summary for screen readers (WCAG 2.2 AA, brief
// §13). Series colours are the chart tokens.
import { useState, type ReactNode } from 'react';

import { Button } from './Button.tsx';
import { cx } from './cx.ts';
import { Table, type TableColumn } from './Table.tsx';

export interface ChartPoint {
  /** The bucket key: a WAT date, or a date and hour. */
  x: string;
  /** How the bucket is labelled: a weekday and date, or an hour. */
  label: string;
  y: number;
}

export interface ChartSeries {
  key: string;
  name: string;
  points: ChartPoint[];
}

export interface ChartRow {
  label: string;
  value: number;
  /** The value as shown; the formatted value when absent. */
  display?: string;
  note?: string;
  /** Drawn in the error colour (a drop or a figure over its limit). */
  bad?: boolean;
}

interface Common {
  title: string;
  sub?: string;
  /** One sentence saying what the chart shows, for screen readers. */
  summary: string;
  format?: (value: number) => string;
  /** Under the title, on the right: a legend or a link. */
  aside?: ReactNode;
  className?: string;
}

export type ChartProps = Common &
  (
    | {
        kind: 'bar' | 'line';
        series: ChartSeries[];
        /** "View as table" and "View as chart". */
        toggleLabels: { table: string; chart: string };
        /** Header of the table's first column ("Day", "Hour"). */
        xHeader: string;
      }
    | { kind: 'rows'; rows: ChartRow[]; labelHeader: string; valueHeader: string; max?: number }
  );

// The token file's chart colours (always defined, unlike theme variables no utility uses). SVG
// presentation attributes don't resolve var(), so colours go through `style`.
const COLOURS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)'] as const;
const GRID = 'var(--chart-grid)';
const MUTED = 'var(--color-text-muted)';
const plain = (n: number) => n.toLocaleString('en-NG');

/** A round axis maximum at or above `value`: 1, 2, 2.5 or 5 times a power of ten. */
export function niceMax(value: number): number {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * power >= value) return m * power;
  return 10 * power;
}

/**
 * The axis maximum for these values. Ticks sit at thirds, so whole counts below 3 get an axis of 3
 * (an axis of 2 would read "2, 1, 1, 0" once the ticks are rounded).
 */
function axisMax(values: readonly number[]): number {
  const top = Math.max(0, ...values);
  return values.every(Number.isInteger) && top > 0 && top < 3 ? 3 : niceMax(top);
}

/** Which of `count` x labels to show so that about `room` fit. */
const shownEvery = (count: number, room: number) => Math.max(1, Math.ceil(count / room));

function Bars({ series, format }: { series: ChartSeries; format: (n: number) => string }) {
  const points = series.points;
  const max = axisMax(points.map((p) => p.y));
  const peak = points.reduce((best, p, i) => ((points[best]?.y ?? -1) < p.y ? i : best), 0);
  // About 8 labels, as on line charts: "Thu 26" needs about three to four bars' room at 30 days.
  const every = shownEvery(points.length, 8);
  const ticks = [max, (max * 2) / 3, max / 3, 0];
  return (
    <div aria-hidden className="grid grid-cols-[48px_minmax(0,1fr)] gap-2">
      <div className="t-d-caption flex h-[200px] flex-col justify-between text-right text-muted">
        {ticks.map((t) => (
          <span key={t}>{format(Math.round(t))}</span>
        ))}
      </div>
      <div className="flex min-w-0 flex-col">
        <div className="flex h-[200px] items-end gap-[2px] border-b border-strong bg-[linear-gradient(var(--chart-grid)_1px,transparent_1px)] bg-size-[100%_66.6px]">
          {points.map((p, i) => (
            <span key={p.x} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              {i === peak && p.y > 0 && (
                <span className="t-d-caption font-bold whitespace-nowrap">{format(p.y)}</span>
              )}
              <span
                className={cx(
                  'w-[70%] max-w-[32px] rounded-t-[4px]',
                  i === peak ? 'bg-(--chart-1)' : 'bg-(--chart-1-soft)',
                )}
                style={{ height: `${String((p.y / max) * 100)}%` }}
              />
            </span>
          ))}
        </div>
        <div className="flex gap-[2px]">
          {points.map((p, i) => (
            // Centred and free to spill over: with many bars only every few are labelled, so a label
            // wider than its bar takes the blank room either side instead of being cut.
            <span
              key={p.x}
              className="t-d-caption flex min-w-0 flex-1 justify-center whitespace-nowrap text-muted"
            >
              {i % every === 0 && (
                <span className={cx(i % (every * 2) !== 0 && 'max-md:hidden')}>{p.label}</span>
              )}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

const W = 520;
const H = 240;
const LEFT = 52;
const BOTTOM = 24;
/** The drawing shrinks to a phone's width, so its words are set larger to stay readable. */
const PHONE_TEXT = 'max-md:text-[18px]';

function Lines({ series, format }: { series: ChartSeries[]; format: (n: number) => string }) {
  const first = series[0]?.points ?? [];
  const max = axisMax(series.flatMap((s) => s.points.map((p) => p.y)));
  const plotW = W - LEFT - 8;
  const plotH = H - BOTTOM - 8;
  const xOf = (i: number) =>
    LEFT + (first.length <= 1 ? plotW / 2 : (i / (first.length - 1)) * plotW);
  const yOf = (y: number) => 8 + plotH - (y / max) * plotH;
  const every = shownEvery(first.length, 8);
  const ticks = [0, 1, 2, 3].map((i) => (max * i) / 3);
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${String(W)} ${String(H)}`}
      className="block h-auto w-full overflow-visible"
    >
      {ticks.map((t) => (
        <g key={t}>
          <line
            x1={LEFT}
            x2={W - 8}
            y1={yOf(t)}
            y2={yOf(t)}
            style={{ stroke: GRID }}
            strokeWidth={1}
          />
          <text
            x={LEFT - 8}
            y={yOf(t) + 4}
            textAnchor="end"
            fontSize={12}
            className={PHONE_TEXT}
            style={{ fill: MUTED }}
          >
            {format(Math.round(t))}
          </text>
        </g>
      ))}
      {first.map((p, i) =>
        i % every === 0 ? (
          <text
            key={p.x}
            x={xOf(i)}
            y={H - 6}
            textAnchor="middle"
            fontSize={12}
            className={cx(
              PHONE_TEXT,
              'max-md:translate-y-2',
              i % (every * 2) !== 0 && 'max-md:hidden',
            )}
            style={{ fill: MUTED }}
          >
            {p.label}
          </text>
        ) : null,
      )}
      {series.map((s, n) => (
        <g key={s.key}>
          <polyline
            fill="none"
            style={{ stroke: COLOURS[n % COLOURS.length] }}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            points={s.points.map((p, i) => `${String(xOf(i))},${String(yOf(p.y))}`).join(' ')}
          />
          {s.points.length <= 31 &&
            s.points.map((p, i) => (
              <circle
                key={p.x}
                cx={xOf(i)}
                cy={yOf(p.y)}
                r={3}
                style={{ fill: COLOURS[n % COLOURS.length] }}
              />
            ))}
        </g>
      ))}
    </svg>
  );
}

function Legend({ series }: { series: ChartSeries[] }) {
  if (series.length < 2) return null;
  return (
    <span aria-hidden className="t-d-caption flex flex-wrap gap-4 text-secondary">
      {series.map((s, n) => (
        <span key={s.key} className="inline-flex items-center gap-[6px]">
          <span
            className="h-[3px] w-[16px] rounded-full"
            style={{ background: COLOURS[n % COLOURS.length] }}
          />
          {s.name}
        </span>
      ))}
    </span>
  );
}

function Rows({
  rows,
  format,
  labelHeader,
  valueHeader,
  max,
}: {
  rows: ChartRow[];
  format: (n: number) => string;
  labelHeader: string;
  valueHeader: string;
  max?: number;
}) {
  const top = max ?? Math.max(0, ...rows.map((r) => r.value));
  return (
    <div role="table" className="flex flex-col gap-2">
      <div role="row" className="sr-only">
        <span role="columnheader">{labelHeader}</span>
        <span role="columnheader">{valueHeader}</span>
      </div>
      {rows.map((r) => (
        <div
          role="row"
          key={r.label}
          className="grid grid-cols-[minmax(120px,200px)_minmax(0,1fr)_104px] items-center gap-3 max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-1"
        >
          <span role="rowheader" className="t-d-body truncate max-md:whitespace-normal">
            {r.label}
          </span>
          <span
            aria-hidden
            className="h-[20px] rounded-r-[4px] bg-(--sand-100) max-md:order-last max-md:col-span-2 max-md:h-[12px]"
          >
            <span
              className={cx(
                'block h-[20px] rounded-r-[4px] max-md:h-[12px]',
                r.bad === true ? 'bg-status-error' : 'bg-(--chart-1)',
              )}
              style={{ width: `${String(top > 0 ? (r.value / top) * 100 : 0)}%` }}
            />
          </span>
          <span role="cell" className="t-d-label flex flex-col text-right tabular-nums">
            <span>{r.display ?? format(r.value)}</span>
            {r.note !== undefined && (
              <span
                className={cx(
                  't-d-caption font-medium',
                  r.bad === true ? 'text-status-error-text' : 'text-muted',
                )}
              >
                {r.note}
              </span>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

export function Chart(props: ChartProps) {
  const { title, sub, summary, aside, className } = props;
  const format = props.format ?? plain;
  const [asTable, setAsTable] = useState(false);

  const body = () => {
    if (props.kind === 'rows')
      return (
        <Rows
          rows={props.rows}
          format={format}
          labelHeader={props.labelHeader}
          valueHeader={props.valueHeader}
          {...(props.max === undefined ? {} : { max: props.max })}
        />
      );
    if (asTable) {
      const first = props.series[0]?.points ?? [];
      const columns: TableColumn<number>[] = [
        { id: 'x', header: props.xHeader, cell: (i) => first[i]?.label ?? '' },
        ...props.series.map((s) => ({
          id: s.key,
          header: s.name,
          align: 'right' as const,
          cell: (i: number) => format(s.points[i]?.y ?? 0),
        })),
      ];
      return (
        <Table
          caption={title}
          columns={columns}
          rows={first.map((_, i) => i)}
          rowKey={(i) => first[i]?.x ?? String(i)}
        />
      );
    }
    return (
      <div role="img" aria-label={summary}>
        {props.kind === 'bar' && props.series[0] !== undefined ? (
          <Bars series={props.series[0]} format={format} />
        ) : (
          <Lines series={props.series} format={format} />
        )}
      </div>
    );
  };

  return (
    <figure
      aria-label={title}
      className={cx(
        'sk m-0 flex min-w-0 flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-[18px] font-ui text-primary',
        className,
      )}
    >
      <figcaption className="flex flex-wrap items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <span className="t-d-h3">{title}</span>
          {sub !== undefined && <span className="t-d-caption text-muted">{sub}</span>}
        </span>
        <span className="flex flex-wrap items-center gap-4">
          {props.kind === 'line' && !asTable && <Legend series={props.series} />}
          {aside}
          {props.kind !== 'rows' && (
            <Button
              variant="link"
              size="sm"
              label={asTable ? props.toggleLabels.chart : props.toggleLabels.table}
              onClick={() => {
                setAsTable((v) => !v);
              }}
            />
          )}
        </span>
      </figcaption>
      {body()}
    </figure>
  );
}
