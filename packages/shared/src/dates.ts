/**
 * Dates are exchanged as ISO calendar dates ("YYYY-MM-DD") with no time zone.
 * They compare correctly as strings, which keeps rules like
 * "incidentDate <= today" simple and identical on server and browser.
 */
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export const isIsoDate = (value: unknown): value is string => {
  if (typeof value !== "string") return false;
  const match = ISO_DATE.exec(value);
  if (!match) return false;

  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  // Rejects impossible dates such as 2026-02-30
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

/** "Today" in UTC. Callers pass `now` explicitly so results are reproducible in tests. */
export const toIsoDate = (date: Date): string => date.toISOString().slice(0, 10);

const toUtcMs = (isoDate: string) => Date.parse(`${isoDate}T00:00:00Z`);

export const daysBetween = (from: string, to: string): number =>
  Math.round((toUtcMs(to) - toUtcMs(from)) / MS_PER_DAY);

export const addDays = (isoDate: string, days: number): string =>
  toIsoDate(new Date(toUtcMs(isoDate) + days * MS_PER_DAY));
