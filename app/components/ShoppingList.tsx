"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  ListChecks,
  MoreHorizontal,
  Plus,
  Share2,
  ShoppingCart,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "@/recipe/lib/toast";
import {
  addShoppingItem,
  addShoppingItems,
  formatShoppingItem,
  getShoppingHistory,
  guessCategory,
  loadShoppingItems,
  mergeRestoredItems,
  moveShoppingItem,
  orderDisplayItems,
  parseBulkItems,
  rememberShoppingHistory,
  reorderShoppingItems,
  saveShoppingItems,
  SHOPPING_CATEGORIES,
  SHOPPING_LIST_UPDATED,
  SHOPPING_PREFS_KEYS,
  SHOPPING_STORES,
  type ShoppingCategory,
  type ShoppingItem,
  type ShoppingStore,
} from "@/lib/shopping-list";

type StoreView = ShoppingStore | "all";
type SortMode = "manual" | "alpha" | "category";
interface RowEntry {
  item: ShoppingItem;
  store: ShoppingStore;
}
interface Section {
  key: string;
  title: string;
  rows: RowEntry[];
  collapsible: boolean;
}
interface EditDraft {
  id: string;
  sourceStore: ShoppingStore;
  store: ShoppingStore;
  qty: string;
  text: string;
  note: string;
  category: ShoppingCategory;
}

const ALL_VIEW = "all" as const;

function writePref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage disabled: prefs just won't persist.
  }
}

function emptyItemsByStore(): Record<ShoppingStore, ShoppingItem[]> {
  const map = {} as Record<ShoppingStore, ShoppingItem[]>;
  for (const store of SHOPPING_STORES) map[store.key] = [];
  return map;
}

function isStoreView(value: string | null): value is StoreView {
  return (
    value === ALL_VIEW || SHOPPING_STORES.some((store) => store.key === value)
  );
}

function storeLabel(view: StoreView): string {
  if (view === ALL_VIEW) return "All stores";
  return SHOPPING_STORES.find((store) => store.key === view)?.label ?? view;
}

function toolbarButtonClass(active = false) {
  return `inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-40 ${
    active
      ? "border-primary/40 bg-primary/10 text-primary"
      : "border-transparent bg-muted/40 text-foreground hover:bg-muted/70"
  }`;
}

function iconToolbarButtonClass(active = false) {
  return `inline-flex size-10 items-center justify-center rounded-lg border transition-all disabled:pointer-events-none disabled:opacity-40 ${
    active
      ? "border-primary/40 bg-primary/10 text-primary"
      : "border-transparent bg-muted/40 text-foreground hover:bg-muted/70"
  }`;
}

export default function ShoppingList() {
  const [view, setView] = useState<StoreView>(() => {
    if (typeof window === "undefined") return "food-coop";
    try {
      const stored = window.localStorage.getItem(SHOPPING_PREFS_KEYS.view);
      return isStoreView(stored) ? stored : "food-coop";
    } catch {
      return "food-coop";
    }
  });
  const [addStore, setAddStore] = useState<ShoppingStore>(() => {
    if (typeof window === "undefined") return "food-coop";
    try {
      const stored = window.localStorage.getItem(SHOPPING_PREFS_KEYS.addStore);
      return SHOPPING_STORES.some((s) => s.key === stored)
        ? (stored as ShoppingStore)
        : "food-coop";
    } catch {
      return "food-coop";
    }
  });
  const [itemsByStore, setItemsByStore] = useState<
    Record<ShoppingStore, ShoppingItem[]>
  >(() => {
    const map = emptyItemsByStore();
    if (typeof window !== "undefined") {
      for (const store of SHOPPING_STORES) {
        map[store.key] = loadShoppingItems(store.key);
      }
    }
    return map;
  });
  const itemsRef = useRef(itemsByStore);
  useEffect(() => {
    itemsRef.current = itemsByStore;
  }, [itemsByStore]);

  const [sortMode, setSortMode] = useState<SortMode>(() => {
    if (typeof window === "undefined") return "manual";
    try {
      const stored = window.localStorage.getItem(SHOPPING_PREFS_KEYS.sort);
      return stored === "alpha" || stored === "category" ? stored : "manual";
    } catch {
      return "manual";
    }
  });
  const [hideDone, setHideDone] = useState(() => {
    try {
      return window.localStorage.getItem(SHOPPING_PREFS_KEYS.hideDone) === "1";
    } catch {
      return false;
    }
  });
  const [tripMode, setTripMode] = useState(() => {
    try {
      return window.localStorage.getItem(SHOPPING_PREFS_KEYS.trip) === "1";
    } catch {
      return false;
    }
  });
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => {
    try {
      const raw = window.localStorage.getItem(SHOPPING_PREFS_KEYS.collapsed);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  });
  const [history, setHistory] = useState<string[]>(() => getShoppingHistory());
  const [inputValue, setInputValue] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [copied, setCopied] = useState(false);
  const [canShare] = useState(
    () => typeof navigator !== "undefined" && typeof navigator.share === "function",
  );
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const draggingRef = useRef<{ store: ShoppingStore; id: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);

  const refreshHistory = useCallback(() => {
    setHistory(getShoppingHistory());
  }, []);

  // Pick up adds from the flyer viewers.
  useEffect(() => {
    const onUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ store?: ShoppingStore }>).detail;
      const stores = detail?.store
        ? [detail.store]
        : SHOPPING_STORES.map((s) => s.key);
      const next = { ...itemsRef.current };
      for (const store of stores) next[store] = loadShoppingItems(store);
      itemsRef.current = next;
      setItemsByStore(next);
      refreshHistory();
    };
    window.addEventListener(SHOPPING_LIST_UPDATED, onUpdate);
    return () => window.removeEventListener(SHOPPING_LIST_UPDATED, onUpdate);
  }, [refreshHistory]);

  useEffect(() => {
    writePref(SHOPPING_PREFS_KEYS.view, view);
  }, [view]);
  useEffect(() => {
    writePref(SHOPPING_PREFS_KEYS.addStore, addStore);
  }, [addStore]);

  // Trip mode keeps the screen awake while shopping.
  useEffect(() => {
    if (!tripMode) return;
    type Sentinel = { release?: () => Promise<void> };
    type WakeLockNav = Navigator & {
      wakeLock?: { request?: (type: string) => Promise<Sentinel> };
    };
    let sentinel: Sentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      if (cancelled) return;
      const wakeLock = (navigator as WakeLockNav).wakeLock;
      if (!wakeLock?.request) return;
      try {
        sentinel = await wakeLock.request("screen");
      } catch {
        // Unsupported / denied — trip mode still works without it.
      }
    };
    void acquire();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void sentinel?.release?.().catch(() => {});
    };
  }, [tripMode]);

  // Close the dropdowns on outside click.
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
      if (actionsRef.current && !actionsRef.current.contains(e.target as Node)) {
        setActionsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const commitStores = useCallback(
    (updates: Partial<Record<ShoppingStore, ShoppingItem[]>>) => {
      const nextMap = { ...itemsRef.current };
      for (const [store, items] of Object.entries(updates)) {
        if (!items) continue;
        nextMap[store as ShoppingStore] = items;
        saveShoppingItems(store as ShoppingStore, items);
      }
      itemsRef.current = nextMap;
      setItemsByStore(nextMap);
    },
    [],
  );

  const updateStore = useCallback(
    (
      store: ShoppingStore,
      updater: (items: ShoppingItem[]) => ShoppingItem[],
    ) => {
      const current = itemsRef.current[store] ?? loadShoppingItems(store);
      commitStores({ [store]: updater(current) });
    },
    [commitStores],
  );

  const refreshStoreFromStorage = useCallback((store: ShoppingStore) => {
    const next = { ...itemsRef.current, [store]: loadShoppingItems(store) };
    itemsRef.current = next;
    setItemsByStore(next);
  }, []);

  const showUndo = (message: string, onUndo: () => void) => {
    const id = toast(message, {
      duration: 6000,
      action: {
        label: "Undo",
        onClick: () => {
          toast.dismiss(id);
          onUndo();
        },
      },
    });
  };

  const targetStore: ShoppingStore = view === ALL_VIEW ? addStore : view;
  const entries: RowEntry[] =
    view === ALL_VIEW
      ? SHOPPING_STORES.flatMap((store) =>
          (itemsByStore[store.key] ?? []).map((item) => ({
            item,
            store: store.key,
          })),
        )
      : (itemsByStore[view] ?? []).map((item) => ({ item, store: view }));
  const totalCount = entries.length;
  const doneCount = entries.filter((entry) => entry.item.done).length;
  const remainingCount = totalCount - doneCount;
  const progressPercent = totalCount ? Math.round((doneCount / totalCount) * 100) : 0;
  const effectiveHideDone = hideDone || tripMode;

  const handleAdd = () => {
    const text = inputValue.trim();
    if (!text) return;
    const item = addShoppingItem(targetStore, text);
    if (!item) return;
    refreshStoreFromStorage(targetStore);
    refreshHistory();
    setInputValue("");
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleBulkAdd = () => {
    const lines = parseBulkItems(bulkText);
    if (lines.length === 0) return;
    const result = addShoppingItems(targetStore, lines, { dedupe: true });
    refreshStoreFromStorage(targetStore);
    refreshHistory();
    if (result.added === 0) {
      toast(`All ${result.skipped} items are already on the list`);
      return;
    }
    toast.success(
      `Added ${result.added} item${result.added === 1 ? "" : "s"} to ${storeLabel(targetStore)} list${
        result.skipped ? ` · ${result.skipped} already there` : ""
      }`,
    );
    setBulkText("");
    setBulkOpen(false);
  };

  const toggleItem = (store: ShoppingStore, id: string) => {
    updateStore(store, (items) =>
      items.map((item) =>
        item.id === id ? { ...item, done: !item.done } : item,
      ),
    );
  };

  const removeItem = (store: ShoppingStore, id: string) => {
    const before = itemsRef.current[store] ?? [];
    const index = before.findIndex((item) => item.id === id);
    const removed = before[index];
    if (!removed) return;
    updateStore(store, (items) => items.filter((item) => item.id !== id));
    showUndo("Item removed", () => {
      updateStore(store, (items) => {
        if (items.some((item) => item.id === id)) return items;
        const next = [...items];
        next.splice(Math.min(Math.max(index, 0), next.length), 0, removed);
        return next;
      });
    });
  };

  const clearDone = () => {
    const stores: ShoppingStore[] =
      view === ALL_VIEW ? SHOPPING_STORES.map((s) => s.key) : [view];
    const snapshots: Partial<Record<ShoppingStore, ShoppingItem[]>> = {};
    const updates: Partial<Record<ShoppingStore, ShoppingItem[]>> = {};
    for (const store of stores) {
      const items = itemsRef.current[store] ?? [];
      snapshots[store] = items;
      updates[store] = items.filter((item) => !item.done);
    }
    if (doneCount === 0) return;
    commitStores(updates);
    showUndo(`Cleared ${doneCount} completed item${doneCount === 1 ? "" : "s"}`, () => {
      for (const store of stores) {
        const current = itemsRef.current[store] ?? [];
        updateStore(store, () =>
          mergeRestoredItems(snapshots[store] ?? [], current),
        );
      }
    });
  };

  const clearAll = () => {
    const stores: ShoppingStore[] =
      view === ALL_VIEW ? SHOPPING_STORES.map((s) => s.key) : [view];
    const snapshots: Partial<Record<ShoppingStore, ShoppingItem[]>> = {};
    const updates: Partial<Record<ShoppingStore, ShoppingItem[]>> = {};
    for (const store of stores) {
      snapshots[store] = itemsRef.current[store] ?? [];
      updates[store] = [];
    }
    if (totalCount === 0) return;
    commitStores(updates);
    showUndo(
      view === ALL_VIEW ? "All shopping lists cleared" : "Shopping list cleared",
      () => {
        for (const store of stores) {
          const current = itemsRef.current[store] ?? [];
          updateStore(store, () =>
            mergeRestoredItems(snapshots[store] ?? [], current),
          );
        }
      },
    );
  };

  const startEdit = (item: ShoppingItem, store: ShoppingStore) => {
    setEditDraft({
      id: item.id,
      sourceStore: store,
      store,
      qty: item.qty ?? "",
      text: item.text,
      note: item.note ?? "",
      category: item.category ?? guessCategory(item.text),
    });
  };

  const saveEdit = () => {
    if (!editDraft) return;
    const text = editDraft.text.trim();
    if (!text) return;
    const sourceItems = itemsRef.current[editDraft.sourceStore] ?? [];
    const original = sourceItems.find((item) => item.id === editDraft.id);
    const updated: ShoppingItem = {
      id: editDraft.id,
      text,
      done: original?.done ?? false,
      qty: editDraft.qty.trim() || undefined,
      note: editDraft.note.trim() || undefined,
      category: editDraft.category || guessCategory(text),
    };
    if (editDraft.store === editDraft.sourceStore) {
      updateStore(editDraft.sourceStore, (items) =>
        items.map((item) => (item.id === editDraft.id ? updated : item)),
      );
    } else {
      const targetItems = itemsRef.current[editDraft.store] ?? [];
      commitStores({
        [editDraft.sourceStore]: sourceItems.filter(
          (item) => item.id !== editDraft.id,
        ),
        [editDraft.store]: [...targetItems, updated],
      });
    }
    rememberShoppingHistory([formatShoppingItem(updated)]);
    refreshHistory();
    setEditDraft(null);
  };

  const moveItem = (store: ShoppingStore, id: string, direction: -1 | 1) => {
    updateStore(store, (items) => moveShoppingItem(items, id, direction));
  };

  const handleDragStart = (
    e: React.DragEvent<HTMLSpanElement>,
    store: ShoppingStore,
    id: string,
  ) => {
    if (sortMode !== "manual") return;
    draggingRef.current = { store, id };
    setDraggingId(id);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
  };

  const handleDragOver = (
    e: React.DragEvent<HTMLLIElement>,
    store: ShoppingStore,
    targetId: string,
  ) => {
    const dragging = draggingRef.current;
    if (sortMode !== "manual" || !dragging) return;
    if (dragging.store !== store || dragging.id === targetId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

  const handleDrop = (
    e: React.DragEvent<HTMLLIElement>,
    store: ShoppingStore,
    targetId: string,
  ) => {
    const dragging = draggingRef.current;
    if (sortMode !== "manual" || !dragging) return;
    e.preventDefault();
    if (dragging.store === store && dragging.id !== targetId) {
      updateStore(store, (items) =>
        reorderShoppingItems(items, dragging.id, targetId),
      );
    }
    draggingRef.current = null;
    setDraggingId(null);
  };

  const clearDrag = () => {
    draggingRef.current = null;
    setDraggingId(null);
  };

  const toggleCollapsed = (key: string) => {
    setCollapsed((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      writePref(SHOPPING_PREFS_KEYS.collapsed, JSON.stringify(next));
      return next;
    });
  };

  const toggleDoneGroup = (key: string) => {
    setCollapsed((prev) => {
      const next = { ...prev, [key]: !(prev[key] ?? true) };
      writePref(SHOPPING_PREFS_KEYS.collapsed, JSON.stringify(next));
      return next;
    });
  };

  const sortedRows = (rows: RowEntry[]): RowEntry[] => {
    const filtered = effectiveHideDone
      ? rows.filter((entry) => !entry.item.done)
      : rows;
    const arr = [...filtered];
    if (sortMode === "alpha" || sortMode === "category") {
      arr.sort((a, b) =>
        formatShoppingItem(a.item).localeCompare(formatShoppingItem(b.item)),
      );
    }
    return [
      ...arr.filter((entry) => !entry.item.done),
      ...arr.filter((entry) => entry.item.done),
    ];
  };

  const sections: Section[] = [];
  if (sortMode === "category") {
    for (const category of SHOPPING_CATEGORIES) {
      const rows = sortedRows(
        entries.filter(
          (entry) => (entry.item.category ?? "Other") === category,
        ),
      );
      if (rows.length > 0) {
        sections.push({
          key: `category:${category}`,
          title: category,
          rows,
          collapsible: true,
        });
      }
    }
  } else if (view === ALL_VIEW) {
    for (const store of SHOPPING_STORES) {
      const rows = sortedRows(
        entries.filter((entry) => entry.store === store.key),
      );
      if (rows.length > 0) {
        sections.push({
          key: `store:${store.key}`,
          title: store.label,
          rows,
          collapsible: true,
        });
      }
    }
  } else {
    const rows = sortedRows(entries);
    if (rows.length > 0) {
      sections.push({ key: "flat", title: "", rows, collapsible: false });
    }
  }

  const suggestions = Array.from(
    new Set([
      ...history,
      ...SHOPPING_STORES.flatMap((store) =>
        (itemsByStore[store.key] ?? []).map((item) =>
          formatShoppingItem(item),
        ),
      ),
    ]),
  ).slice(0, 100);

  const buildShareText = () => {
    const lineFor = (item: ShoppingItem) =>
      `${item.done ? "[x]" : "[ ]"} ${formatShoppingItem(item)}${
        item.note ? ` (${item.note})` : ""
      }`;
    const lines: string[] = [];
    const listSort: SortMode =
      sortMode === "manual" ? "manual" : "alpha";
    if (view === ALL_VIEW) {
      for (const store of SHOPPING_STORES) {
        const rows = orderDisplayItems(itemsByStore[store.key] ?? [], {
          hideDone: effectiveHideDone,
          sortMode: listSort,
        });
        if (rows.length === 0) continue;
        lines.push(`${store.label}:`);
        rows.forEach((item) => lines.push(`  ${lineFor(item)}`));
      }
    } else {
      const rows = orderDisplayItems(itemsByStore[view] ?? [], {
        hideDone: effectiveHideDone,
        sortMode: listSort,
      });
      rows.forEach((item) => lines.push(lineFor(item)));
    }
    return lines.join("\n");
  };

  const handleCopyList = async () => {
    const text = buildShareText();
    if (!text) {
      toast("Nothing to copy");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
      toast.success("List copied");
    } catch {
      toast.error("Could not copy the list");
    }
  };

  const handleShare = async () => {
    const text = buildShareText();
    if (!text || !navigator.share) return;
    try {
      await navigator.share({ title: "Shopping List", text });
    } catch {
      // User cancelled share.
    }
  };

  const activeViewLabel = storeLabel(view);
  const hideDoneToggleDisabled = tripMode;

  const renderRow = ({ item, store }: RowEntry) => {
    const isEditing =
      editDraft?.id === item.id && editDraft.sourceStore === store;
    if (isEditing && editDraft) {
      return (
        <li
          key={`${store}:${item.id}`}
          className="rounded-xl border border-primary/30 bg-muted/30 p-3"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveEdit();
            }}
            className="space-y-2"
          >
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                aria-label="Quantity"
                placeholder="Qty"
                value={editDraft.qty}
                onChange={(e) =>
                  setEditDraft({ ...editDraft, qty: e.target.value })
                }
                className="h-10 w-24 rounded-lg border border-border/60 bg-background px-3 text-sm focus:border-ring/50 focus:outline-none focus:ring-2 focus:ring-ring/30"
              />
              <input
                type="text"
                aria-label="Item name"
                value={editDraft.text}
                onChange={(e) =>
                  setEditDraft({ ...editDraft, text: e.target.value })
                }
                className="h-10 min-w-40 flex-1 rounded-lg border border-border/60 bg-background px-3 text-sm focus:border-ring/50 focus:outline-none focus:ring-2 focus:ring-ring/30"
              />
            </div>
            <input
              type="text"
              aria-label="Note"
              placeholder="Note (optional)"
              value={editDraft.note}
              onChange={(e) =>
                setEditDraft({ ...editDraft, note: e.target.value })
              }
              className="h-10 w-full rounded-lg border border-border/60 bg-background px-3 text-sm focus:border-ring/50 focus:outline-none focus:ring-2 focus:ring-ring/30"
            />
            <div className="flex flex-wrap gap-2">
              <select
                aria-label="Category"
                value={editDraft.category}
                onChange={(e) =>
                  setEditDraft({
                    ...editDraft,
                    category: e.target.value as ShoppingCategory,
                  })
                }
                className="h-10 rounded-lg border border-border/60 bg-background px-2 text-sm focus:border-ring/50 focus:outline-none focus:ring-2 focus:ring-ring/30"
              >
                {SHOPPING_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
              <select
                aria-label="Store"
                value={editDraft.store}
                onChange={(e) =>
                  setEditDraft({
                    ...editDraft,
                    store: e.target.value as ShoppingStore,
                  })
                }
                className="h-10 rounded-lg border border-border/60 bg-background px-2 text-sm focus:border-ring/50 focus:outline-none focus:ring-2 focus:ring-ring/30"
              >
                {SHOPPING_STORES.map((storeOption) => (
                  <option key={storeOption.key} value={storeOption.key}>
                    {storeOption.label}
                  </option>
                ))}
              </select>
              {sortMode === "manual" && (
                <>
                  <button
                    type="button"
                    onClick={() => moveItem(editDraft.sourceStore, item.id, -1)}
                    title="Move up"
                    aria-label="Move item up"
                    className="flex size-10 items-center justify-center rounded-lg border border-border/60 hover:bg-muted/60"
                  >
                    <ArrowUp className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveItem(editDraft.sourceStore, item.id, 1)}
                    title="Move down"
                    aria-label="Move item down"
                    className="flex size-10 items-center justify-center rounded-lg border border-border/60 hover:bg-muted/60"
                  >
                    <ArrowDown className="size-4" />
                  </button>
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={!editDraft.text.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-all hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-40"
              >
                <Check className="size-4" />
                Save
              </button>
              <button
                type="button"
                onClick={() => setEditDraft(null)}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border/60 px-4 text-sm font-medium transition-colors hover:bg-muted/60"
              >
                Cancel
              </button>
            </div>
          </form>
        </li>
      );
    }
    return (
      <li
        key={`${store}:${item.id}`}
        onDragOver={(e) => handleDragOver(e, store, item.id)}
        onDrop={(e) => handleDrop(e, store, item.id)}
        className={`group flex min-h-12 items-center gap-1.5 rounded-lg px-1.5 py-1 transition-colors ${
          item.done ? "bg-muted/30" : "hover:bg-muted/40"
        } ${draggingId === item.id ? "opacity-40" : ""}`}
      >
        {sortMode === "manual" && (
          <span
            draggable
            onDragStart={(e) => handleDragStart(e, store, item.id)}
            onDragEnd={clearDrag}
            title="Drag to reorder"
            aria-label={`Drag ${formatShoppingItem(item)} to reorder`}
            className="flex size-8 shrink-0 cursor-grab items-center justify-center rounded-md text-muted-foreground/60 transition-opacity hover:bg-muted/60 hover:text-foreground active:cursor-grabbing md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
          >
            <GripVertical className="size-4" />
          </span>
        )}
        <button
          type="button"
          onClick={() => toggleItem(store, item.id)}
          aria-label={
            item.done
              ? `Mark ${formatShoppingItem(item)} as not done`
              : `Mark ${formatShoppingItem(item)} as done`
          }
          aria-pressed={item.done}
          className={`flex size-9 shrink-0 items-center justify-center rounded-lg border-2 transition-all ${
            item.done
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border hover:border-primary/50"
          }`}
        >
          {item.done && <Check className="size-4" />}
        </button>
        <button
          type="button"
          onClick={() => startEdit(item, store)}
          title="Click to edit"
          className="min-w-0 flex-1 py-1 text-left"
        >
          <span
            className={`flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-sm ${
              item.done
                ? "text-muted-foreground line-through"
                : "text-foreground"
            }`}
          >
            {item.qty && (
              <span className="text-muted-foreground">{item.qty}</span>
            )}
            <span>{item.text}</span>
          </span>
          {item.note && (
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
              {item.note}
            </span>
          )}
          {!item.done && (
            <span className="mt-1 flex flex-wrap items-center gap-1">
              {sortMode !== "category" && (
                <span className="rounded-md bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-secondary-foreground">
                  {item.category ?? "Other"}
                </span>
              )}
              {view === ALL_VIEW && sortMode === "category" && (
                <span className="text-[11px] font-medium text-muted-foreground">
                  {storeLabel(store)}
                </span>
              )}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => removeItem(store, item.id)}
          aria-label={`Remove ${formatShoppingItem(item)}`}
          title="Remove item"
          className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-all hover:bg-destructive/10 hover:text-destructive md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
        >
          <X className="size-4" />
        </button>
      </li>
    );
  };

  return (
    <section className="mb-8">
      <div className="rounded-2xl border border-border/60 bg-card p-4 sm:p-8">
        {/* Header */}
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ShoppingCart className="size-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-card-foreground">
                Shopping List
              </h2>
              <p className="text-xs text-muted-foreground">
                {totalCount > 0
                  ? `${totalCount} item${totalCount === 1 ? "" : "s"}`
                  : "Add items you need to pick up"}
              </p>
            </div>
          </div>

          {/* View dropdown: All stores or one store */}
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setDropdownOpen(!dropdownOpen)}
              className="flex h-10 items-center gap-1.5 rounded-lg border border-border/60 bg-muted/40 px-3 text-sm font-medium text-foreground/80 transition-colors hover:bg-muted/80"
            >
              {activeViewLabel}
              <ChevronDown className="size-4 text-muted-foreground" />
            </button>
            {dropdownOpen && (
              <div className="absolute right-0 top-full z-20 mt-1 min-w-44 rounded-lg border border-border/60 bg-popover p-1 shadow-lg backdrop-blur-sm">
                <button
                  type="button"
                  onClick={() => {
                    setView(ALL_VIEW);
                    setDropdownOpen(false);
                  }}
                  className={`flex w-full items-center rounded-md px-3 py-2 text-left text-sm font-medium transition-colors ${
                    view === ALL_VIEW
                      ? "bg-primary/10 text-primary"
                      : "text-popover-foreground hover:bg-accent"
                  }`}
                >
                  All stores
                </button>
                <div className="my-1 h-px bg-border/60" />
                {SHOPPING_STORES.map((store) => (
                  <button
                    key={store.key}
                    type="button"
                    onClick={() => {
                      setView(store.key);
                      setAddStore(store.key);
                      setDropdownOpen(false);
                    }}
                    className={`w-full rounded-md px-3 py-2 text-left text-sm font-medium transition-colors ${
                      view === store.key
                        ? "bg-primary/10 text-primary"
                        : "text-popover-foreground hover:bg-accent"
                    }`}
                  >
                    {store.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Progress */}
        {totalCount > 0 && (
          <div className="mb-4">
            <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>
                {remainingCount === 0
                  ? "All done!"
                  : `${remainingCount} item${remainingCount === 1 ? "" : "s"} left`}
              </span>
              <span>
                {doneCount} / {totalCount} done
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* In All stores view, pick which list new items land in. */}
        {view === ALL_VIEW && (
          <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
            <span>Adding to</span>
            <select
              aria-label="Store to add new items to"
              value={addStore}
              onChange={(e) => setAddStore(e.target.value as ShoppingStore)}
              className="h-9 rounded-lg border border-border/60 bg-muted/30 px-2 text-sm font-medium text-foreground focus:border-ring/50 focus:outline-none focus:ring-2 focus:ring-ring/30"
            >
              {SHOPPING_STORES.map((store) => (
                <option key={store.key} value={store.key}>
                  {store.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Add row */}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAdd();
              }
            }}
            list="shopping-list-history"
            placeholder="Add an item, e.g. 2 lb butter, unsalted…"
            className="h-11 min-w-0 flex-1 rounded-lg border border-border/60 bg-muted/30 px-3 text-sm text-foreground placeholder:text-muted-foreground/60 transition-all focus:border-ring/50 focus:outline-none focus:ring-2 focus:ring-ring/30"
          />
          <datalist id="shopping-list-history">
            {suggestions.map((suggestion) => (
              <option key={suggestion} value={suggestion} />
            ))}
          </datalist>
          <button
            type="button"
            onClick={handleAdd}
            disabled={!inputValue.trim()}
            title="Add item"
            aria-label="Add item"
            className="flex size-11 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm transition-all hover:bg-primary/90 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40"
          >
            <Plus className="size-5" />
          </button>
        </div>

        {/* Bulk add */}
        {bulkOpen && (
          <div className="mb-3 rounded-xl border border-border/60 bg-muted/20 p-3">
            <label
              htmlFor="shopping-bulk"
              className="mb-1.5 block text-xs font-medium text-muted-foreground"
            >
              Paste one item per line (or comma/semicolon separated)
            </label>
            <textarea
              id="shopping-bulk"
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              rows={4}
              placeholder={"milk\neggs\n2 lb butter, unsalted"}
              className="mb-2 w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 focus:border-ring/50 focus:outline-none focus:ring-2 focus:ring-ring/30"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleBulkAdd}
                disabled={!bulkText.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-all hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-40"
              >
                <Plus className="size-4" />
                Add all
              </button>
              <button
                type="button"
                onClick={() => {
                  setBulkOpen(false);
                  setBulkText("");
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border/60 px-4 text-sm font-medium transition-colors hover:bg-muted/60"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Toolbar */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !tripMode;
              setTripMode(next);
              writePref(SHOPPING_PREFS_KEYS.trip, next ? "1" : "0");
            }}
            aria-pressed={tripMode}
            title="Trip mode: hide completed and keep screen awake"
            className={toolbarButtonClass(tripMode)}
          >
            <ListChecks className="size-4" />
            Trip mode
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !hideDone;
              setHideDone(next);
              writePref(SHOPPING_PREFS_KEYS.hideDone, next ? "1" : "0");
            }}
            disabled={hideDoneToggleDisabled}
            aria-pressed={effectiveHideDone}
            aria-label={
              effectiveHideDone
                ? "Show completed items"
                : "Hide completed items"
            }
            title={
              tripMode
                ? "Trip mode always hides completed items"
                : effectiveHideDone
                  ? "Show completed items"
                  : "Hide completed items"
            }
            className={iconToolbarButtonClass(effectiveHideDone)}
          >
            {effectiveHideDone ? (
              <Eye className="size-4" />
            ) : (
              <EyeOff className="size-4" />
            )}
          </button>
          <select
            aria-label="Sort items"
            value={sortMode}
            onChange={(e) => {
              const value = e.target.value as SortMode;
              setSortMode(value);
              writePref(SHOPPING_PREFS_KEYS.sort, value);
            }}
            className="h-10 rounded-lg border border-transparent bg-muted/40 px-2.5 text-sm font-medium text-foreground focus:border-ring/50 focus:outline-none focus:ring-2 focus:ring-ring/30"
          >
            <option value="manual">Manual order</option>
            <option value="alpha">A–Z</option>
            <option value="category">Categories</option>
          </select>
          <div className="relative ml-auto" ref={actionsRef}>
            <button
              type="button"
              onClick={() => setActionsOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={actionsOpen}
              aria-label="More list actions"
              title="More actions"
              className={iconToolbarButtonClass(actionsOpen)}
            >
              <MoreHorizontal className="size-5" />
            </button>
            {actionsOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full z-20 mt-1 min-w-52 rounded-lg border border-border/60 bg-popover p-1 shadow-lg backdrop-blur-sm"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActionsOpen(false);
                    setBulkOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium text-popover-foreground transition-colors hover:bg-accent"
                >
                  <Plus className="size-4" />
                  Bulk add
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActionsOpen(false);
                    void handleCopyList();
                  }}
                  disabled={totalCount === 0}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium text-popover-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
                >
                  {copied ? (
                    <Check className="size-4" />
                  ) : (
                    <Copy className="size-4" />
                  )}
                  {copied ? "Copied" : "Copy list"}
                </button>
                {canShare && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActionsOpen(false);
                      void handleShare();
                    }}
                    disabled={totalCount === 0}
                    className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium text-popover-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
                  >
                    <Share2 className="size-4" />
                    Share list
                  </button>
                )}
                {doneCount > 0 && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActionsOpen(false);
                      clearDone();
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium text-popover-foreground transition-colors hover:bg-accent"
                  >
                    <Trash2 className="size-4" />
                    Clear done ({doneCount})
                  </button>
                )}
                <div className="my-1 h-px bg-border/60" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActionsOpen(false);
                    if (
                      window.confirm(
                        view === ALL_VIEW
                          ? "Clear all shopping lists?"
                          : `Clear the ${storeLabel(view)} list?`,
                      )
                    ) {
                      clearAll();
                    }
                  }}
                  disabled={totalCount === 0}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:pointer-events-none disabled:opacity-40"
                >
                  <Trash2 className="size-4" />
                  {view === ALL_VIEW ? "Clear all lists" : "Clear list"}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* List */}
        {totalCount === 0 ? (
          <div className="rounded-lg border border-dashed border-border/50 py-8 text-center">
            <p className="text-sm text-muted-foreground">
              {view === ALL_VIEW
                ? "No items in any store list yet"
                : "Your shopping list is empty"}
            </p>
          </div>
        ) : sections.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border/50 py-8 text-center">
            <p className="text-sm font-medium text-foreground">All done! 🎉</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Completed items are hidden
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {sections.map((section) => {
              const isCollapsed = section.collapsible && collapsed[section.key];
              const openRows = section.rows.filter((entry) => !entry.item.done);
              const doneRows = section.rows.filter((entry) => entry.item.done);
              const doneKey = `${section.key}:completed`;
              const doneCollapsed = collapsed[doneKey] ?? true;
              return (
                <div key={section.key}>
                  {section.collapsible && (
                    <button
                      type="button"
                      onClick={() => toggleCollapsed(section.key)}
                      aria-expanded={!isCollapsed}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground transition-colors hover:bg-muted/40"
                    >
                      <span className="flex items-center gap-1.5">
                        {isCollapsed ? (
                          <ChevronRight className="size-4" />
                        ) : (
                          <ChevronDown className="size-4" />
                        )}
                        {section.title}
                      </span>
                      <span className="rounded-md bg-muted/70 px-1.5 py-0.5 font-medium normal-case">
                        {section.rows.length}
                      </span>
                    </button>
                  )}
                  {!isCollapsed && (
                    <>
                      {openRows.length > 0 && (
                        <ul className="space-y-0.5">
                          {openRows.map(renderRow)}
                        </ul>
                      )}
                      {doneRows.length > 0 && (
                        <div className="mt-1">
                          <button
                            type="button"
                            onClick={() => toggleDoneGroup(doneKey)}
                            aria-expanded={!doneCollapsed}
                            className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/40"
                          >
                            {doneCollapsed ? (
                              <ChevronRight className="size-3.5" />
                            ) : (
                              <ChevronDown className="size-3.5" />
                            )}
                            Completed ({doneRows.length})
                          </button>
                          {!doneCollapsed && (
                            <ul className="space-y-0.5">
                              {doneRows.map(renderRow)}
                            </ul>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
