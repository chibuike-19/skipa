// ProductRow (canvas C-Shopper · ProductRow, SH-F03 03.6): a cart line with its quantity stepper.
// States: default; price-changed (warning border, old total struck through, "Price went up ₦250");
// paused (price being updated: muted, "Pay at the till", Remove); removed (one line with Undo).
import { Button } from './Button.tsx';
import { Stepper } from './Control.tsx';
import { cx } from './cx.ts';
import { Icon } from './Icon.tsx';

export type ProductRowState = 'default' | 'price-changed' | 'paused' | 'removed';

export interface ProductRowCopy {
  /** "₦3,200 each" */
  each: (unit: string) => string;
  /** "Vegetable oil 1 L removed" */
  removed: (name: string) => string;
  undo: string;
  remove: string;
  quantity: (name: string) => string;
  removeItem: string;
  oneFewer: string;
  oneMore: string;
}

export interface ProductRowProps {
  state?: ProductRowState;
  name: string;
  /** "₦3,200" */
  unit: string;
  /** "₦6,400" */
  total: string;
  /** Price-changed: the total at the old price. */
  oldTotal?: string;
  /** Price-changed or paused: the chip text ("Price went up ₦250"). */
  note?: string;
  quantity: number;
  onQuantity: (quantity: number) => void;
  /** The + is off at the cart's item limit. */
  atMax?: boolean;
  onRemove?: () => void;
  onUndo?: () => void;
  copy: ProductRowCopy;
  className?: string;
}

export function ProductRow({
  state = 'default',
  name,
  unit,
  total,
  oldTotal,
  note,
  quantity,
  onQuantity,
  atMax = false,
  onRemove,
  onUndo,
  copy,
  className,
}: ProductRowProps) {
  if (state === 'removed')
    return (
      <div
        role="status"
        className={cx(
          'sk flex min-h-[64px] items-center justify-between gap-3 rounded-lg bg-sunken py-2 pr-2 pl-4 font-ui text-primary',
          className,
        )}
      >
        <span className="t-body">{copy.removed(name)}</span>
        {onUndo !== undefined && <Button variant="tertiary" label={copy.undo} onClick={onUndo} />}
      </div>
    );
  const changed = state === 'price-changed';
  const paused = state === 'paused';
  return (
    <div
      className={cx(
        'sk flex flex-col gap-2 rounded-lg bg-surface py-3 pr-2 pl-4 font-ui text-primary',
        changed ? 'border-2 border-status-warning' : 'border border-subtle',
        className,
      )}
    >
      <div className="flex justify-between gap-3 pr-2">
        <span className={cx('t-body-strong', paused && 'text-muted')}>{name}</span>
        <span className="flex flex-col items-end">
          <span className={cx('t-money whitespace-nowrap', paused && 'text-muted')}>{total}</span>
          {changed && oldTotal !== undefined && <s className="t-caption text-muted">{oldTotal}</s>}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-[6px]">
          <span className="t-caption text-muted">{copy.each(unit)}</span>
          {(changed || paused) && note !== undefined && (
            <span className="t-micro inline-flex items-center gap-1 self-start rounded-pill bg-status-warning-bg px-2 py-[3px] text-status-warning-text">
              <Icon glyph={paused ? 'clock' : 'tag'} size={14} />
              {note}
            </span>
          )}
        </div>
        {paused ? (
          onRemove !== undefined && (
            <Button variant="tertiary" label={copy.remove} onClick={onRemove} />
          )
        ) : (
          <Stepper
            value={quantity}
            onChange={onQuantity}
            atMax={atMax}
            labels={{
              group: copy.quantity(name),
              remove: copy.removeItem,
              less: copy.oneFewer,
              more: copy.oneMore,
            }}
          />
        )}
      </div>
    </div>
  );
}
