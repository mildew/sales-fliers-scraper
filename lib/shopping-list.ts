export type ShoppingStore =
  | "food-coop"
  | "albertsons"
  | "shop-n-kart"
  | "costco"
  | "market-of-choice";

export const SHOPPING_STORES: { key: ShoppingStore; label: string }[] = [
  { key: "food-coop", label: "Food Coop" },
  { key: "albertsons", label: "Albertsons" },
  { key: "shop-n-kart", label: "Shop N Kart" },
  { key: "costco", label: "Costco" },
  { key: "market-of-choice", label: "Market of Choice" },
];

export const SHOPPING_CATEGORIES = [
  "Produce",
  "Dairy & Eggs",
  "Meat & Seafood",
  "Bakery",
  "Frozen",
  "Pantry",
  "Drinks",
  "Household",
  "Other",
] as const;

export type ShoppingCategory = (typeof SHOPPING_CATEGORIES)[number];

export interface ShoppingItem {
  id: string;
  text: string;
  done: boolean;
  qty?: string;
  note?: string;
  category?: ShoppingCategory;
}

export const SHOPPING_LIST_UPDATED = "shopping-list-updated";
export const SHOPPING_PREFS_KEYS = {
  view: "shopping-list:last-view",
  addStore: "shopping-list:add-store",
  sort: "shopping-list:sort",
  hideDone: "shopping-list:hide-done",
  trip: "shopping-list:trip-mode",
  collapsed: "shopping-list:collapsed",
  history: "shopping-list:history",
} as const;

const CATEGORY_KEYWORDS: Record<ShoppingCategory, string[]> = {
  Produce: [
    "apple",
    "banana",
    "orange",
    "lemon",
    "lime",
    "berry",
    "berries",
    "strawberr",
    "blueberr",
    "grape",
    "melon",
    "lettuce",
    "spinach",
    "kale",
    "tomato",
    "potato",
    "onion",
    "garlic",
    "carrot",
    "broccoli",
    "cucumber",
    "pepper",
    "avocado",
    "mushroom",
    "pear",
    "peach",
    "plum",
    "herb",
    "cilantro",
    "parsley",
    "basil",
    "squash",
    "zucchini",
    "celery",
    "corn",
    "fruit",
    "vegetable",
    "produce",
  ],
  "Dairy & Eggs": [
    "milk",
    "cheese",
    "yogurt",
    "butter",
    "cream",
    "egg",
    "buttermilk",
    "mozzarella",
    "cheddar",
    "parmesan",
    "kefir",
    "sour cream",
  ],
  "Meat & Seafood": [
    "chicken",
    "beef",
    "pork",
    "turkey",
    "lamb",
    "bacon",
    "sausage",
    "salmon",
    "shrimp",
    "fish",
    "tuna",
    "steak",
    "ground",
    "roast",
    "deli",
    "ham",
    "hot dog",
  ],
  Bakery: [
    "bread",
    "bagel",
    "tortilla",
    "croissant",
    "bun",
    "roll",
    "muffin",
    "cake",
    "baguette",
    "pita",
    "donut",
    "pastry",
    "sourdough",
  ],
  Frozen: [
    "frozen",
    "ice cream",
    "icecream",
    "popsicle",
    "pizza",
    "fries",
    "nugget",
  ],
  Pantry: [
    "pasta",
    "rice",
    "bean",
    "lentil",
    "cereal",
    "oats",
    "flour",
    "sugar",
    "salt",
    "pepper",
    "oil",
    "vinegar",
    "sauce",
    "soup",
    "can",
    "canned",
    "jar",
    "peanut butter",
    "jam",
    "spice",
    "chip",
    "cracker",
    "nut",
    "coffee",
    "tea",
    "honey",
    "syrup",
    "broth",
    "snack",
  ],
  Drinks: [
    "juice",
    "soda",
    "water",
    "sparkling",
    "beer",
    "wine",
    "seltzer",
    "kombucha",
    "drink",
    "coffee",
    "tea",
  ],
  Household: [
    "paper",
    "towel",
    "tissue",
    "toilet",
    "soap",
    "shampoo",
    "conditioner",
    "detergent",
    "cleaner",
    "sponge",
    "trash",
    "foil",
    "wrap",
    "bag",
    "toothpaste",
    "deodorant",
    "razor",
    "vitamin",
    "medicine",
    "battery",
    "light bulb",
  ],
  Other: [],
};

export function getShoppingStorageKey(store: ShoppingStore) {
  return `shopping-list:${store}`;
}

export function getStoreLabel(store: ShoppingStore): string {
  return SHOPPING_STORES.find((s) => s.key === store)?.label ?? store;
}

export function guessCategory(text: string): ShoppingCategory {
  const lower = text.toLowerCase();
  for (const category of SHOPPING_CATEGORIES) {
    if (category === "Other") continue;
    if (
      CATEGORY_KEYWORDS[category].some((keyword) => lower.includes(keyword))
    ) {
      return category;
    }
  }
  return "Other";
}

export function normalizeItem(raw: unknown): ShoppingItem | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<ShoppingItem>;
  if (typeof item.text !== "string" || !item.text.trim()) return null;
  const text = item.text.trim();
  const category =
    typeof item.category === "string" &&
    (SHOPPING_CATEGORIES as readonly string[]).includes(item.category)
      ? (item.category as ShoppingCategory)
      : guessCategory(text);
  return {
    id:
      typeof item.id === "string" && item.id
        ? item.id
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    text,
    done: Boolean(item.done),
    qty: typeof item.qty === "string" && item.qty.trim() ? item.qty.trim() : undefined,
    note: typeof item.note === "string" && item.note.trim() ? item.note.trim() : undefined,
    category,
  };
}

export function loadShoppingItems(store: ShoppingStore): ShoppingItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getShoppingStorageKey(store));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeItem)
      .filter((item): item is ShoppingItem => item !== null);
  } catch {
    return [];
  }
}

export function saveShoppingItems(store: ShoppingStore, items: ShoppingItem[]) {
  try {
    localStorage.setItem(getShoppingStorageKey(store), JSON.stringify(items));
  } catch {
    // ignore
  }
}

export function parseItemInput(input: string): { text: string; qty?: string } {
  const trimmed = input.trim();
  const match = trimmed.match(
    /^(\d+(?:[.,\/]\d+)?(?:\s+\d+\/\d+)?)\s*(pounds?|ounces?|kilograms?|grams?|liters?|milliliters?|tablespoons?|teaspoons?|cups?|lbs?|oz|fl oz|gal|qt|pt|kg|g|ml|l|ct|pk|pack|bunch|bag|can|jar|box|bottle|cloves?|slices?|heads?|stalks?|loaves?|dozen)?\s+(.+)$/i,
  );
  if (!match) return { text: trimmed };
  const rest = match[3].trim();
  if (!rest) return { text: trimmed };
  const unit = match[2] ? ` ${match[2].toLowerCase()}` : "";
  return { text: rest, qty: `${match[1]}${unit}` };
}

export function formatShoppingItem(
  item: Pick<ShoppingItem, "text" | "qty" | "note">,
): string {
  return [item.qty, item.text].filter(Boolean).join(" ").trim();
}

export function makeShoppingItem(
  input: string,
  options: {
    qty?: string;
    note?: string;
    category?: ShoppingCategory;
    done?: boolean;
  } = {},
): ShoppingItem | null {
  const parsed = parseItemInput(input);
  if (!parsed.text) return null;
  const qty = options.qty?.trim() || parsed.qty;
  return {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    text: parsed.text,
    done: Boolean(options.done),
    qty: qty || undefined,
    note: options.note?.trim() || undefined,
    category: options.category ?? guessCategory(`${parsed.text} ${options.note ?? ""}`),
  };
}

export function parseBulkItems(text: string): string[] {
  const lines = text
    .split(/\r?\n/)
    .flatMap((line) =>
      line.includes(",") || line.includes(";")
        ? line.split(/[;,]/)
        : [line],
    )
    .map((line) => line.replace(/^\s*[-*•☐\[\]xX]+\s*/, "").trim())
    .filter(Boolean);
  const seen = new Set<string>();
  return lines.filter((line) => {
    const key = line.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function getShoppingHistory(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SHOPPING_PREFS_KEYS.history);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string").slice(0, 50)
      : [];
  } catch {
    return [];
  }
}

export function rememberShoppingHistory(entries: string[]) {
  if (typeof window === "undefined") return;
  const clean = entries.map((v) => v.trim()).filter(Boolean);
  if (clean.length === 0) return;
  const existing = getShoppingHistory();
  const merged = [...clean.reverse(), ...existing].filter(
    (v, i, all) => all.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i,
  );
  try {
    localStorage.setItem(
      SHOPPING_PREFS_KEYS.history,
      JSON.stringify(merged.slice(0, 50)),
    );
  } catch {
    // ignore
  }
}

export function addShoppingItem(
  store: ShoppingStore,
  text: string,
  options?: { qty?: string; note?: string; category?: ShoppingCategory },
): ShoppingItem | null {
  const item = makeShoppingItem(text, options);
  if (!item) return null;
  const items = [...loadShoppingItems(store), item];
  saveShoppingItems(store, items);
  rememberShoppingHistory([formatShoppingItem(item)]);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(SHOPPING_LIST_UPDATED, { detail: { store, item } }),
    );
  }
  return item;
}

export function addShoppingItems(
  store: ShoppingStore,
  lines: string[],
  options: { dedupe?: boolean } = {},
): { added: number; skipped: number; items: ShoppingItem[] } {
  const existing = loadShoppingItems(store);
  const seen = new Set(
    existing.map((item) => item.text.trim().toLowerCase()),
  );
  const items: ShoppingItem[] = [];
  let skipped = 0;
  for (const line of lines) {
    const item = makeShoppingItem(line);
    if (!item) continue;
    const key = item.text.trim().toLowerCase();
    if (options.dedupe && seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    items.push(item);
  }
  if (items.length > 0) {
    saveShoppingItems(store, [...existing, ...items]);
    rememberShoppingHistory(items.map(formatShoppingItem));
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(SHOPPING_LIST_UPDATED, {
          detail: { store, items },
        }),
      );
    }
  }
  return { added: items.length, skipped, items };
}

export function reorderShoppingItems(
  items: ShoppingItem[],
  fromId: string,
  toId: string,
): ShoppingItem[] {
  const fromIndex = items.findIndex((i) => i.id === fromId);
  const toIndex = items.findIndex((i) => i.id === toId);
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return items;
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  const insertAt = next.findIndex((i) => i.id === toId);
  next.splice(insertAt < 0 ? next.length : insertAt, 0, moved);
  return next;
}

export function moveShoppingItem(
  items: ShoppingItem[],
  id: string,
  direction: -1 | 1,
): ShoppingItem[] {
  const index = items.findIndex((i) => i.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function mergeRestoredItems(
  snapshot: ShoppingItem[],
  current: ShoppingItem[],
): ShoppingItem[] {
  const snapshotIds = new Set(snapshot.map((i) => i.id));
  return [
    ...snapshot,
    ...current.filter((i) => !snapshotIds.has(i.id)),
  ];
}

export function orderDisplayItems(
  items: ShoppingItem[],
  options: { hideDone?: boolean; sortMode?: "manual" | "alpha" | "category" },
): ShoppingItem[] {
  const visible = options.hideDone
    ? items.filter((i) => !i.done)
    : items.filter(Boolean);
  const sorted =
    options.sortMode === "alpha"
      ? [...visible].sort((a, b) =>
          formatShoppingItem(a).localeCompare(formatShoppingItem(b)),
        )
      : [...visible];
  return [
    ...sorted.filter((i) => !i.done),
    ...sorted.filter((i) => i.done),
  ];
}
