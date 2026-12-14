// Dashboard tour (SD-Tour start, 1…6, D-22, SD-21): a welcome card, then six steps over the real
// Live view: Needs action, today's numbers, the sidebar, the branch menu, switch off, the name
// menu. Shown once per person on this computer; "Take the tour again" in the name menu replays it
// from step 1. Progress goes to PUT /v1/tours/dashboard and the tour events to analytics.
import { PHONE, Tour, useMedia } from '@skipa/ui';
import { useEffect, useRef, useState } from 'react';

import { track } from '../../analytics.ts';
import { api } from '../../api.ts';
import { en } from '../../i18n/en.ts';

const TOUR = 'dashboard';
const TARGETS = [
  undefined,
  '[data-tour="needs-action"]',
  '[data-tour="kpis"]',
  // The sidebar, or on a phone the button that opens it.
  '[data-nav-menu], nav[aria-label="Store dashboard"]',
  '[data-branch-picker]',
  '[data-tour="switch"]',
  '[data-name-menu]',
] as const;
const TOTAL = TARGETS.length - 1;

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

export function DashboardTour({
  staffId,
  firstName,
  where,
  ready,
  replay,
  onFinished,
}: {
  staffId: string;
  firstName: string;
  /** "Lekki Phase 1", or "all 2 branches" for head office. */
  where: string;
  /** Live view is on screen with its numbers. */
  ready: boolean;
  /** "Take the tour again" was chosen (the parent remounts the tour for each replay). */
  replay: boolean;
  onFinished: () => void;
}) {
  const phone = useMedia(PHONE);
  // Read once: saving "seen" when it opens must not close it again.
  const [seenAtStart] = useState(() => tourSeen(staffId));
  // null until the person moves; 'done' once finished.
  const [moved, setMoved] = useState<number | 'done' | null>(null);
  const autoStep = ready && (replay || !seenAtStart) ? (replay ? 1 : 0) : null;
  const step = moved === 'done' ? null : (moved ?? autoStep);

  // Report the start once, when it first shows.
  const started = useRef(false);
  useEffect(() => {
    if (autoStep === null || started.current) return;
    started.current = true;
    track('tour_started', { tour: TOUR, step_reached: autoStep, replay });
    if (!replay) save(staffId, 'seen', autoStep, false);
  }, [autoStep, replay, staffId]);

  if (step === null) return null;
  const finish = (status: 'skipped' | 'completed') => {
    save(staffId, status, step, replay);
    track(status === 'completed' ? 'tour_completed' : 'tour_skipped', {
      tour: TOUR,
      step_reached: step,
      replay,
    });
    setMoved('done');
    onFinished();
  };
  const steps = en.tour.steps;
  const copy = steps[step] ?? steps[0];
  const title = typeof copy.title === 'function' ? copy.title(firstName) : copy.title;
  const body =
    typeof copy.body === 'function'
      ? copy.body(where)
      : phone && 'phone' in copy
        ? copy.phone
        : copy.body;
  const target = TARGETS[step];
  return (
    <Tour
      open
      large
      step={step}
      total={TOTAL}
      {...(target === undefined ? {} : { target })}
      {...(step === 0 ? { icon: 'live' as const } : {})}
      title={title}
      body={body}
      {...('next' in copy ? { nextLabel: copy.next } : {})}
      {...('alt' in copy
        ? {
            altLabel: copy.alt,
            onAlt: () => {
              finish('skipped');
            },
          }
        : {})}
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
