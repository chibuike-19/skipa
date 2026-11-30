// Star rating (canvas C-Shopper · Stars `rating`, SH-24): five 56 px stars as a radio group, so
// arrow keys move between them and screen readers hear "4 of 5, Good". The caption under them
// says what the chosen score means.
import * as Radio from '@radix-ui/react-radio-group';
import { useId } from 'react';

import { cx } from './cx.ts';
import { Icon } from './Icon.tsx';

export interface StarRatingProps {
  value: number | null;
  onChange: (value: number) => void;
  legend: string;
  /** Words for 1…5, e.g. Poor … Excellent. */
  words: readonly [string, string, string, string, string];
  /** Under the stars: "Tap a star", or what the score means. */
  caption: string;
  /** "4 of 5, Good" */
  starLabel: (score: number, word: string) => string;
  disabled?: boolean;
  className?: string;
}

export function StarRating({
  value,
  onChange,
  legend,
  words,
  caption,
  starLabel,
  disabled = false,
  className,
}: StarRatingProps) {
  const legendId = useId();
  return (
    <div className={cx('sk flex flex-col items-center gap-2 font-ui text-primary', className)}>
      <span id={legendId} className="t-h3 pb-2 text-center">
        {legend}
      </span>
      <Radio.Root
        aria-labelledby={legendId}
        orientation="horizontal"
        value={value === null ? '' : String(value)}
        onValueChange={(v) => {
          onChange(Number(v));
        }}
        disabled={disabled}
        className="flex gap-1"
      >
        {words.map((word, i) => {
          const score = i + 1;
          const on = value !== null && score <= value;
          return (
            <Radio.Item
              key={word}
              value={String(score)}
              aria-label={starLabel(score, word)}
              className={cx(
                'flex size-[56px] cursor-pointer items-center justify-center rounded-md border-0 bg-transparent outline-none focus-visible:shadow-focus disabled:cursor-not-allowed',
                on ? 'text-(--ochre-700)' : 'text-(--clay-500)',
              )}
            >
              <Icon glyph={on ? 'star-filled' : 'star'} size={40} />
            </Radio.Item>
          );
        })}
      </Radio.Root>
      <span aria-live="polite" className="t-caption min-h-[18px] text-muted">
        {caption}
      </span>
    </div>
  );
}
