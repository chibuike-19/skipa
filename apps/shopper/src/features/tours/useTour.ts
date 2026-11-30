// First-time tours (D-22, SH-31): shown once per device for shoppers, skippable on every step,
// replayable from Profile → Help and app tour. Progress is kept on the phone and reported to the
// API (PUT /v1/tours/:tourKey); a failed report never shows the tour again.
import { useCallback, useState } from 'react';

import { track } from '../../analytics.ts';
import { api } from '../../api.ts';

export type TourKey = 'skipa_home' | 'store_first_visit';
type Status = 'seen' | 'skipped' | 'completed';

const key = (tour: TourKey): string => `skipa.tour.${tour}`;

export function tourFinished(tour: TourKey): boolean {
  try {
    const v = localStorage.getItem(key(tour));
    return v === 'skipped' || v === 'completed';
  } catch {
    return true;
  }
}

function save(tour: TourKey, status: Status, stepReached: number, replay: boolean): void {
  try {
    localStorage.setItem(key(tour), status);
  } catch {
    // Private mode: the tour may show again next time; nothing else depends on it.
  }
  void api
    .PUT('/v1/tours/{tourKey}', {
      params: { path: { tourKey: tour } },
      body: { status, stepReached, ...(replay ? { replay } : {}) },
    })
    .catch(() => undefined);
}

export function useTour(tour: TourKey, total: number) {
  const [state, setState] = useState<{ step: number; replay: boolean } | null>(null);

  const start = useCallback(
    (replay: boolean, welcome = true) => {
      // A replay skips the welcome card and goes straight to the first step; so do tours that
      // have no welcome card (the first store visit, SH-F11 store-1…).
      const step = replay || !welcome ? 1 : 0;
      setState({ step, replay });
      track('tour_started', { tour, step_reached: step, replay });
      if (!replay) save(tour, 'seen', step, false);
    },
    [tour],
  );

  const finish = (status: 'skipped' | 'completed', step: number, replay: boolean): void => {
    setState(null);
    save(tour, status, step, replay);
    track(status === 'completed' ? 'tour_completed' : 'tour_skipped', {
      tour,
      step_reached: step,
      replay,
    });
  };

  return {
    open: state !== null,
    step: state?.step ?? 0,
    start,
    next: () => {
      if (state === null) return;
      if (state.step >= total) finish('completed', state.step, state.replay);
      else setState({ ...state, step: state.step + 1 });
    },
    back: () => {
      if (state !== null && state.step > 1) setState({ ...state, step: state.step - 1 });
    },
    skip: () => {
      if (state !== null) finish('skipped', state.step, state.replay);
    },
  };
}
