// A figure on a page (SD-Recon, SD-Shoppers): label, value and a line under it, with an optional
// good or bad tone.
import { cx } from '@skipa/ui';

export function Stat({
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  sub: string;
  tone?: 'good' | 'bad' | 'neutral';
}) {
  return (
    <div
      className={cx(
        'flex flex-col gap-[2px] rounded-lg border bg-surface px-[18px] py-[14px]',
        tone === 'bad' ? 'border-status-error' : 'border-subtle',
      )}
    >
      <span className="t-d-label text-secondary">{label}</span>
      <span className={cx('t-d-kpi', tone === 'bad' && 'text-status-error-text')}>{value}</span>
      <span
        className={cx(
          't-d-caption',
          tone === 'good'
            ? 'text-status-success-text'
            : tone === 'bad'
              ? 'text-status-error-text'
              : 'text-muted',
        )}
      >
        {sub}
      </span>
    </div>
  );
}
