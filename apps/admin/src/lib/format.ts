// Money and times as the super admin sees them (brief §5): naira from kobo, West Africa Time.
import { formatNaira, kobo } from '@skipa/domain/money';
import { BUSINESS_TZ, formatWatTime } from '@skipa/domain/time';
import { useEffect, useState } from 'react';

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
  const a = en.common.age;
  if (minutes < 1) return a.justNow;
  if (minutes < 60) return a.minutes(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return a.hours(hours, minutes % 60);
  return a.days(Math.floor(hours / 24));
}

/** The time now, updated every 30 s (ages and "14:42 WAT" in subtitles). */
export function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => {
      setNow(new Date());
    }, 30_000);
    return () => {
      clearInterval(t);
    };
  }, []);
  return now;
}

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "2027-01-15" (a calendar date) → "15 Jan 2027". */
export const calendarDate = (date: string): string =>
  dateFormatter.format(new Date(`${date}T00:00:00Z`));

/** An instant's WAT calendar day: "18 Nov 2026". */
export const watDate = (instant: string): string =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: BUSINESS_TZ,
  }).format(new Date(instant));

/** 200 basis points → "2"; 125 → "1.25". */
export const percentOfBps = (bps: number): string =>
  (bps / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 });

/** "+2348031234471" → "+234 803 123 4471". */
export const phone = (e164: string): string =>
  /^\+234\d{10}$/.test(e164)
    ? `+234 ${e164.slice(4, 7)} ${e164.slice(7, 10)} ${e164.slice(10)}`
    : e164;

const shortDayFormatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: BUSINESS_TZ,
});

/** An instant's WAT day without the year: "9 Nov". */
export const watShortDay = (instant: string): string => shortDayFormatter.format(new Date(instant));

/** "20 Nov, 16:02" in WAT. */
export const watDayTime = (instant: string): string =>
  `${watShortDay(instant)}, ${watTime(instant)}`;
