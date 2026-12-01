// First-shift tour (SD-Tour ex-1…4, D-22, EX-12): four steps over the real scanner, Skip on every
// step, shown once the first time a checker signs in on this phone, and replayable from the shift
// summary ("Take the tour again"). Progress goes to PUT /v1/tours/exit_first_shift, and
// tour_started / tour_skipped / tour_completed to analytics with the step reached (AD §9.1).
import { Tour } from '@skipa/ui';
import { useCallback, useEffect, useState } from 'react';

import { track } from '../../analytics.ts';
import { api } from '../../api.ts';
import { en } from '../../i18n/en.ts';

const TOUR = 'exit_first_shift';
const TARGETS = ['[data-exit-frame]', '[data-exit-type]', '[data-exit-strip]', '[data-exit-name]'];
const TOTAL = TARGETS.length;

const key = (staffId: string) => `skipa.tour.${TOUR}.${staffId}`;

export function tourSeen(staffId: string): boolean {
  try {
    return localStorage.getItem(key(staffId)) !== null;
  } catch {
    return true;
  }
}

function save(
  staffId: string,
  status: 'seen' | 'skipped' | 'completed',
  step: number,
  replay: boolean,
) {
  try {
    localStorage.setItem(key(staffId), status);
  } catch {
    // Private mode: the tour may show again; nothing else depends on it.
  }
  void api
    .PUT('/v1/tours/{tourKey}', {
      params: { path: { tourKey: TOUR } },
      body: { status, stepReached: step, ...(replay ? { replay } : {}) },
    })
    .catch(() => undefined);
}

export function ExitTour({
  staffId,
  ready,
  replay,
  onOpenChange,
}: {
  staffId: string;
  /** The scanner is on screen. */
  ready: boolean;
  /** Opened from "Take the tour again". */
  replay: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // null until the checker moves; then the step shown, or -1 once finished.
  const [moved, setMoved] = useState<number | null>(null);
  // Read once: saving "seen" when it opens must not close it again.
  const [seenAtStart] = useState(() => tourSeen(staffId));
  const step = moved ?? (ready && (replay || !seenAtStart) ? 1 : 0);
  const open = step > 0;

  // Once per opening: when the tour first shows (a first shift, or "Take the tour again").
  const startedOpen = open && moved === null;
  useEffect(() => {
    if (!startedOpen) return;
    track('tour_started', { tour: TOUR, step_reached: 1, replay });
    if (!replay) save(staffId, 'seen', 1, false);
  }, [startedOpen, replay, staffId]);

  useEffect(() => {
    onOpenChange(open);
  }, [open, onOpenChange]);

  const finish = useCallback(
    (status: 'skipped' | 'completed') => {
      save(staffId, status, step, replay);
      track(status === 'completed' ? 'tour_completed' : 'tour_skipped', {
        tour: TOUR,
        step_reached: step,
        replay,
      });
      setMoved(-1);
    },
    [staffId, step, replay],
  );

  const copy = en.tour.steps[step - 1];
  if (step <= 0 || copy === undefined) return null;
  return (
    <Tour
      open
      step={step}
      total={TOTAL}
      target={TARGETS[step - 1] ?? ''}
      title={copy.title}
      body={copy.body}
      {...(step === TOTAL ? { nextLabel: en.tour.copy.done } : {})}
      onNext={() => {
        if (step >= TOTAL) finish('completed');
        else setMoved(step + 1);
      }}
      onBack={() => {
        if (step > 1) setMoved(step - 1);
      }}
      onSkip={() => {
        finish('skipped');
      }}
      copy={en.tour.copy}
    />
  );
}
