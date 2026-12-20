// Lightweight "is there a new flyer?" probes. These only fetch the small
// HTML pages / issue cheap HEAD requests to extract the current version
// markers (date strings, PDF filenames) - they NEVER download the flyers
// themselves. The client uses them to decide whether a cached flyer is
// still current, so page reloads don't re-download multi-MB flyers.
// A store page slower than this is reported as "no marker" (unknown version)
// rather than holding up the page load: a probe in the check route blocks the
// client's update decision, so 10s here meant ~10s of last week's flyer.
const PROBE_TIMEOUT_MS = 4_000;

async function probeFetch(
  url: string,
  init?: RequestInit
): Promise<Response | null> {
  try {
    return await fetch(url, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
  } catch (error) {
    console.error("Probe fetch failed:", url, error);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Self-healing date-range extraction
//
// Store pages change their markup and date wording (e.g. "December 3-9 2025"
// became "Dec. 16-24  2026"). Rather than one exact regex per store, scan the
// whole page/filename for any common month-name or numeric range and pick the
// one closest to today, rejecting stale archive links.
// ---------------------------------------------------------------------------

const MONTH_ABBREVIATIONS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const MONTH_FULL_NAMES = [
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

const MONTH_NAME_PATTERN =
  "January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec";

const DAY_MS = 24 * 60 * 60 * 1000;

function monthNumber(value: string): number | null {
  const lower = value.toLowerCase().replace(/\.$/, "");
  const index = MONTH_FULL_NAMES.findIndex(
    (month) => month === lower || (lower.length >= 3 && month.startsWith(lower))
  );
  return index >= 0 ? index + 1 : null;
}

function monthAbbreviation(value: string): string | null {
  const month = monthNumber(value);
  return month ? MONTH_ABBREVIATIONS[month - 1] : null;
}

function utcDate(year: number, month: number, day: number): number | null {
  if (
    !Number.isInteger(year) ||
    year < 1990 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1
  ) {
    return null;
  }
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? ms
    : null;
}

type DateSpan = { start: number; end: number };

function buildDateRange(
  m1: number,
  d1: number,
  m2: number,
  d2: number,
  y1: number | null,
  y2: number | null,
  now: Date
): DateSpan | null {
  const make = (startYear: number, endYear?: number): DateSpan | null => {
    const wraps = m2 < m1 || (m2 === m1 && d2 < d1);
    const actualEndYear = endYear ?? (wraps ? startYear + 1 : startYear);
    const start = utcDate(startYear, m1, d1);
    const end = utcDate(actualEndYear, m2, d2);
    if (start === null || end === null || end < start) return null;
    return { start, end };
  };

  if (y1 !== null && y2 !== null) return make(y1, y2);
  if (y1 !== null) return make(y1);
  if (y2 !== null) {
    const wraps = m2 < m1 || (m2 === m1 && d2 < d1);
    return make(wraps ? y2 - 1 : y2, y2);
  }

  // No year in the text: infer the occurrence nearest to now.
  const nowMs = now.getTime();
  const nowYear = now.getUTCFullYear();
  let best: { span: DateSpan; distance: number } | null = null;
  for (let year = nowYear - 1; year <= nowYear + 1; year++) {
    const span = make(year);
    if (!span) continue;
    const distance =
      nowMs >= span.start && nowMs <= span.end
        ? 0
        : Math.min(Math.abs(nowMs - span.start), Math.abs(nowMs - span.end));
    if (!best || distance < best.distance) best = { span, distance };
  }
  return best?.span ?? null;
}

function normalizeDateText(text: string): string {
  return text
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&ndash;|&#8211;/gi, "–")
    .replace(/&mdash;|&#8212;/gi, "—");
}

export interface DateRangeCandidate {
  label: string;
  startISO: string;
  endISO: string;
  distanceDays: number;
  index: number;
}

export function findDateRangeCandidates(
  text: string,
  now: Date = new Date(),
  maxDistanceDays: number = 60
): DateRangeCandidate[] {
  const normalized = normalizeDateText(text);
  const nowMs = now.getTime();
  const maxDistanceMs = maxDistanceDays * DAY_MS;
  const candidates: DateRangeCandidate[] = [];

  const add = (
    index: number,
    m1: number,
    d1: number,
    m2: number,
    d2: number,
    y1: number | null,
    y2: number | null
  ) => {
    const span = buildDateRange(m1, d1, m2, d2, y1, y2, now);
    if (!span) return;
    const distance =
      nowMs >= span.start && nowMs <= span.end
        ? 0
        : Math.min(Math.abs(nowMs - span.start), Math.abs(nowMs - span.end));
    if (distance > maxDistanceMs) return;
    candidates.push({
      label: `${MONTH_ABBREVIATIONS[m1 - 1]} ${d1} – ${
        MONTH_ABBREVIATIONS[m2 - 1]
      } ${d2}, ${new Date(span.end).getUTCFullYear()}`,
      startISO: new Date(span.start).toISOString().slice(0, 10),
      endISO: new Date(span.end).toISOString().slice(0, 10),
      distanceDays: Math.round(distance / DAY_MS),
      index,
    });
  };

  const toYear = (value: string | undefined): number | null => {
    if (!value) return null;
    const year = Number(value);
    return value.length <= 2 ? 2000 + year : year;
  };

  const monthPattern = new RegExp(
    `\\b(${MONTH_NAME_PATTERN})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\s*(?:[-–—]|\\bto\\b)\\s*(?:(${MONTH_NAME_PATTERN})\\.?\\s+)?(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`,
    "gi"
  );
  let match: RegExpExecArray | null;
  while ((match = monthPattern.exec(normalized))) {
    const m1 = monthNumber(match[1]);
    const m2 = match[4] ? monthNumber(match[4]) : m1;
    if (m1 === null || m2 === null) continue;
    add(
      match.index,
      m1,
      Number(match[2]),
      m2,
      Number(match[5]),
      match[3] ? Number(match[3]) : null,
      match[6] ? Number(match[6]) : null
    );
  }

  const numericPattern =
    /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*(?:[-–—]|\bto\b)\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/gi;
  while ((match = numericPattern.exec(normalized))) {
    add(
      match.index,
      Number(match[1]),
      Number(match[2]),
      Number(match[4]),
      Number(match[5]),
      toYear(match[3]),
      toYear(match[6])
    );
  }

  const isoPattern =
    /\b(\d{4})-(\d{2})-(\d{2})\s*(?:[-–—]|\bto\b)\s*(\d{4})-(\d{2})-(\d{2})\b/gi;
  while ((match = isoPattern.exec(normalized))) {
    add(
      match.index,
      Number(match[2]),
      Number(match[3]),
      Number(match[5]),
      Number(match[6]),
      Number(match[1]),
      Number(match[4])
    );
  }

  return candidates.sort(
    (a, b) => a.distanceDays - b.distanceDays || a.index - b.index
  );
}

export function extractBestDateRange(
  text: string,
  now: Date = new Date(),
  maxDistanceDays: number = 60
): string | null {
  return findDateRangeCandidates(text, now, maxDistanceDays)[0]?.label ?? null;
}

// ---------------------------------------------------------------------------
// Shop N Kart (weekly) + Ion (monthly) flyers on ashlandshopnkart.com
// ---------------------------------------------------------------------------

export function extractShopNKartDates(
  html: string,
  now: Date = new Date()
): {
  shopNKartDate: string | null;
  ionDate: string | null;
} {
  // Shop N Kart weekly date: "Dec. 16-24  2026" (older pages: "December 3-9 2025")
  const shopNKartDate = extractBestDateRange(html, now, 60);

  // Ion monthly date: "December 2025" from xr_s36 span
  const monthlyPattern =
    /<span class="Normal_text xr_s36"[^>]*>([A-Za-z]+\s+\d{4})<\/span>/;
  const monthlyMatch = html.match(monthlyPattern);
  let ionDate = monthlyMatch ? monthlyMatch[1] : null;

  // Fallback for ion date
  if (!ionDate) {
    const fallbackPattern =
      /(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}/g;
    const allMatches = html.match(fallbackPattern);
    if (allMatches && allMatches.length > 0) {
      ionDate = allMatches[allMatches.length - 1];
    }
  }

  return { shopNKartDate, ionDate };
}
export async function probeShopNKart(): Promise<{
  shopNKartDate: string | null;
  ionDate: string | null;
}> {
  const response = await probeFetch("https://ashlandshopnkart.com/");
  if (!response || !response.ok) {
    return { shopNKartDate: null, ionDate: null };
  }
  return extractShopNKartDates(await response.text());
}

// ---------------------------------------------------------------------------
// Market of Choice weekly PDF
// ---------------------------------------------------------------------------

// Extract date from PDF URL like:
// https://static.marketofchoice.com/uploads/2025/12/2025-12-05-MoC-Weekly-Specials.pdf
export function extractMoCDateFromUrl(url: string): string | null {
  const isoMatch = url.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    const [year, month, day] = isoMatch.slice(1).map(Number);
    return utcDate(year, month, day) !== null
      ? `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`
      : null;
  }
  const slashMatch = url.match(/\b(\d{4})\/(\d{1,2})\/(\d{1,2})\b/);
  if (slashMatch) {
    const [year, month, day] = slashMatch.slice(1).map(Number);
    if (utcDate(year, month, day) !== null) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(
        2,
        "0"
      )}`;
    }
  }
  return null;
}

export async function probeMarketOfChoice(): Promise<{
  pdfDate: string | null;
}> {
  // HEAD request - cheap, no body. We compare the date in the final
  // redirect URL to the marker stored with the cached flyer.
  const response = await probeFetch(
    "https://marketofchoice.com/download-weekly-specials",
    { method: "HEAD", redirect: "follow" }
  );
  if (!response || !response.ok) {
    return { pdfDate: null };
  }
  return { pdfDate: extractMoCDateFromUrl(response.url) };
}

// ---------------------------------------------------------------------------
// Ashland Food Co-op PDFs
// ---------------------------------------------------------------------------

const COOP_BASE_URL = "https://ashlandfood.coop";
// The sales page moved from /sales-flyer to /sales (the old path still 301s,
// but point at the canonical URL so we don't depend on the redirect).
const COOP_SALES_URL = `${COOP_BASE_URL}/sales`;

function toAbsoluteCoopUrl(url: string): string {
  return url.startsWith("http") ? url : COOP_BASE_URL + url;
}

export function extractCoopPdfLinks(html: string): {
  mainFlyerLink: string | null;
} {
  // The current flyer is embedded in a pdf.js viewer iframe and exposed as
  // data-src. Do NOT scan <a href> first: the only plain link on the page is
  // "Download Previous Week's Flyer", so an href scan silently served last
  // week's PDF (two different files whose first pages look identical).
  const dataSrcMatch = html.match(
    /data-src="([^"]*\/sites\/default\/files\/sales-flyers\/[^"]+\.pdf)"/i
  );
  if (dataSrcMatch) {
    return { mainFlyerLink: toAbsoluteCoopUrl(dataSrcMatch[1]) };
  }

  // Fallback: the viewer's own file= parameter, URL-encoded once.
  const viewerMatch = html.match(/viewer\.html\?[^"']*?file=([^&"']+)/i);
  if (viewerMatch) {
    let decoded = viewerMatch[1];
    try {
      decoded = decodeURIComponent(decoded);
    } catch (error) {
      console.error("Failed to decode Co-op flyer viewer URL:", error);
    }
    if (/\/sites\/default\/files\/sales-flyers\/[^"']+\.pdf/i.test(decoded)) {
      return { mainFlyerLink: toAbsoluteCoopUrl(decoded) };
    }
  }

  // Legacy markup: a bare link straight to the flyer PDF.
  const mainFlyerMatch = html.match(
    /href="((?:https:\/\/ashlandfood\.coop)?\/sites\/default\/files\/sales-flyers\/[^"]+\.pdf)"/i
  );
  return {
    mainFlyerLink: mainFlyerMatch ? toAbsoluteCoopUrl(mainFlyerMatch[1]) : null,
  };
}

export function extractFilename(url: string): string {
  const urlFileName = url.split("/").pop() || "flyer.pdf";
  return decodeURIComponent(urlFileName);
}

// Flyer PDFs are named like w3_web_december-16-to-22.pdf under /2026-12/.
// The exact filename pattern gets relaxed to a readable date string so a rename
// (e.g. dec-16-22.pdf) still yields a range via the generic parser.
export function formatCoopDateRange(
  url: string,
  now: Date = new Date()
): string {
  const fileName = extractFilename(url);
  const pathYear = url.match(/\/(\d{4})-\d{2}\//)?.[1];
  const readable = fileName
    .replace(/\.pdf$/i, "")
    .replace(/_+/g, " ")
    .replace(/([A-Za-z])-/g, "$1 ")
    .replace(/-([A-Za-z])/g, " $1");
  const text = `${readable}${pathYear ? ` ${pathYear}` : ""}`;
  return extractBestDateRange(text, now, 370) ?? "";
}

export async function probeAshlandCoop(): Promise<{
  mainFlyerLink: string | null;
  mainFlyerFileName: string | null;
  mainFlyerDateRange: string | null;
}> {
  const response = await probeFetch(COOP_SALES_URL);
  if (!response || !response.ok) {
    return {
      mainFlyerLink: null,
      mainFlyerFileName: null,
      mainFlyerDateRange: null,
    };
  }
  const html = await response.text();
  const { mainFlyerLink } = extractCoopPdfLinks(html);
  const mainFlyerFileName = mainFlyerLink
    ? extractFilename(mainFlyerLink)
    : null;
  let mainFlyerDateRange = mainFlyerLink
    ? formatCoopDateRange(mainFlyerLink)
    : "";
  // If a future filename has no date in it, look only around the flyer
  // iframe/link for a human-readable range - not the whole site's events.
  if (!mainFlyerDateRange && mainFlyerLink) {
    const fileName = extractFilename(mainFlyerLink);
    const index = html.indexOf(fileName);
    if (index >= 0) {
      mainFlyerDateRange =
        extractBestDateRange(
          html.slice(Math.max(0, index - 1000), index + 1000),
          new Date(),
          60
        ) ?? "";
    }
  }
  return {
    mainFlyerLink,
    mainFlyerFileName,
    mainFlyerDateRange: mainFlyerDateRange || null,
  };
}

// ---------------------------------------------------------------------------
// Albertsons weekly ad (Angular SPA backed by Flipp's public Flyerkit API)
// ---------------------------------------------------------------------------

const ALBERTSONS_POSTAL_CODE = process.env.ALBERTSONS_POSTAL_CODE ?? "97520";
const FLYERKIT_ACCESS_TOKEN = "bfe2071d14d1448296a13b19311ce041";

// Raw shape of the publications endpoint. Only the fields we use are declared;
// everything is optional because a degraded response may omit any of them.
export interface FlyerkitPublication {
  id?: number;
  name?: string;
  flyer_type?: string;
  external_display_name?: string;
  valid_from?: string;
  valid_to?: string;
  pdf_url?: string;
  total_pages?: number;
}

export interface AlbertsonsPublication {
  publicationId: number;
  name: string;
  dateRange: string;
  pdfUrl: string;
  pdfFileName: string;
  totalPages: number;
}

// Build a flyer date range like "Oct 28 – Nov 3, 2026" from the ISO validity
// timestamps. Only the YYYY-MM-DD prefix is parsed with a regex - reading a
// full Date through local getters would shift the day in timezones on either
// side of the offset. Returns "" when either date cannot be parsed.
export function formatAlbertsonsDateRange(
  validFrom: string,
  validTo: string
): string {
  const fromMatch = validFrom.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const toMatch = validTo.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!fromMatch || !toMatch) {
    return "";
  }

  const fromMonth = Number(fromMatch[2]);
  const fromDay = Number(fromMatch[3]);
  const toMonth = Number(toMatch[2]);
  const toDay = Number(toMatch[3]);
  if (
    fromMonth < 1 ||
    fromMonth > 12 ||
    fromDay < 1 ||
    fromDay > 31 ||
    toMonth < 1 ||
    toMonth > 12 ||
    toDay < 1 ||
    toDay > 31
  ) {
    return "";
  }

  const year = toMatch[1];
  return `${MONTH_ABBREVIATIONS[fromMonth - 1]} ${fromDay} – ${
    MONTH_ABBREVIATIONS[toMonth - 1]
  } ${toDay}, ${year}`;
}

// Pick the actual weekly ad out of the publication list. The API also returns
// ad-hoc publications (e.g. "Big Book of Savings"); prefer the entry explicitly
// labelled "Weekly Ad", then any non-adhoc flyer, then whatever is left.
export function pickAlbertsonsWeeklyAd(
  pubs: FlyerkitPublication[]
): FlyerkitPublication | null {
  if (!Array.isArray(pubs) || pubs.length === 0) {
    return null;
  }

  // We need both an id (the cache marker) and a PDF URL (what the client
  // loads), so entries missing either are unusable.
  const usable = pubs.filter(
    (pub) =>
      typeof pub.id === "number" &&
      typeof pub.pdf_url === "string" &&
      pub.pdf_url.length > 0
  );
  if (usable.length === 0) {
    return null;
  }

  const weeklyAd = usable.find(
    (pub) => pub.external_display_name === "Weekly Ad"
  );
  if (weeklyAd) {
    return weeklyAd;
  }

  const nonAdhoc = usable.find(
    (pub) => !(pub.flyer_type ?? "").toLowerCase().includes("adhoc")
  );
  return nonAdhoc ?? usable[0];
}

export async function probeAlbertsons(): Promise<AlbertsonsPublication | null> {
  const params = new URLSearchParams({
    access_token: FLYERKIT_ACCESS_TOKEN,
    locale: "en-US",
    postal_code: ALBERTSONS_POSTAL_CODE,
  });
  const response = await probeFetch(
    `https://api.flipp.com/flyerkit/v4.0/publications/albertsons?${params.toString()}`
  );
  if (!response || !response.ok) {
    return null;
  }

  let publications: FlyerkitPublication[];
  try {
    publications = await response.json();
  } catch (error) {
    console.error("Failed to parse Albertsons publications:", error);
    return null;
  }

  const publication = pickAlbertsonsWeeklyAd(publications);
  if (!publication || publication.id === undefined || !publication.pdf_url) {
    return null;
  }

  const validFrom = publication.valid_from ?? "";
  const dateRange = formatAlbertsonsDateRange(
    validFrom,
    publication.valid_to ?? ""
  );

  return {
    publicationId: publication.id,
    name:
      publication.name ??
      publication.external_display_name ??
      "Albertsons Weekly Ad",
    dateRange,
    pdfUrl: publication.pdf_url,
    pdfFileName: `albertsons-weekly-ad-${validFrom.slice(0, 10)}.pdf`,
    totalPages: publication.total_pages ?? 0,
  };
}
