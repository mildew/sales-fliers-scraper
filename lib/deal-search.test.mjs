import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractPdfCards,
  parsePriceToken,
  parseSize,
  queryPattern,
  rankDeals,
  searchOcrWords,
  toDeal,
} from "./deal-search.ts";

test("parsePriceToken reads normal and superscript-cents prices", () => {
  assert.deepEqual(parsePriceToken("$4.49"), { price: 4.49, mult: 1 });
  assert.deepEqual(parsePriceToken("$495"), { price: 4.95, mult: 1 });
  assert.deepEqual(parsePriceToken("$1350"), { price: 13.5, mult: 1 });
  assert.deepEqual(parsePriceToken("$6"), { price: 6, mult: 1 });
  assert.deepEqual(parsePriceToken("2/$8"), { price: 8, mult: 2 });
  assert.equal(parsePriceToken("SAVE"), null);
});

test("parseSize normalizes weight, volume and counts", () => {
  const oz = parseSize("8 oz.");
  assert.equal(oz?.dimension, "weight");
  assert.equal(oz?.amount, 8);
  assert.equal(oz?.unit, "oz");

  const lb = parseSize("1 lb");
  assert.equal(lb?.amount, 16);

  const gal = parseSize("0.5 gal");
  assert.equal(gal?.dimension, "volume");
  assert.equal(gal?.amount, 64);

  const range = parseSize("5.5-7 oz");
  assert.equal(range?.amount, 5.5);

  assert.equal(parseSize("Talenti Gelato"), null);
});

test("queryPattern matches a word prefix, not a different word", () => {
  const p = queryPattern("butter");
  assert.ok(p?.test("Challenge Butter"));
  assert.ok(p?.test("Peanut Butter"));
  assert.ok(!p?.test("Butternut squash"));
  assert.ok(queryPattern("peanut butter")?.test("PB2 Peanut Butter"));
});

test("extractPdfCards rebuilds a product, size and price from layout items", () => {
  const pages = [
    {
      page: 2,
      items: [
        { str: "Green Valley", x: 313, y: 310, size: 12 },
        { str: "Cream Cheese", x: 313, y: 323, size: 12 },
        { str: "8 oz.", x: 313, y: 343, size: 9 },
        { str: "$", x: 313, y: 364, size: 21 },
        { str: "3", x: 326, y: 376, size: 36 },
        { str: "79", x: 348, y: 364, size: 21 },
        { str: "SAVE $1.70", x: 313, y: 387, size: 10 },
        { str: "Talenti", x: 23, y: 310, size: 12 },
        { str: "Gelato and Sorbet", x: 23, y: 323, size: 12 },
        { str: "16 oz.", x: 23, y: 333, size: 9 },
        { str: "$", x: 23, y: 354, size: 21 },
        { str: "4", x: 37, y: 366, size: 36 },
        { str: "49", x: 61, y: 354, size: 21 },
        { str: "SAVE $1.50", x: 23, y: 377, size: 10 },
      ],
    },
  ];
  const cards = extractPdfCards(pages);
  const cream = cards.find((c) => c.name.includes("Cream Cheese"));
  assert.ok(cream);
  assert.equal(cream?.price, 3.79);
  assert.equal(cream?.size, "8 oz");
  assert.equal(cream?.save, "SAVE $1.70");
  assert.equal(cream?.page, 2);
  const talenti = cards.find((c) => c.name.includes("Talenti"));
  assert.equal(talenti?.price, 4.49);
});

test("extractPdfCards handles 2/$ multi-buy prices", () => {
  const pages = [
    {
      page: 2,
      items: [
        { str: "Cascadian Farms", x: 168, y: 310, size: 12 },
        { str: "Hash Browns", x: 168, y: 336, size: 12 },
        { str: "16 oz.", x: 168, y: 346, size: 9 },
        { str: "2/$", x: 168, y: 367, size: 21 },
        { str: "8", x: 201, y: 379, size: 36 },
        { str: "SAVE $3.98 on 2", x: 168, y: 390, size: 10 },
      ],
    },
  ];
  const [card] = extractPdfCards(pages);
  assert.equal(card.price, 8);
  assert.equal(card.mult, 2);
});

test("searchOcrWords finds a butter card and its price from word boxes", () => {
  const words = [
    { text: "GreenValley", x: 1600, y: 487, width: 76, height: 35, conf: 78 },
    { text: "Butter", x: 1601, y: 513, width: 46, height: 30, conf: 96 },
    { text: "or", x: 1654, y: 524, width: 14, height: 12, conf: 96 },
    { text: "Organic", x: 1600, y: 543, width: 57, height: 20, conf: 95 },
    { text: "Cream", x: 1600, y: 566, width: 47, height: 15, conf: 95 },
    { text: "Cheese", x: 1652, y: 566, width: 51, height: 15, conf: 95 },
    { text: "8", x: 1600, y: 590, width: 10, height: 12, conf: 70 },
    { text: "oz", x: 1614, y: 590, width: 14, height: 12, conf: 70 },
    { text: "$495", x: 1603, y: 619, width: 64, height: 27, conf: 80 },
    // neighbouring card must not be pulled in
    { text: "Bubbies", x: 1932, y: 487, width: 49, height: 35, conf: 78 },
    { text: "Sauerkraut", x: 1932, y: 513, width: 81, height: 30, conf: 96 },
    { text: "$895", x: 1932, y: 619, width: 64, height: 27, conf: 80 },
  ];
  const cards = searchOcrWords(words, "butter");
  assert.equal(cards.length, 1);
  assert.match(cards[0].name, /GreenValley Butter/);
  assert.equal(cards[0].price, 4.95);
});

test("rankDeals compares package price when a size is unknown", () => {
  const deals = [
    toDeal("albertsons", {
      page: null,
      name: "Challenge Butter",
      size: "",
      price: 4.49,
      mult: 1,
      save: "",
      anchorX: 0,
      anchorY: 0,
    }),
    toDeal("shop-n-kart", {
      page: null,
      name: "Green Valley Butter",
      size: "8 oz",
      price: 4.95,
      mult: 1,
      save: "",
      anchorX: 0,
      anchorY: 0,
    }),
  ];
  const ranked = rankDeals(deals);
  assert.equal(ranked[0].store, "albertsons");
  assert.equal(ranked[0].priceText, "$4.49");
});

test("rankDeals compares unit price when all sizes are known", () => {
  const deals = [
    toDeal("shop-n-kart", {
      page: null,
      name: "Small Butter 4 oz",
      size: "4 oz",
      price: 2.5,
      mult: 1,
      save: "",
      anchorX: 0,
      anchorY: 0,
    }),
    toDeal("coop", {
      page: null,
      name: "Big Butter 16 oz",
      size: "16 oz",
      price: 4.49,
      mult: 1,
      save: "",
      anchorX: 0,
      anchorY: 0,
    }),
  ];
  const ranked = rankDeals(deals);
  assert.equal(ranked[0].store, "coop");
  assert.equal(ranked[0].unitPriceText, "$0.28/oz");
});
