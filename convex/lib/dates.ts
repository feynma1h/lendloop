/**
 * Loans work in whole calendar days, stored as ISO `YYYY-MM-DD` strings.
 * ISO dates compare correctly as plain strings, which keeps range checks and
 * index range queries simple.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function toIsoDate(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

export function addDays(isoDate: string, days: number): string {
  return toIsoDate(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS);
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  );
}

/** Inclusive date ranges overlap. */
export function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * Queries take the viewer's local date as an argument so "available today"
 * and "overdue" match the calendar the user is looking at. The value is only
 * trusted within a day of the server's UTC date (the most two time zones can
 * differ); anything else falls back to the server date. Rules that matter
 * are always re-checked against server time in mutations.
 */
export function resolveToday(clientToday: string | undefined): string {
  const serverToday = toIsoDate(Date.now());
  if (
    clientToday !== undefined &&
    isIsoDate(clientToday) &&
    Math.abs(daysBetween(serverToday, clientToday)) <= 1
  ) {
    return clientToday;
  }
  return serverToday;
}
