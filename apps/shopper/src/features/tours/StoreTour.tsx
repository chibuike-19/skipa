// First store visit tour (SH-F11 store-1…, D-22, SH-31): on the scanner, in the store's brand,
// once per phone: what to scan, the running total, Pay. The canvas's fourth step points at Need
// help, which arrives with the help overlay (F3); it is added there.
import { Tour } from '@skipa/ui';
import { useEffect } from 'react';

import { en } from '../../i18n/en.ts';
import { tourFinished, useTour } from './useTour.ts';

const TARGETS = [
  undefined,
  '[data-scanner-frame]',
  '[data-cart-total]',
  '[data-cart-pay]',
] as const;
const TOTAL = TARGETS.length - 1;

/** Opens once `ready` is true (the scanner is on screen), unless this phone has seen it. */
export function StoreTour({
  ready,
  storeName,
  onOpenChange,
}: {
  ready: boolean;
  storeName: string;
  onOpenChange: (open: boolean) => void;
}) {
  const tour = useTour('store_first_visit', TOTAL);
  const { start, open } = tour;

  useEffect(() => {
    if (ready && !tourFinished('store_first_visit')) start(false, false);
  }, [ready, start]);

  useEffect(() => {
    onOpenChange(open);
  }, [open, onOpenChange]);

  const step = en.tour.store(storeName)[Math.max(0, tour.step - 1)];
  const target = TARGETS[tour.step];
  if (step === undefined) return null;
  return (
    <Tour
      open={tour.open}
      step={tour.step}
      total={TOTAL}
      {...(target === undefined ? {} : { target })}
      title={step.title}
      body={step.body}
      {...(tour.step === TOTAL ? { nextLabel: en.tour.startShopping } : {})}
      onNext={tour.next}
      onBack={tour.back}
      onSkip={tour.skip}
      copy={en.tour.copy}
    />
  );
}
