import { test } from "node:test";
import assert from "node:assert/strict";

import {
  addShoppingItems,
  formatShoppingItem,
  getShoppingHistory,
  guessCategory,
  loadShoppingItems,
  mergeRestoredItems,
  moveShoppingItem,
  orderDisplayItems,
  parseBulkItems,
  parseItemInput,
  reorderShoppingItems,
} from "./shopping-list.ts";

const storage = new Map();
const mockStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};
globalThis.localStorage = mockStorage;
globalThis.window = { localStorage: mockStorage, dispatchEvent: () => {} };

test("parseItemInput splits common quantities and leaves 2% milk alone", () => {
  assert.deepEqual(parseItemInput("2 lb butter"), {
    text: "butter",
    qty: "2 lb",
  });
  assert.deepEqual(parseItemInput("3 eggs"), { text: "eggs", qty: "3" });
  assert.deepEqual(parseItemInput("2 pounds chicken thighs"), {
    text: "chicken thighs",
    qty: "2 pounds",
  });
  assert.deepEqual(parseItemInput("2% milk"), { text: "2% milk" });
});

test("guessCategory groups common groceries", () => {
  assert.equal(guessCategory("bananas"), "Produce");
  assert.equal(guessCategory("whole milk"), "Dairy & Eggs");
  assert.equal(guessCategory("chicken breast"), "Meat & Seafood");
  assert.equal(guessCategory("sourdough bread"), "Bakery");
  assert.equal(guessCategory("frozen peas"), "Frozen");
  assert.equal(guessCategory("paper towels"), "Household");
  assert.equal(guessCategory("mystery thing"), "Other");
});

test("parseBulkItems handles lines, commas, semicolons, bullets and duplicates", () => {
  assert.deepEqual(
    parseBulkItems("- milk\neggs; bread\nmilk\n  * apples  "),
    ["milk", "eggs", "bread", "apples"],
  );
});

test("bulk add parses quantities, categorizes, dedupes and remembers history", () => {
  storage.clear();
  const result = addShoppingItems(
    "food-coop",
    ["2 lb butter", "milk", "milk", "bananas"],
    { dedupe: true },
  );
  assert.equal(result.added, 3);
  assert.equal(result.skipped, 1);
  const items = loadShoppingItems("food-coop");
  assert.equal(items.length, 3);
  assert.equal(items[0].qty, "2 lb");
  assert.equal(items[0].text, "butter");
  assert.equal(items[0].category, "Dairy & Eggs");
  assert.equal(items[2].category, "Produce");
  assert.ok(getShoppingHistory().includes("2 lb butter"));

  const again = addShoppingItems("food-coop", ["butter", "eggs"], {
    dedupe: true,
  });
  assert.equal(again.added, 1);
  assert.equal(again.skipped, 1);
});

test("legacy stored items migrate with a category on load", () => {
  storage.clear();
  storage.set(
    "shopping-list:market-of-choice",
    JSON.stringify([{ id: "old-1", text: "frozen peas", done: false }]),
  );
  const items = loadShoppingItems("market-of-choice");
  assert.equal(items.length, 1);
  assert.equal(items[0].category, "Frozen");
});

test("reorder, move, restore and display ordering", () => {
  const make = (id, text, done = false) => ({
    id,
    text,
    done,
    category: "Other",
  });
  const items = [make("a", "a"), make("b", "b"), make("c", "c")];
  assert.deepEqual(
    reorderShoppingItems(items, "c", "a").map((i) => i.id),
    ["c", "a", "b"],
  );
  assert.deepEqual(
    moveShoppingItem(items, "a", 1).map((i) => i.id),
    ["b", "a", "c"],
  );
  assert.equal(formatShoppingItem({ qty: "2 lb", text: "butter" }), "2 lb butter");
  const snapshot = [make("a", "a", true), make("b", "b")];
  const current = [make("b", "b"), make("d", "d")];
  assert.deepEqual(
    mergeRestoredItems(snapshot, current).map((i) => i.id),
    ["a", "b", "d"],
  );
  const mixed = [make("done", "z", true), make("open", "a")];
  assert.deepEqual(
    orderDisplayItems(mixed, { hideDone: true }).map((i) => i.id),
    ["open"],
  );
  assert.deepEqual(
    orderDisplayItems(mixed, { sortMode: "alpha" }).map((i) => i.id),
    ["open", "done"],
  );
});
