// Skipa home tour (SH-F11 home-0…home-4): welcome, then the QR card and the three other tabs, in
// Skipa's brand. Starts once on a phone's first visit to Skipa home; replays from Profile.
import { Tour } from '@skipa/ui';
import { useEffect } from 'react';

import { en } from '../../i18n/en.ts';
import { tourFinished, useTour } from './useTour.ts';

const TARGETS = [
  undefined,
  '[data-tour="home-qr"]',
  'nav[aria-label="Skipa"] a[href="/stores"]',
  'nav[aria-label="Skipa"] a[href="/support"]',
  'nav[aria-label="Skipa"] a[href="/profile"]',
] as const;
const TOTAL = TARGETS.length - 1;

export function HomeTour({
  replay,
  onReplayStarted,
}: {
  replay: boolean;
  onReplayStarted: () => void;
}) {
  const tour = useTour('skipa_home', TOTAL);
  const { start } = tour;

  useEffect(() => {
    if (replay) {
      start(true);
      onReplayStarted();
    } else if (!tourFinished('skipa_home')) start(false);
    // Once per mount; `replay` arrives from the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay]);

  const step = en.tour.home[tour.step] ?? en.tour.home[0];
  const target = TARGETS[tour.step];
  return (
    <Tour
      open={tour.open}
      step={tour.step}
      total={TOTAL}
      {...(target === undefined ? {} : { target })}
      {...(tour.step === 0 ? { icon: 'scan' as const } : {})}
      title={step.title}
      body={step.body}
      {...('next' in step ? { nextLabel: step.next } : {})}
      {...('alt' in step ? { altLabel: step.alt, onAlt: tour.skip } : {})}
      onNext={tour.next}
      onBack={tour.back}
      onSkip={tour.skip}
      copy={en.tour.copy}
    />
  );
}
