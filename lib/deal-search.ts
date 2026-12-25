// Deal extraction from flyer text (PDF text layers and OCR word boxes), plus
// query matching and best-deal ranking. Kept free of node/server imports so
// the parser has unit tests.

export type StoreId =
  | "coop"
  | "shop-n-kart"
  | "market-of-choice"
  | "albertsons";

export const STORE_NAMES: Record<StoreId, string> = {
  coop: "Ashland Food Coop",
  "shop-n-kart": "Shop N Kart",
  "market-of-choice": "Market of Choice",
  albertsons: "Albertsons",
};

export interface Deal {
  store: StoreId;
  storeName: string;
  product: string;
  /** Price for one unit/package (multi-buy divided out). */
  effectivePrice: number | null;
  /** Display form of the price, e.g. "$4.49" or "2 for $8". */
  priceText: string;
  /** Normalized unit price, e.g. per oz or per fl oz, when size is known. */
  unitPrice: number | null;
  unitPriceText: string | null;
  size: string;
  saleStory: string;
  page: number | null;
  flyerSlug?: string;
}

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width?: number;
  size?: number;
}

export interface PdfPage {
  page: number;
  items: PdfTextItem[];
}

export interface DealCard {
  page: number | null;
  name: string;
  size: string;
  price: number | null;
  mult: number;
  save: string;
  anchorX: number;
  anchorY: number;
}

export interface OcrWord {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  conf: number;
}

interface SizeInfo {
  sizeText: string;
  amount: number;
  dimension: "weight" | "volume" | "count";
  unit: string;
}

const UNIT_TO_BASE: Record<
  string,
  { dimension: SizeInfo["dimension"]; factor: number; label: string }
> = {
  oz: { dimension: "weight", factor: 1, label: "oz" },
  lb: { dimension: "weight", factor: 16, label: "lb" },
  lbs: { dimension: "weight", factor: 16, label: "lb" },
  g: { dimension: "weight", factor: 0.035274, label: "g" },
  kg: { dimension: "weight", factor: 35.274, label: "kg" },
  ml: { dimension: "volume", factor: 0.033814, label: "ml" },
  l: { dimension: "volume", factor: 33.814, label: "l" },
  "fl oz": { dimension: "volume", factor: 1, label: "fl oz" },
  pt: { dimension: "volume", factor: 16, label: "pt" },
  qt: { dimension: "volume", factor: 32, label: "qt" },
  gal: { dimension: "volume", factor: 128, label: "gal" },
  ct: { dimension: "count", factor: 1, label: "ct" },
  count: { dimension: "count", factor: 1, label: "ct" },
  pk: { dimension: "count", factor: 1, label: "pk" },
  pack: { dimension: "count", factor: 1, label: "pk" },
  ea: { dimension: "count", factor: 1, label: "ea" },
};

// "16 oz", "5.5-7 oz", "1 lb.", "0.5 gal", "12 pk". A range uses its lower
// bound so the computed unit price is conservative.
export function parseSize(text: string): SizeInfo | null {
  const m = text.match(
    /(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?\s*(fl oz|lbs?|oz|pt|qt|gal|ml|l|kg|g|cts?|count|pk|pack|ea)\b\.?/i,
  );
  if (!m) return null;
  const unitKey = m[3].toLowerCase();
  const unitInfo = UNIT_TO_BASE[unitKey];
  if (!unitInfo) return null;
  const amount = Number(m[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const baseUnit =
    unitInfo.dimension === "weight"
      ? "oz"
      : unitInfo.dimension === "volume"
        ? "fl oz"
        : "ct";
  return {
    sizeText: m[0].replace(/\.$/, ""),
    amount: amount * unitInfo.factor,
    dimension: unitInfo.dimension,
    unit: baseUnit,
  };
}

export function formatUnitPrice(price: number | null, size: SizeInfo | null) {
  if (price == null || !size || size.amount <= 0) return null;
  const value = price / size.amount;
  const digits = value < 0.1 ? 3 : 2;
  return { value, text: `$${value.toFixed(digits)}/${size.unit}` };
}

// Price tokens as OCR produces them: "$4.49", "$4", "$495" (the raise-cents
// flyer style where the decimal point is not printed), "$1350".
export function parsePriceToken(token: string): {
  price: number;
  mult: number;
} | null {
  const t = token.trim();
  const multi = t.match(/^(\d+)\/\$?(\d+(?:\.\d+)?)$/);
  if (multi) {
    const mult = Number(multi[1]);
    const raw = parseDollarDigits(multi[2]);
    if (raw == null || mult < 1) return null;
    return { price: raw, mult };
  }
  const m = t.match(/^\$+(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const raw = parseDollarDigits(m[1]);
  if (raw == null) return null;
  return { price: raw, mult: 1 };
}

function parseDollarDigits(digits: string): number | null {
  if (digits.includes(".")) {
    const n = Number(digits);
    return Number.isFinite(n) ? n : null;
  }
  if (digits.length <= 2) return Number(digits);
  // Superscript cents without a decimal: 495 -> 4.95, 1350 -> 13.50.
  const n = Number(`${digits.slice(0, -2)}.${digits.slice(-2)}`);
  return Number.isFinite(n) ? n : null;
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function queryPattern(query: string): RegExp | null {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .map(escapeRegex);
  if (tokens.length === 0) return null;
  return new RegExp(`\\b${tokens.join("\\s+")}(?:s|es)?\\b`, "i");
}

function dedupePdfItems(items: PdfTextItem[]): PdfTextItem[] {
  const seen = new Set<string>();
  const out: PdfTextItem[] = [];
  for (const it of items) {
    const str = it.str.trim();
    if (!str) continue;
    const x = Math.round(it.x * 2) / 2;
    const y = Math.round(it.y * 2) / 2;
    const key = `${x}|${y}|${str}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...it, str, x, y });
  }
  return out;
}

const PRICE_ANCHOR_RE = /^\$+$|^\d+\/\$$/;
const PURE_NUMBER_RE = /^\d+(?:\.\d+)?$|^\.\d+$|^\d+\.$/;

// Extract product cards from a page of PDF text items by anchoring on the
// price tokens and grouping each column's items around them.
export function extractPdfCards(pages: PdfPage[]): DealCard[] {
  const cards: DealCard[] = [];
  for (const { page, items: rawItems } of pages) {
    const items = dedupePdfItems(rawItems);
    const anchors = items.filter((i) => PRICE_ANCHOR_RE.test(i.str));
    if (anchors.length === 0) continue;

    const anchorXs = [...new Set(anchors.map((a) => a.x))].sort(
      (a, b) => a - b,
    );
    const clusters: { min: number; max: number }[] = [];
    for (const x of anchorXs) {
      const last = clusters[clusters.length - 1];
      if (last && x - last.max <= 75) last.max = x;
      else clusters.push({ min: x, max: x });
    }
    const bounds = clusters.map((c, i) => ({
      left: i === 0 ? -Infinity : (clusters[i - 1].max + c.min) / 2,
      right:
        i === clusters.length - 1
          ? Infinity
          : (c.max + clusters[i + 1].min) / 2,
    }));
    const colOf = (it: PdfTextItem) =>
      bounds.findIndex((b) => it.x >= b.left && it.x < b.right);

    for (const anchor of anchors) {
      const col = colOf(anchor);
      if (col < 0) continue;
      const colItems = items.filter((i) => colOf(i) === col);
      const colAnchors = anchors
        .filter((a) => colOf(a) === col)
        .sort((a, b) => a.y - b.y);
      const idx = colAnchors.indexOf(anchor);
      const prevY = idx > 0 ? colAnchors[idx - 1].y : null;

      const top =
        prevY === null ? Math.max(0, anchor.y - 95) : prevY + 30;
      const bottom = anchor.y + 30;
      const band = colItems.filter(
        (i) => i.y > top && i.y <= bottom && i !== anchor,
      );
      const near = band.filter((i) => Math.abs(i.y - anchor.y) <= 42);
      const priceSide = near.filter((i) => i.x >= anchor.x - 2);
      const nums = priceSide.filter((i) => PURE_NUMBER_RE.test(i.str));
      const sortedBySize = [...nums].sort(
        (a, b) => (b.size ?? 10) - (a.size ?? 10),
      );
      const big = sortedBySize[0];
      const cents = nums
        .filter(
          (i) =>
            i !== big && /^\d{2}$/.test(i.str) && Math.abs(i.y - anchor.y) <= 25,
        )
        .sort((a, b) => (a.size ?? 10) - (b.size ?? 10))[0];
      const multiFor = near.find((i) => /^for$/i.test(i.str));

      let mult = 1;
      let price: number | null = null;
      const multiAnchor = anchor.str.match(/^(\d+)\/\$$/);
      if (multiAnchor) {
        mult = Number(multiAnchor[1]);
        price = big ? Number(big.str) : null;
      } else {
        if (multiFor) {
          const countTok = near
            .filter((i) => /^\d+$/.test(i.str) && i.x < anchor.x - 2)
            .sort((a, b) => a.x - b.x)[0];
          if (countTok) mult = Number(countTok.str);
        }
        if (big) {
          if (big.str.includes(".")) {
            price = big.str.endsWith(".")
              ? Number(big.str + (cents ? cents.str : "00"))
              : Number(big.str);
          } else {
            price = Number(big.str) + (cents ? Number(cents.str) / 100 : 0);
          }
        }
      }

      const above = band
        .filter(
          (i) =>
            i.y <= anchor.y - 2 &&
            !(
              near.includes(i) &&
              i.x >= anchor.x - 2 &&
              PURE_NUMBER_RE.test(i.str)
            ),
        )
        .sort((a, b) => a.y - b.y || a.x - b.x);
      const lineMap: { y: number; parts: PdfTextItem[] }[] = [];
      for (const it of above) {
        const line = lineMap.find((l) => Math.abs(l.y - it.y) <= 4);
        if (line) line.parts.push(it);
        else lineMap.push({ y: it.y, parts: [it] });
      }
      const lineTexts = lineMap.map((l) =>
        l.parts
          .sort((a, b) => a.x - b.x)
          .map((p) => p.str)
          .join(" "),
      );
      const saveItem = band.find((i) => /save/i.test(i.str));
      let sizeText = "";
      let saveText = saveItem ? saveItem.str : "";
      const nameLines: string[] = [];
      for (const line of lineTexts) {
        const sizeMatch = line.match(
          /(\d+(?:\.\d+)?)(?:\s*[-–]\s*\d+(?:\.\d+)?)?\s*(fl oz|lbs?|oz|pt|qt|gal|ml|l|kg|g|cts?|count|pk|pack|ea)\b\.?/i,
        );
        if (sizeMatch && !sizeText) sizeText = sizeMatch[0].replace(/\.$/, "");
        if (/save/i.test(line) && line.length < 45) {
          if (!saveText) saveText = line;
          continue;
        }
        if (/^I?$/i.test(line) || /^Select varieties$/i.test(line)) continue;
        const cleaned = line
          .replace(/^.*?\bI\b\s*/, "")
          .replace(
            /\b(?:Select varieties|Save up to [^ ]+|Save \$[\d.]+)\b.*$/i,
            "",
          )
          .trim();
        if (cleaned && !/^(I|Save.*)$/i.test(cleaned)) nameLines.push(cleaned);
      }
      const name = nameLines.join(" ").replace(/\s+/g, " ").trim();
      if (!name) continue;
      cards.push({
        page,
        name,
        size: sizeText,
        price,
        mult,
        save: saveText,
        anchorX: anchor.x,
        anchorY: anchor.y,
      });
    }
  }
  return cards;
}

// ---------------------------------------------------------------------------
// OCR word-box extraction (image flyers)
// ---------------------------------------------------------------------------

export interface OcrLine {
  y: number;
  xMin: number;
  xMax: number;
  text: string;
  words: OcrWord[];
}

export function buildOcrLines(words: OcrWord[]): OcrLine[] {
  const clean = words
    .filter(
      (w) =>
        w.conf >= 35 &&
        w.text.trim().length > 0 &&
        /[A-Za-z0-9$¢]/.test(w.text),
    )
    .map((w) => ({ ...w, text: w.text.trim() }));
  if (clean.length === 0) return [];
  const heights = [...clean].map((w) => w.height).sort((a, b) => a - b);
  const medianHeight = heights[Math.floor(heights.length / 2)] || 20;
  const tolerance = Math.max(10, medianHeight * 0.8);

  const sorted = [...clean].sort((a, b) => a.y + a.height / 2 - (b.y + b.height / 2));
  const groups: { y: number; words: OcrWord[] }[] = [];
  for (const w of sorted) {
    const cy = w.y + w.height / 2;
    const line = groups.find((g) => Math.abs(g.y - cy) <= tolerance);
    if (line) {
      line.words.push(w);
      line.y =
        line.words.reduce((s, x) => s + (x.y + x.height / 2), 0) /
        line.words.length;
    } else {
      groups.push({ y: cy, words: [w] });
    }
  }
  const lines: OcrLine[] = [];
  const gapLimit = Math.max(35, medianHeight * 2.4);
  for (const g of groups) {
    const ws = g.words.sort((a, b) => a.x - b.x);
    // Words on one visual row from different flyer columns are separate
    // lines, so split on a wide horizontal gap.
    let segment: OcrWord[] = [];
    let prevEnd = -Infinity;
    const flush = () => {
      if (segment.length === 0) return;
      lines.push({
        y: g.y,
        xMin: Math.min(...segment.map((w) => w.x)),
        xMax: Math.max(...segment.map((w) => w.x + w.width)),
        text: segment
          .map((w) => w.text)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim(),
        words: segment,
      });
    };
    for (const w of ws) {
      if (segment.length > 0 && w.x - prevEnd > gapLimit) {
        flush();
        segment = [];
      }
      segment.push(w);
      prevEnd = w.x + w.width;
    }
    flush();
  }
  return lines.sort((a, b) => a.y - b.y || a.xMin - b.xMin);
}

const OCR_PRICE_RE =
  /^\d+\/\$?\d+(?:\.\d+)?$|^\$+\d+(?:\.\d+)?$|^\d+\.\d{2}$/;

function findPriceInWords(words: OcrWord[]): {
  price: number;
  mult: number;
  text: string;
  x: number;
  y: number;
} | null {
  const sorted = [...words].sort((a, b) => a.x - b.x);
  for (let i = 0; i < sorted.length; i++) {
    let w = sorted[i];
    let token = w.text;
    if (token === "$" && sorted[i + 1] && /^\d{1,4}$/.test(sorted[i + 1].text)) {
      const next = sorted[i + 1];
      if (Math.abs(next.y - w.y) <= Math.max(16, w.height)) {
        token = `$${next.text}`;
        w = next;
      }
    }
    if (!OCR_PRICE_RE.test(token)) continue;
    const parsed = parsePriceToken(
      token.startsWith("$") || token.includes("/") ? token : `$${token}`,
    );
    if (!parsed) continue;
    // "2 for $" + next numeric word ("2 for $7")
    let mult = parsed.mult;
    if (mult === 1) {
      const lineNear = sorted.filter(
        (o) => Math.abs(o.y - w.y) <= Math.max(16, w.height * 0.7),
      );
      const forWord = lineNear.find(
        (o) => /^for$/i.test(o.text) && o.x < w.x && w.x - (o.x + o.width) < 90,
      );
      if (forWord) {
        const countTok = lineNear
          .filter(
            (o) =>
              /^\d+$/.test(o.text) &&
              o.x < forWord.x &&
              forWord.x - (o.x + o.width) < 90,
          )
          .sort((a, b) => b.x - a.x)[0];
        if (countTok) mult = Number(countTok.text);
      }
    }
    return {
      price: parsed.price,
      mult,
      text: token,
      x: w.x,
      y: w.y + w.height / 2,
    };
  }
  return null;
}

// Find products matching `query` in OCR'd flyer words. Flyer titles and
// prices are left-aligned at the card edge, so the price for a matched name
// line sits below it at nearly the same x — that keeps packaging text on a
// product photo from borrowing the neighbouring card's price.
export function searchOcrWords(
  words: OcrWord[],
  query: string,
  options: { page?: number | null } = {},
): DealCard[] {
  const pattern = queryPattern(query);
  if (!pattern) return [];
  const lines = buildOcrLines(words);
  const cards: DealCard[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    if (!pattern.test(line.text)) continue;
    const alphaWords = line.words.filter((w) => /[A-Za-z]{2,}/.test(w.text));
    if (alphaWords.length === 0) continue;
    const cardLeft = Math.min(...alphaWords.map((w) => w.x));
    const xTol = 60;

    // Prefer a price below the name with the same left alignment.
    const priceCandidates = words.filter((w) => {
      const tok = w.text.trim();
      if (!OCR_PRICE_RE.test(tok)) return false;
      if (w.x < cardLeft - 45 || w.x > cardLeft + xTol) return false;
      const cy = w.y + w.height / 2;
      return cy >= line.y - 25 && cy <= line.y + 280;
    });
    const priceHit = findPriceInWords(priceCandidates);

    const nameParts: string[] = [];
    const cardLines = lines.filter(
      (l) =>
        l.xMin >= cardLeft - 45 &&
        l.xMin <= cardLeft + 85 &&
        l.y >= line.y - 160 &&
        l.y <= (priceHit ? priceHit.y + 5 : line.y + 120),
    );
    for (const l of cardLines) {
      const text = l.text.trim();
      if (!text) continue;
      if (l.words.some((w) => OCR_PRICE_RE.test(w.text))) continue;
      if (/save\b/i.test(text) && text.length < 40) continue;
      if (/^(selected varieties|selected var\.?)$/i.test(text)) continue;
      const sizeMatch = parseSize(text);
      if (sizeMatch && text.replace(sizeMatch.sizeText, "").trim().length < 8) {
        continue;
      }
      if (/^[^A-Za-z]*$/.test(text)) continue;
      nameParts.push(text);
    }
    const name = nameParts.join(" ").replace(/\s+/g, " ").trim();
    if (!name) continue;
    // Without a price, avoid single stray words pulled off product packaging.
    if (!priceHit && alphaWords.length < 2) continue;
    dealsSeen: {
      const key = `${Math.round(line.y)}|${priceHit?.price ?? "none"}|${name}`;
      if (seen.has(key)) break dealsSeen;
      seen.add(key);
      const sizeFromName =
        nameParts.map((part) => parseSize(part)).find(Boolean)?.sizeText ?? "";
      cards.push({
        page: options.page ?? null,
        name,
        size: sizeFromName,
        price: priceHit?.price ?? null,
        mult: priceHit?.mult ?? 1,
        save: "",
        anchorX: priceHit?.x ?? cardLeft,
        anchorY: priceHit?.y ?? line.y,
      });
    }
  }
  return cards;
}

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------

export function toDeal(
  store: StoreId,
  card: DealCard,
  extra: { flyerSlug?: string } = {},
): Deal {
  const price = card.price;
  const effectivePrice =
    price == null ? null : card.mult > 1 ? price / card.mult : price;
  const sizeInfo = card.size ? parseSize(card.size) : parseSize(card.name);
  const unit = formatUnitPrice(effectivePrice, sizeInfo);
  const priceText =
    price == null
      ? "price in flyer"
      : card.mult > 1
        ? `${card.mult} for $${price.toFixed(2)}`
        : `$${price.toFixed(2)}`;
  return {
    store,
    storeName: STORE_NAMES[store],
    product: card.name,
    effectivePrice,
    priceText,
    unitPrice: unit?.value ?? null,
    unitPriceText: unit?.text ?? null,
    size: card.size || sizeInfo?.sizeText || "",
    saleStory: card.save.replace(/^save\s*/i, "Save "),
    page: card.page,
    flyerSlug: extra.flyerSlug,
  };
}

// Sort best-first. Use unit price only when every priced match has a known
// size (so "half gallon" beats "quart"); otherwise compare package prices,
// since an unknown size would otherwise look artificially cheap or expensive.
export function rankDeals(deals: Deal[]): Deal[] {
  const priced = deals.filter((d) => d.effectivePrice != null);
  const allHaveUnit =
    priced.length > 0 && priced.every((d) => d.unitPrice != null);
  const score = (d: Deal) => {
    if (d.effectivePrice == null) return Number.POSITIVE_INFINITY;
    return allHaveUnit ? (d.unitPrice ?? d.effectivePrice) : d.effectivePrice;
  };
  return [...deals].sort((a, b) => {
    const diff = score(a) - score(b);
    if (diff !== 0) return diff;
    return a.product.localeCompare(b.product);
  });
}
