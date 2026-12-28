export interface LocalDateRange { from: string; through: string; timeZone: string }
export interface ResolvedLocalDateRange extends LocalDateRange { startMs: number; endExclusiveMs: number }

function localDay(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error('Enter a valid date.');
  const y = Number(match[1]), m = Number(match[2]), d = Number(match[3]);
  const date = new Date(0);
  date.setFullYear(y, m - 1, d); date.setHours(0, 0, 0, 0);
  if (y < 1 || date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) throw new Error('Enter a valid date.');
  return date;
}

/** Inclusive local calendar dates; open bounds allowed. No UTC string parsing or fixed 24h day. */
export function resolveLocalDateRange(from: string, through: string): ResolvedLocalDateRange {
  if (!from && !through) throw new Error('Choose at least one date.');
  const startMs = from ? localDay(from).getTime() : -Infinity;
  const end = through ? localDay(through) : null;
  if (end) end.setDate(end.getDate() + 1);
  const endExclusiveMs = end ? end.getTime() : Infinity;
  if (startMs >= endExclusiveMs) throw new Error('The start date must not be after the end date.');
  return { from, through, startMs, endExclusiveMs, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local time' };
}
export function inLocalDateRange(seconds: number, range: ResolvedLocalDateRange): boolean {
  const ms = seconds * 1000;
  return Number.isFinite(ms) && ms > 0 && ms >= range.startMs && ms < range.endExclusiveMs;
}
