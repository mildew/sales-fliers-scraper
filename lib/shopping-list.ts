export type ShoppingStore =
  | "food-coop"
  | "albertsons"
  | "shop-n-kart"
  | "costco"
  | "market-of-choice";

export interface ShoppingItem {
  id: string;
  text: string;
  done: boolean;
}

export const SHOPPING_LIST_UPDATED = "shopping-list-updated";

export function getShoppingStorageKey(store: ShoppingStore) {
  return `shopping-list:${store}`;
}

export function loadShoppingItems(store: ShoppingStore): ShoppingItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getShoppingStorageKey(store));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ShoppingItem[]) : [];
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

export function addShoppingItem(
  store: ShoppingStore,
  text: string,
): ShoppingItem | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const item: ShoppingItem = {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    text: trimmed,
    done: false,
  };
  const items = [...loadShoppingItems(store), item];
  saveShoppingItems(store, items);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(SHOPPING_LIST_UPDATED, { detail: { store, item } }),
    );
  }
  return item;
}
