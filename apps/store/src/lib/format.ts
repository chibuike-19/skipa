// Money and times as the dashboard shows them (brief §5): naira from kobo, West Africa Time.
import { formatNaira, kobo } from '@skipa/domain/money';
import { BUSINESS_TZ, formatWatTime } from '@skipa/domain/time';

import { en } from '../i18n/en.ts';

/** 128460000 → "₦1,284,600" */
export const naira = (amountKobo: number): string => formatNaira(kobo(amountKobo));

/** "14:42" in WAT. */
export const watTime = (instant: string | Date): string =>
  formatWatTime(typeof instant === 'string' ? new Date(instant) : instant);

const dayFormatter = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  timeZone: BUSINESS_TZ,
});

/** "Saturday 22 Nov" in WAT. */
export const watDay = (instant: Date): string => dayFormatter.format(instant).replace(',', '');

/** How long something has waited: "Just now", "11 min", "1 h 4 min", "Yesterday", "3 days". */
export function age(since: string, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(since)) / 60_000));
  if (minutes < 1) return en.live.age.justNow;
  if (minutes < 60) return en.live.age.minutes(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return en.live.age.hours(hours, minutes % 60);
  return en.live.age.days(Math.floor(hours / 24));
}

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: BUSINESS_TZ,
});
const shortDayFormatter = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: BUSINESS_TZ,
});

/** "24 Nov" in WAT. */
export const watDate = (instant: string | Date): string =>
  dateFormatter.format(typeof instant === 'string' ? new Date(instant) : instant);

/** In a list: "14:29" today, otherwise "Fri 21 Nov" (WAT). */
export function watWhen(instant: string, now: Date): string {
  const d = new Date(instant);
  return dateFormatter.format(d) === dateFormatter.format(now)
    ? watTime(d)
    : shortDayFormatter.format(d).replace(',', '');
}

// WAT is UTC+1 all year (no daylight saving), so a datetime-local value maps directly.
const WAT_OFFSET_MS = 60 * 60_000;

/** A date-and-time field's value for an instant, in WAT: "2026-11-24T14:05". */
export const watInputValue = (instant: Date): string =>
  new Date(instant.getTime() + WAT_OFFSET_MS).toISOString().slice(0, 16);

/** The instant a date-and-time field's WAT value names, or null when it isn't one. */
export function fromWatInput(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(`${value}:00+01:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}
