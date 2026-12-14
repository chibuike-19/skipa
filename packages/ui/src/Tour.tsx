// Tour coach mark (canvas Tour, D-22): a spotlight on the real screen element and a card beside it.
// Step 0 is the welcome card (no spotlight); steps 1…total point at targets. Skip tour on every step
// but the last; Escape skips. Radix Dialog moves focus into the card, keeps it there and returns it
// on close (NF-30, brief §8.4). With reduced motion nothing animates (tokens.css).
import * as Dialog from '@radix-ui/react-dialog';
import { useCallback, useLayoutEffect, useState, type ReactNode } from 'react';

import { usePortalContainer } from './BrandScope.tsx';
import { Button } from './Button.tsx';
import { cx } from './cx.ts';
import { useReturnFocus } from './focus.ts';
import { Icon, type Glyph } from './Icon.tsx';
import { PHONE, useMedia } from './useMedia.ts';

export interface TourCopy {
  skip: string;
  back: string;
  next: string;
  done: string;
  /** Step 0's counter, e.g. "Quick tour · 30 seconds". */
  intro: string;
  /** "1 of 4" */
  counter: (step: number, total: number) => string;
}

export interface TourProps {
  open: boolean;
  /** 0 is the welcome card; 1…total are the spotlit steps. */
  step: number;
  total: number;
  /** CSS selector of the element to spotlight; none (or not found) shows a plain scrim. */
  target?: string;
  title: ReactNode;
  body: ReactNode;
  /** Welcome card only. */
  icon?: Glyph;
  /** Primary button label; defaults to Next, or Done on the last step. */
  nextLabel?: string;
  /** A second choice beside the primary one, e.g. "Not now" on the welcome card. */
  altLabel?: string;
  onAlt?: () => void;
  onNext: () => void;
  onBack: () => void;
  /** Skip tour, Escape, or closing the dialog. */
  onSkip: () => void;
  copy: TourCopy;
  /** Dashboard sizes (canvas `large`). */
  large?: boolean;
}

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Space around the spotlit element, px. */
const PAD = 6;
const GAP = 16;
const MARGIN = 16;
/** Card height used to decide above or below before it has been measured. */
const CARD_GUESS = 240;

function useTargetRect(selector: string | undefined, open: boolean): Rect | null {
  const [rect, setRect] = useState<Rect | null>(null);
  const measure = useCallback(() => {
    const el = selector === undefined ? null : document.querySelector(selector);
    if (el === null) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setRect({
      top: r.top - PAD,
      left: r.left - PAD,
      width: r.width + PAD * 2,
      height: r.height + PAD * 2,
    });
  }, [selector]);
  useLayoutEffect(() => {
    if (!open) return;
    const el = selector === undefined ? null : document.querySelector(selector);
    el?.scrollIntoView({ block: 'center', inline: 'nearest' });
    // Measure on the next frame, once the scroll has settled.
    const frame = requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, selector, measure]);
  return rect;
}

export function Tour({
  open,
  step,
  total,
  target,
  title,
  body,
  icon,
  nextLabel,
  altLabel,
  onAlt,
  onNext,
  onBack,
  onSkip,
  copy,
  large = false,
}: TourProps) {
  const container = usePortalContainer();
  const focus = useReturnFocus();
  const intro = step === 0;
  const last = step === total;
  const spot = useTargetRect(intro ? undefined : target, open);

  const viewport = typeof window === 'undefined' ? 800 : window.innerHeight;
  const below = spot === null || spot.top + spot.height + GAP + CARD_GUESS <= viewport;
  // On a phone a dashboard block can fill the screen, with no room on either side: the card then
  // sits over its foot, with no arrow.
  const phone = useMedia(PHONE);
  const over = large && phone && spot !== null && !below && spot.top - GAP < CARD_GUESS;
  const cardStyle =
    spot === null
      ? { top: '50%', transform: 'translateY(-50%)' }
      : over
        ? { bottom: MARGIN }
        : below
          ? { top: spot.top + spot.height + GAP }
          : { bottom: viewport - spot.top + GAP };
  // The arrow points at the middle of the spotlit element, kept inside the card's corners.
  const arrowLeft =
    spot === null
      ? 0
      : Math.max(
          MARGIN + 12,
          Math.min(spot.left + spot.width / 2, window.innerWidth - MARGIN - 28),
        ) -
        MARGIN -
        8;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onSkip();
      }}
    >
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="fixed inset-0 z-40">
          {spot === null ? (
            <span aria-hidden className="absolute inset-0 bg-scrim" />
          ) : (
            <span
              aria-hidden
              className="absolute rounded-lg shadow-[0_0_0_3px_var(--white),0_0_0_9999px_var(--color-bg-scrim)]"
              style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }}
            />
          )}
        </Dialog.Overlay>
        <Dialog.Content
          {...focus}
          aria-describedby="sk-tour-body"
          style={cardStyle}
          className={cx(
            'sk fixed inset-x-4 z-50 mx-auto flex max-w-[448px] flex-col gap-[10px] rounded-lg bg-surface font-ui text-primary shadow-4 outline-none',
            large ? 'px-[22px] py-5' : 'px-[18px] py-4',
          )}
        >
          {spot !== null && !over && (
            <span
              aria-hidden
              className={cx(
                'absolute size-[16px] rotate-45 rounded-[3px] bg-surface',
                below ? '-top-2' : '-bottom-2',
              )}
              style={{ left: arrowLeft }}
            />
          )}
          <div className="flex items-center justify-between gap-3">
            <span className={cx(large ? 't-d-caption' : 't-caption', 'font-semibold text-muted')}>
              {intro ? copy.intro : copy.counter(step, total)}
            </span>
            {!intro && !last && (
              <button
                type="button"
                onClick={onSkip}
                className={cx(
                  'min-h-[40px] cursor-pointer border-0 bg-transparent px-0 font-semibold text-secondary underline underline-offset-3',
                  large ? 'text-[13px]/[20px]' : 'text-[14px]/[20px]',
                )}
              >
                {copy.skip}
              </button>
            )}
          </div>
          {intro && icon !== undefined && (
            <span className="flex size-[48px] items-center justify-center rounded-[14px] bg-brand-primary-subtle text-brand-primary">
              <Icon glyph={icon} size={26} />
            </span>
          )}
          <Dialog.Title className={cx(large ? 't-d-h3' : 't-h3', 'm-0')}>{title}</Dialog.Title>
          <Dialog.Description
            id="sk-tour-body"
            className={cx(large ? 't-d-body' : 't-body', 'm-0 text-secondary')}
          >
            {body}
          </Dialog.Description>
          {!intro && (
            <div aria-hidden className="flex gap-[6px]">
              {Array.from({ length: total }, (_, i) => (
                <span
                  key={i}
                  className={cx(
                    'h-[8px] rounded-[4px]',
                    i + 1 === step ? 'w-[20px] bg-brand-primary' : 'w-[8px] bg-(--sand-300)',
                  )}
                />
              ))}
            </div>
          )}
          <div className="flex items-center justify-end gap-2">
            {step > 1 && (
              <Button
                variant="tertiary"
                size={large ? 'sm' : 'md'}
                label={copy.back}
                onClick={onBack}
              />
            )}
            {altLabel !== undefined && onAlt !== undefined && (
              <Button
                variant="tertiary"
                size={large ? 'sm' : 'md'}
                label={altLabel}
                onClick={onAlt}
              />
            )}
            <Button
              size={large ? 'sm' : 'md'}
              label={nextLabel ?? (last ? copy.done : copy.next)}
              {...(intro || last ? {} : { iconRight: 'arrow-right' as const })}
              onClick={onNext}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
