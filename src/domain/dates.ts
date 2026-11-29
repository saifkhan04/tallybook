/** A calendar date with no time or time zone, as `YYYY-MM-DD`. */
export type IsoDate = string;

/** A calendar month, as `YYYY-MM`. */
export type IsoMonth = string;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** The local calendar date of an instant, read in the phone's own time zone. */
export function toIsoDate(instant: Date): IsoDate {
  return `${pad(instant.getFullYear(), 4)}-${pad(instant.getMonth() + 1)}-${pad(instant.getDate())}`;
}

function parts(date: IsoDate): [number, number, number] {
  const match = DATE_PATTERN.exec(date);
  if (!match) throw new Error(`Not a date: ${date}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** True for a real calendar date such as 2026-02-28, false for 2026-02-30. */
export function isIsoDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}

/** Adds whole days, using UTC so clock changes can't shift the result. */
export function addDays(date: IsoDate, days: number): IsoDate {
  const [y, m, d] = parts(date);
  const result = new Date(Date.UTC(y, m - 1, d + days));
  return `${pad(result.getUTCFullYear(), 4)}-${pad(result.getUTCMonth() + 1)}-${pad(result.getUTCDate())}`;
}

export function monthOf(date: IsoDate): IsoMonth {
  return date.slice(0, 7);
}

/** The first and last date of a month, for range queries. */
export function monthRange(month: IsoMonth): { first: IsoDate; last: IsoDate } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${pad(lastDay)}` };
}

const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayName = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

const asUtc = (date: IsoDate) => {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d));
};

/** "November 2026". */
export function formatMonth(month: IsoMonth): string {
  return monthName.format(asUtc(`${month}-01`));
}

/** "Today", "Yesterday" or a date such as "Thu 26 November". */
export function formatDay(date: IsoDate, today: IsoDate): string {
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  return dayName.format(asUtc(date)).replace(',', '');
}

/** The months two dates span: "November 2026", "Jan–Nov 2026" or "Jan 2025 – Nov 2026". */
export function describeMonthRange(first: IsoDate, last: IsoDate): string {
  const [from, to] = [formatMonth(monthOf(first)), formatMonth(monthOf(last))];
  if (from === to) return from;
  const short = (name: string) => name.slice(0, 3);
  const [fromMonth, fromYear] = from.split(' ') as [string, string];
  const [toMonth, toYear] = to.split(' ') as [string, string];
  if (fromYear === toYear) return `${short(fromMonth)}–${short(toMonth)} ${toYear}`;
  return `${short(fromMonth)} ${fromYear} – ${short(toMonth)} ${toYear}`;
}

const clockTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

/** "today at 09:12", "yesterday at 18:40" or "Thu 26 November at 09:12", in the phone's time zone. */
export function describeLastBackup(instant: string, today: IsoDate): string {
  const when = new Date(instant);
  const day = formatDay(toIsoDate(when), today);
  const dayText = day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : day;
  return `${dayText} at ${clockTime.format(when)}`;
}

const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortDayYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** "1 Dec", or "14 Mar 2027" when it isn't in the same year as `today`. */
export function formatShortDay(date: IsoDate, today: IsoDate): string {
  const asDate = asUtc(date);
  return date.slice(0, 4) === today.slice(0, 4) ? shortDay.format(asDate) : shortDayYear.format(asDate);
}
