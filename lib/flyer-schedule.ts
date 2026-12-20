// When a cached flyer needs an update check.
//
// A flyer is current until the day before its printed end date; from then on
// the client checks store markers at most once every 30 minutes for the new
// flyer (and keeps checking until a new date range appears).
export const CHECK_INTERVAL_MS = 30 * 60 * 1000;
export const CHECK_LEAD_MS = 24 * 60 * 60 * 1000;

const MONTH_NAMES = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

function monthIndexFromName(value: string): number | null {
  const lower = value.toLowerCase().replace(/\.$/, "");
  const index = MONTH_NAMES.findIndex(
    (month) => month === lower || (lower.length >= 3 && month.startsWith(lower)),
  );
  return index >= 0 ? index : null;
}

// Read the final day out of a label like "Dec 16 – Dec 22" (older cached
// labels may still carry ", 2026"). Returns the start of that local day.
export function parseFlyerEndDate(
  dateRange?: string,
  now: Date = new Date(),
): number | null {
  if (!dateRange) return null;
  const match = dateRange.match(
    /\b([A-Za-z]{3,})\.?\s+\d{1,2}(?:\s*,?\s*\d{4})?\s*(?:–|—|-|\bto\b)\s*(?:([A-Za-z]{3,})\.?\s+)?(\d{1,2})(?:\s*,?\s*(\d{4}))?\b/i,
  );
  if (!match) return null;
  const startMonth = monthIndexFromName(match[1]);
  const endMonth = monthIndexFromName(match[2] ?? match[1]);
  const endDay = Number(match[3]);
  if (
    startMonth === null ||
    endMonth === null ||
    !Number.isInteger(endDay) ||
    endDay < 1 ||
    endDay > 31
  ) {
    return null;
  }
  const make = (year: number) => {
    const date = new Date(year, endMonth, endDay, 0, 0, 0, 0);
    return date.getMonth() === endMonth && date.getDate() === endDay
      ? date.getTime()
      : null;
  };
  const explicitYear = match[4] ? Number(match[4]) : null;
  if (explicitYear !== null) return make(explicitYear);
  const nowMs = now.getTime();
  const candidates = [
    now.getFullYear() - 1,
    now.getFullYear(),
    now.getFullYear() + 1,
  ]
    .map((year) => ({ year, time: make(year) }))
    .filter((c): c is { year: number; time: number } => c.time !== null)
    .sort((a, b) => Math.abs(a.time - nowMs) - Math.abs(b.time - nowMs));
  return candidates[0]?.time ?? null;
}

export function needsUpdateCheck(
  result: { success?: boolean; dateRange?: string } | null,
  now: number = Date.now(),
): boolean {
  if (!result?.success || !result.dateRange) return true;
  const endDate = parseFlyerEndDate(result.dateRange, new Date(now));
  if (endDate === null) return true;
  return now >= endDate - CHECK_LEAD_MS;
}
