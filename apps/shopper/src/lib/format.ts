// Display helpers for shopper screens: money via packages/domain (brief §5), times in WAT.
import { formatNaira, kobo } from '@skipa/domain/money';
import { BUSINESS_TZ, formatWatTime } from '@skipa/domain/time';

export const naira = (amountKobo: number): string => formatNaira(kobo(amountKobo));

const parts = (d: Date) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: BUSINESS_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  ) as Record<'year' | 'month' | 'day' | 'hour', string>;

const dayKey = (d: Date): string => {
  const p = parts(d);
  return `${p.year}-${p.month}-${p.day}`;
};

const short = new Intl.DateTimeFormat('en-GB', {
  timeZone: BUSINESS_TZ,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** Greeting part of the day in WAT. */
export function partOfDay(now: Date): 'morning' | 'afternoon' | 'evening' {
  const hour = Number(parts(now).hour);
  return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
}

/** "Today, 14:36", "Yesterday, 09:10" or "Tue 18 Nov" (WAT), as on Skipa home. */
export function whenShort(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000));
  if (dayKey(at) === today) return `Today, ${formatWatTime(at)}`;
  if (dayKey(at) === yesterday) return `Yesterday, ${formatWatTime(at)}`;
  return short.format(at).replace(',', '');
}

/** The same, for the middle of a sentence ("Last visit today, 14:36"). */
export function whenInSentence(iso: string, now: Date = new Date()): string {
  const text = whenShort(iso, now);
  return text.startsWith('Today') || text.startsWith('Yesterday')
    ? text.charAt(0).toLowerCase() + text.slice(1)
    : text;
}

/** "08:00–21:00" or "08:00–13:00, 15:00–21:00" → "21:00". */
export function closingTime(hoursToday: string): string | null {
  const last = hoursToday.split(',').pop()?.trim();
  const close = last?.split('–')[1];
  return close !== undefined && /^\d{2}:\d{2}$/.test(close) ? close : null;
}

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;

const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: BUSINESS_TZ, weekday: 'long' });

/** "Saturday afternoon" (WAT), above the returning-shopper welcome (01.5). */
export function dayAndPart(now: Date): string {
  return `${weekday.format(now)} ${partOfDay(now)}`;
}

const dayMonth = new Intl.DateTimeFormat('en-GB', {
  timeZone: BUSINESS_TZ,
  day: 'numeric',
  month: 'short',
});

/** "9 Nov" (WAT). */
export const shortDate = (iso: string): string => dayMonth.format(new Date(iso));

const oneDecimal = new Intl.NumberFormat('en-NG', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const whole = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 0 });

/** "1.2" under 10 km, "18" from there on. */
export const kmText = (km: number): string => (km < 10 ? oneDecimal : whole).format(km);

const relative = new Intl.RelativeTimeFormat('en-NG', { numeric: 'auto' });

/** "just now", "5 minutes ago", "2 hours ago"; after a day, "yesterday, 14:36" style. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return relative.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return relative.format(-hours, 'hour');
  return whenInSentence(iso, now);
}
