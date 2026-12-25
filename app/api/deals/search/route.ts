import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { getDownloadsDir } from "@/lib/cache";
import {
  probeAlbertsons,
  probeAshlandCoop,
  probeMarketOfChoice,
  probeShopNKart,
} from "@/lib/probes";
import {
  extractPdfCards,
  queryPattern,
  rankDeals,
  searchOcrWords,
  STORE_NAMES,
  toDeal,
  type Deal,
  type DealCard,
  type OcrWord,
  type PdfPage,
  type StoreId,
} from "@/lib/deal-search";
import { clientKey, rateLimit } from "@/recipe/lib/rateLimit";

// Cold searches OCR the two Shop N Kart images; warm/cached searches are fast.
export const maxDuration = 300;

const DEAL_CACHE_DIR = path.join(getDownloadsDir(), "deal-index");
const FLYER_CACHE_TTL_MS = 4 * 60 * 60 * 1000;

interface CachedCards {
  savedAt: number;
  marker: string | null;
  cards: DealCard[];
}

function ensureCacheDir() {
  try {
    fs.mkdirSync(DEAL_CACHE_DIR, { recursive: true });
  } catch {
    // Cache is best-effort; read-only filesystems still work.
  }
}

function readCachedCards(key: string, marker: string | null): DealCard[] | null {
  try {
    const file = path.join(DEAL_CACHE_DIR, `${key}.json`);
    const raw = JSON.parse(fs.readFileSync(file, "utf-8")) as CachedCards;
    if (!raw?.cards || !Array.isArray(raw.cards)) return null;
    if (Date.now() - raw.savedAt > FLYER_CACHE_TTL_MS) return null;
    // A known marker mismatch means the flyer was replaced.
    if (marker && raw.marker && raw.marker !== marker) return null;
    return raw.cards;
  } catch {
    return null;
  }
}

function writeCachedCards(key: string, marker: string | null, cards: DealCard[]) {
  try {
    ensureCacheDir();
    const file = path.join(DEAL_CACHE_DIR, `${key}.json`);
    const payload: CachedCards = { savedAt: Date.now(), marker, cards };
    fs.writeFileSync(file, JSON.stringify(payload));
  } catch {
    // Ignore cache write failures.
  }
}

async function fetchPdfPages(bytes: Uint8Array): Promise<PdfPage[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({
    data: bytes,
    useSystemFonts: true,
    isEvalSupported: false,
  }).promise;
  const pages: PdfPage[] = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items = content.items
        .filter(
          (it): it is typeof it & { str: string; transform: number[]; width: number } =>
            "str" in it && "transform" in it && Array.isArray(it.transform),
        )
        .filter((it) => it.str.trim().length > 0)
        .map((it) => {
          const tr = it.transform;
          return {
            str: it.str,
            x: tr[4],
            y: viewport.height - tr[5],
            width: it.width,
            size: Math.hypot(tr[2], tr[3]),
          };
        });
      pages.push({ page: p, items });
    }
  } finally {
    await doc.destroy();
  }
  return pages;
}

async function downloadPdf(url: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(25_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch (error) {
    console.error("Deal search PDF download failed:", url, error);
    return null;
  }
}

async function extractPdfStore(
  store: "coop" | "market-of-choice",
  marker: string | null,
  urlPromise: Promise<string | null>,
): Promise<DealCard[]> {
  const cached = readCachedCards(store, marker);
  if (cached) return cached;
  const url = await urlPromise;
  if (!url) throw new Error(`No current ${STORE_NAMES[store]} flyer URL`);
  const bytes = await downloadPdf(url);
  if (!bytes) throw new Error(`Could not download ${STORE_NAMES[store]} flyer`);
  const cards = extractPdfCards(await fetchPdfPages(bytes));
  writeCachedCards(store, marker, cards);
  return cards;
}

function parseOcrTsv(tsv: string): OcrWord[] {
  const words: OcrWord[] = [];
  const lines = tsv.split("\n");
  for (const line of lines) {
    if (!line || line.startsWith("level\t")) continue;
    const cols = line.split("\t");
    if (cols.length < 12) continue;
    const conf = Number(cols[10]);
    const text = cols.slice(11).join("\t").trim();
    if (!text || !Number.isFinite(conf) || conf < 30) continue;
    words.push({
      text,
      x: Number(cols[6]),
      y: Number(cols[7]),
      width: Number(cols[8]),
      height: Number(cols[9]),
      conf,
    });
  }
  return words;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms}ms`)),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

// tesseract.js swallows load failures and never settles, so bound every run.
// The English LSTM model is bundled (@tesseract.js-data/eng) because fetching
// it from jsDelivr hung the function on Vercel.
function localTessdataPath(): string | null {
  const candidates: string[] = [];
  try {
    const req = createRequire(import.meta.url);
    const pkg = req.resolve("@tesseract.js-data/eng/package.json");
    candidates.push(path.join(path.dirname(pkg), "4.0.0_best_int"));
  } catch {
    // fall through to cwd-based paths
  }
  candidates.push(
    path.join(
      process.cwd(),
      "node_modules",
      "@tesseract.js-data",
      "eng",
      "4.0.0_best_int",
    ),
  );
  for (const dir of candidates) {
    try {
      if (fs.existsSync(path.join(dir, "eng.traineddata.gz"))) return dir;
    } catch {
      // try next candidate
    }
  }
  return null;
}

async function ocrImage(imageUrl: string): Promise<OcrWord[]> {
  const res = await fetch(imageUrl, {
    signal: AbortSignal.timeout(25_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Image download failed (${res.status})`);
  const input = Buffer.from(await res.arrayBuffer());
  const sharpModule = await import("sharp");
  const sharp = sharpModule.default;
  const processed = await sharp(input).greyscale().normalize().png().toBuffer();
  const { createWorker } = await import("tesseract.js");
  const cachePath = path.join(os.tmpdir(), "tessdata-cache");
  try {
    fs.mkdirSync(cachePath, { recursive: true });
  } catch {
    // Ignore; tesseract.js falls back to its own cache handling.
  }
  const langPath = localTessdataPath();
  const worker = await withTimeout(
    createWorker("eng", 1, {
      cachePath,
      langPath: langPath ?? undefined,
      logger: () => {},
    }),
    120_000,
    `OCR worker (${imageUrl})`,
  );
  try {
    const { data } = await withTimeout(
      worker.recognize(processed, {}, { tsv: true }),
      120_000,
      `OCR recognize (${imageUrl})`,
    );
    return parseOcrTsv(data.tsv ?? "");
  } finally {
    void worker.terminate();
  }
}

async function extractOcrFlyer(
  key: string,
  marker: string | null,
  imageUrl: string,
): Promise<OcrWord[]> {
  // OCR words are cached (not just the query results) so every query reuses
  // the same extraction for the flyer version.
  try {
    const cached = readCachedOcr(key, marker);
    if (cached) return cached;
  } catch {
    // fall through
  }
  const words = await ocrImage(imageUrl);
  writeCachedOcr(key, marker, words);
  return words;
}

interface CachedOcr {
  savedAt: number;
  marker: string | null;
  words: OcrWord[];
}

function readCachedOcr(key: string, marker: string | null): OcrWord[] | null {
  try {
    const file = path.join(DEAL_CACHE_DIR, `ocr-${key}.json`);
    const raw = JSON.parse(fs.readFileSync(file, "utf-8")) as CachedOcr;
    if (!raw?.words || !Array.isArray(raw.words)) return null;
    if (Date.now() - raw.savedAt > FLYER_CACHE_TTL_MS) return null;
    if (marker && raw.marker && raw.marker !== marker) return null;
    return raw.words;
  } catch {
    return null;
  }
}

function writeCachedOcr(key: string, marker: string | null, words: OcrWord[]) {
  try {
    ensureCacheDir();
    const file = path.join(DEAL_CACHE_DIR, `ocr-${key}.json`);
    const payload: CachedOcr = { savedAt: Date.now(), marker, words };
    fs.writeFileSync(file, JSON.stringify(payload));
  } catch {
    // Ignore cache write failures.
  }
}

async function searchAlbertsons(query: string): Promise<Deal[]> {
  const publication = await probeAlbertsons();
  if (!publication) throw new Error("Could not check the Albertsons flyer");
  const params = new URLSearchParams({
    postal_code: process.env.ALBERTSONS_POSTAL_CODE ?? "97520",
    q: query,
  });
  const res = await fetch(
    `https://backflipp.wishabi.com/flipp/items/search?${params.toString()}`,
    { signal: AbortSignal.timeout(15_000), cache: "no-store" },
  );
  if (!res.ok) throw new Error(`Flyer item search failed (${res.status})`);
  const data = (await res.json()) as {
    items?: {
      name?: string;
      current_price?: number | null;
      flyer_id?: number;
      sale_story?: string | null;
      post_price_text?: string | null;
    }[];
  };
  const pattern = queryPattern(query);
  return (data.items ?? [])
    .filter((item) => item.flyer_id === publication.publicationId)
    .filter(
      (item) =>
        typeof item.name === "string" &&
        (!pattern || pattern.test(item.name) || query.length < 3),
    )
    .map((item) => {
      const name = item.name as string;
      const price =
        typeof item.current_price === "number" ? item.current_price : null;
      return toDeal("albertsons", {
        page: null,
        name,
        size: "",
        price,
        mult: 1,
        save: item.sale_story ?? item.post_price_text ?? "",
        anchorX: 0,
        anchorY: 0,
      });
    });
}

async function searchCoop(query: string): Promise<Deal[]> {
  const probe = await probeAshlandCoop();
  if (!probe.mainFlyerLink) throw new Error("Could not find the Coop flyer");
  const cards = await extractPdfStore(
    "coop",
    probe.mainFlyerFileName ?? probe.mainFlyerDateRange ?? probe.mainFlyerLink,
    Promise.resolve(probe.mainFlyerLink),
  );
  return filterCards("coop", cards, query);
}

async function searchMarketOfChoice(query: string): Promise<Deal[]> {
  const probe = await probeMarketOfChoice();
  let finalUrl: string | null = null;
  const urlPromise = (async () => {
    try {
      const res = await fetch(
        "https://marketofchoice.com/download-weekly-specials",
        {
          method: "HEAD",
          redirect: "follow",
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (res.ok) finalUrl = res.url;
    } catch {
      // fall through to direct URL below
    }
    return (
      finalUrl ?? "https://marketofchoice.com/download-weekly-specials"
    );
  })();
  const cards = await extractPdfStore(
    "market-of-choice",
    probe.pdfDate,
    urlPromise,
  );
  return filterCards("market-of-choice", cards, query);
}

async function searchShopNKart(query: string): Promise<Deal[]> {
  const probe = await probeShopNKart();
  const flyers = [
    {
      key: "ion",
      marker: probe.ionDate ?? null,
      url: "https://ashlandshopnkart.com/index_htm_files/Ion%20Flyer.jpg",
      flyerSlug: "ion",
    },
    {
      key: "weekly",
      marker: probe.shopNKartDate ?? null,
      url: "https://ashlandshopnkart.com/index_htm_files/Ad%20Flyer.png",
      flyerSlug: "shop-n-kart",
    },
  ];
  const results = await Promise.allSettled(
    flyers.map(async (flyer) => {
      const words = await extractOcrFlyer(flyer.key, flyer.marker, flyer.url);
      const cards = searchOcrWords(words, query);
      return cards.map((card) => toDeal("shop-n-kart", card, { flyerSlug: flyer.flyerSlug }));
    }),
  );
  const deals: Deal[] = [];
  let errors = 0;
  for (const r of results) {
    if (r.status === "fulfilled") deals.push(...r.value);
    else {
      errors += 1;
      console.error("Shop N Kart flyer search failed:", r.reason);
    }
  }
  if (errors === flyers.length) {
    throw new Error("Could not read the Shop N Kart flyers");
  }
  return deals;
}

function filterCards(store: StoreId, cards: DealCard[], query: string): Deal[] {
  const pattern = queryPattern(query);
  if (!pattern) return [];
  return cards
    .filter((card) => pattern.test(card.name))
    .map((card) => toDeal(store, card));
}

interface StoreStatus {
  store: StoreId;
  storeName: string;
  ok: boolean;
  matched: number;
  error?: string;
}

export async function GET(request: NextRequest) {
  const budget = rateLimit(
    `deals:${clientKey(request.headers)}`,
    20,
    60_000,
  );
  if (!budget.ok) {
    return NextResponse.json(
      {
        success: false,
        message: "Too many searches — wait a moment and try again.",
      },
      { status: 429, headers: { "Retry-After": String(budget.retryAfter) } },
    );
  }

  const query = request.nextUrl.searchParams.get("q")?.trim().slice(0, 80) ?? "";
  if (!query) {
    return NextResponse.json(
      { success: false, message: "Missing search query" },
      { status: 400 },
    );
  }

  const tasks: { store: StoreId; run: () => Promise<Deal[]> }[] = [
    { store: "albertsons", run: () => searchAlbertsons(query) },
    { store: "coop", run: () => searchCoop(query) },
    { store: "market-of-choice", run: () => searchMarketOfChoice(query) },
    { store: "shop-n-kart", run: () => searchShopNKart(query) },
  ];

  const settled = await Promise.allSettled(tasks.map((t) => t.run()));
  const deals: Deal[] = [];
  const stores: StoreStatus[] = tasks.map((task, i) => {
    const result = settled[i];
    if (result.status === "fulfilled") {
      deals.push(...result.value);
      return {
        store: task.store,
        storeName: STORE_NAMES[task.store],
        ok: true,
        matched: result.value.length,
      };
    }
    console.error(`Deal search failed for ${task.store}:`, result.reason);
    return {
      store: task.store,
      storeName: STORE_NAMES[task.store],
      ok: false,
      matched: 0,
      error:
        result.reason instanceof Error
          ? result.reason.message
          : "Could not check this flyer",
    };
  });

  const results = rankDeals(deals);
  const best =
    results.find((deal) => deal.effectivePrice != null) ?? results[0] ?? null;

  return NextResponse.json(
    {
      success: true,
      query,
      checkedAt: new Date().toISOString(),
      results,
      best: best ? { store: best.store, product: best.product } : null,
      stores,
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    },
  );
}
