// Table (canvas C-Dashboard · Table): toolbar, sortable header, row tones (new, selected,
// mismatch), footer (pagination). Presentational: dashboards feed rows from TanStack Table (F5).
// Scrolls sideways inside its box on tablets; on phones each row is a card (dashboard-phone.css). The
// roles are written out because laying a row out as a block drops them in Safari.
/* eslint-disable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role -- see above */
import type { ReactNode } from 'react';

import { cx } from './cx.ts';
import { Icon } from './Icon.tsx';

export interface TableColumn<Row> {
  id: string;
  header: string;
  align?: 'left' | 'right';
  cell: (row: Row) => ReactNode;
  /** Current sort of this column, when sortable. */
  sort?: 'ascending' | 'descending' | 'none';
  onSort?: () => void;
  /**
   * On a phone card: the title line, a full-width line (no label), or "label  value". Defaults to
   * the title for the first column and a full line for columns of buttons.
   */
  phone?: 'title' | 'full' | 'line';
}

const phoneLine = <Row,>(c: TableColumn<Row>, i: number) =>
  c.phone ?? (i === 0 ? 'title' : c.id === 'actions' || c.header === '' ? 'full' : 'line');

export type RowTone = 'new' | 'selected' | 'mismatch';

export interface TableProps<Row> {
  /** Accessible caption (visually hidden). */
  caption: string;
  columns: TableColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  rowTone?: (row: Row) => RowTone | undefined;
  onRowClick?: (row: Row) => void;
  toolbar?: ReactNode;
  footer?: ReactNode;
  /** Shown instead of rows when there are none. */
  empty?: ReactNode;
  minWidth?: number;
  className?: string;
}

const TONE: Record<RowTone, string> = {
  new: 'bg-status-info-bg',
  selected: 'bg-(--indigo-100) shadow-[inset_3px_0_0_var(--indigo-700)]',
  mismatch: 'bg-exit-mismatch-bg',
};
const MARKER: Partial<Record<RowTone, string>> = {
  new: 'bg-status-info',
  mismatch: 'bg-exit-mismatch',
};

export function Table<Row>({
  caption,
  columns,
  rows,
  rowKey,
  rowTone,
  onRowClick,
  toolbar,
  footer,
  empty,
  minWidth = 760,
  className,
}: TableProps<Row>) {
  return (
    <section
      className={cx(
        'sk overflow-hidden rounded-lg border border-subtle bg-surface font-ui text-primary',
        className,
      )}
    >
      {toolbar !== undefined && (
        <div className="flex flex-wrap items-center gap-2 border-b border-subtle px-4 py-3">
          {toolbar}
        </div>
      )}
      <div className="overflow-x-auto">
        <table
          role="table"
          className="sk-table t-d-table w-full border-collapse"
          style={{ minWidth }}
        >
          <caption className="sr-only">{caption}</caption>
          <thead role="rowgroup">
            <tr role="row" className="bg-sunken">
              {columns.map((c) => (
                <th
                  key={c.id}
                  role="columnheader"
                  scope="col"
                  aria-sort={c.sort}
                  className={cx(
                    'h-[44px] px-4 text-[12px]/[16px] font-semibold tracking-[0.04em] whitespace-nowrap text-secondary uppercase',
                    c.align === 'right' ? 'text-right' : 'text-left',
                  )}
                >
                  {c.onSort !== undefined ? (
                    <button
                      type="button"
                      onClick={c.onSort}
                      className="inline-flex items-center gap-1 border-0 bg-transparent p-0 [font:inherit] text-inherit uppercase"
                    >
                      {c.header}
                      {c.sort !== undefined && c.sort !== 'none' && (
                        <Icon
                          glyph={c.sort === 'descending' ? 'chevron-down' : 'chevron-up'}
                          size={14}
                        />
                      )}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.length === 0 && empty !== undefined ? (
              <tr role="row">
                <td role="cell" colSpan={columns.length}>
                  {empty}
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const tone = rowTone?.(row);
                return (
                  <tr
                    role="row"
                    key={rowKey(row)}
                    onClick={
                      onRowClick === undefined
                        ? undefined
                        : () => {
                            onRowClick(row);
                          }
                    }
                    className={cx(
                      'border-t border-subtle',
                      tone !== undefined ? TONE[tone] : 'hover:bg-sunken',
                      onRowClick !== undefined && 'cursor-pointer',
                    )}
                  >
                    {columns.map((c, i) => (
                      <td
                        role="cell"
                        key={c.id}
                        data-label={c.header}
                        data-phone={phoneLine(c, i)}
                        className={cx(
                          'px-4 py-3 whitespace-nowrap',
                          c.align === 'right' && 'text-right font-semibold',
                        )}
                      >
                        {i === 0 && tone !== undefined && MARKER[tone] !== undefined ? (
                          <span className="inline-flex items-center gap-2">
                            <span
                              aria-hidden
                              className={cx('h-[24px] w-[4px] rounded-[2px]', MARKER[tone])}
                            />
                            {c.cell(row)}
                          </span>
                        ) : (
                          <span className="sk-cell contents">{c.cell(row)}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {footer !== undefined && (
        <div className="flex justify-end border-t max-md:justify-start border-subtle px-4 py-3">
          {footer}
        </div>
      )}
    </section>
  );
}
