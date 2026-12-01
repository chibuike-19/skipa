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
