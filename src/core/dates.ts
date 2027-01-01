/** Calendar days as "YYYY-MM-DD" text. All maths is on whole days, so clocks, DST and time zones cannot break it. */
export type DayKey = string;

/** Day 1 of Dashline. A Monday. */
export const EPOCH: DayKey = '2026-12-07';
const DAY_MS = 86_400_000;
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

/** The player's own calendar day, whatever their time zone. */
export const localDay = (d: Date): DayKey => `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Days since 1970 for a day key, or NaN if it is not a real day. */
export function dayIndex(key: DayKey): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return NaN;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return keyFromIndex(t / DAY_MS) === key ? t / DAY_MS : NaN;
}

export function keyFromIndex(i: number): DayKey {
  const d = new Date(i * DAY_MS);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export const isDay = (key: unknown): key is DayKey => typeof key === 'string' && Number.isFinite(dayIndex(key));
export const addDays = (key: DayKey, n: number): DayKey => keyFromIndex(dayIndex(key) + n);
export const daysBetween = (a: DayKey, b: DayKey): number => dayIndex(b) - dayIndex(a);
/** "Day 42". Never below 1, even if the device clock is wrong. */
export const dayNumber = (key: DayKey): number => Math.max(1, daysBetween(EPOCH, key) + 1);
export const keyOfDayNumber = (n: number): DayKey => addDays(EPOCH, n - 1);
/** Monday = 0 ... Sunday = 6. */
export const weekday = (key: DayKey): number => (((dayIndex(key) + 3) % 7) + 7) % 7;
/** The Monday that starts this day's week. */
export const weekStart = (key: DayKey): DayKey => addDays(key, -weekday(key));
export const weekNumber = (key: DayKey): number => Math.max(1, Math.floor(daysBetween(EPOCH, key) / 7) + 1);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const prettyDay = (key: DayKey): string => `${WEEKDAYS[weekday(key)].slice(0, 3)} ${+key.slice(8)} ${MONTHS[+key.slice(5, 7) - 1]}`;
