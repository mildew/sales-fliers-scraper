"use client";

import { useState, useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import FlyerCard from "@/components/FlyerCard";
import ImageFlyerCard from "@/components/ImageFlyerCard";
import { ThemeToggle } from "@/components/theme-toggle";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2 } from "lucide-react";
import ShoppingList from "@/app/components/ShoppingList";
import DealSearch from "@/app/components/DealSearch";
import RecipeFren from "@/recipe/RecipeFren";
import { idbGet, idbSet } from "@/lib/idb";
import { CHECK_INTERVAL_MS, needsUpdateCheck } from "@/lib/flyer-schedule";
import { hasLegacyMediaUris, materializeFlyerMedia } from "@/lib/flyer-media";

interface ScrapeResult {
  success: boolean;
  message: string;
  timestamp: string;
  screenshot?: string;
  screenshotBlob?: Blob;
  error?: string;
  pdfData?: string;
  pdfBlob?: Blob;
  pdfUrl?: string;
  pdfFileName?: string;
  pdfDate?: string;
  mainFlyerLink?: string;
  // Shop N Kart specific fields
  flyerData?: string;
  flyerBlob?: Blob;
  flyerFileName?: string;
  flyerUrl?: string;
  dateRange?: string;
  // Ion flyer fields (from consolidated API)
  ionFlyerData?: string;
  ionFlyerBlob?: Blob;
  ionFileName?: string;
  ionUrl?: string;
  ionDateRange?: string;
  // Albertsons specific fields
  albertsonsPublicationId?: number;
}

type StoreKey =
  | "food-coop"
  | "shop-n-kart"
  | "market-of-choice"
  | "albertsons";

const STORES: StoreKey[] = [
  "food-coop",
  "shop-n-kart",
  "market-of-choice",
  "albertsons",
];

const STORE_TAB_VALUES = [
  "ashland-food-coop",
  "shop-n-kart",
  "market-of-choice",
  "albertsons",
];
const STORE_SLUG_BY_TAB: Record<string, string> = {
  "ashland-food-coop": "coop",
  "shop-n-kart": "shop-n-kart",
  "market-of-choice": "market-of-choice",
  albertsons: "albertsons",
};
const TAB_BY_STORE_SLUG: Record<string, string> = {
  coop: "ashland-food-coop",
  "ashland-food-coop": "ashland-food-coop",
  "food-coop": "ashland-food-coop",
  "shop-n-kart": "shop-n-kart",
  "market-of-choice": "market-of-choice",
  market: "market-of-choice",
  moc: "market-of-choice",
  albertsons: "albertsons",
};
const LAST_STORE_KEY = "flyers-last-store";

function readLastStoreTab(): string | null {
  try {
    const value = window.localStorage.getItem(LAST_STORE_KEY);
    return value && STORE_TAB_VALUES.includes(value) ? value : null;
  } catch {
    return null;
  }
}

function writeLastStoreTab(tab: string): void {
  try {
    window.localStorage.setItem(LAST_STORE_KEY, tab);
  } catch {
    // Storage disabled: the URL parameter still carries the store.
  }
}

const LAST_CHECK_KEY = "flyers-last-check-at";
const flyerCache = new Map<StoreKey, { savedAt: number; data: ScrapeResult }>();

function readLastCheck(): number {
  try {
    return Number(window.localStorage.getItem(LAST_CHECK_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeLastCheck(timestamp: number): void {
  try {
    window.localStorage.setItem(LAST_CHECK_KEY, String(timestamp));
  } catch {
    // Storage disabled: in-memory scheduling still throttles this tab.
  }
}

// Shape returned by /api/scrape/check - just the current version markers
// (date strings / PDF filenames), no flyer data.
interface FlyerCheck {
  shopNKart: { dateRange: string | null; ionDateRange: string | null };
  marketOfChoice: { pdfDate: string | null };
  ashlandCoop: {
    mainFlyerFileName: string | null;
    dateRange: string | null;
  };
  albertsons?: { publicationId: number | null };
}

export default function HomeContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const pageTab = pathname.startsWith("/recipes")
    ? "recipes"
    : searchParams.get("tab") === "list"
      ? "list"
      : "deals";
  const handlePageTabChange = (value: string) => {
    if (value === "recipes") {
      router.push("/recipes");
    } else if (value === "list") {
      router.push("/?tab=list");
    } else {
      router.push("/deals");
    }
  };
  const storeFromUrl = (() => {
    const slug = searchParams.get("store")?.trim().toLowerCase();
    return slug ? (TAB_BY_STORE_SLUG[slug] ?? null) : null;
  })();
  const pageFromUrl = searchParams.get("page");
  const deepLinkPage =
    pageFromUrl && /^\d+$/.test(pageFromUrl) ? Math.max(1, Number(pageFromUrl)) : null;
  const flyerFromUrl = searchParams.get("flyer")?.trim().toLowerCase() ?? null;
  const [activeStoreTab, setActiveStoreTab] = useState(
    () => storeFromUrl ?? readLastStoreTab() ?? "ashland-food-coop",
  );
  const [isLoadingFlyers, setIsLoadingFlyers] = useState(false);
  const [foodCoopResult, setFoodCoopResult] = useState<ScrapeResult | null>(
    null,
  );
  const [shopNKartResult, setShopNKartResult] = useState<ScrapeResult | null>(
    null,
  );
  const [marketOfChoiceResult, setMarketOfChoiceResult] =
    useState<ScrapeResult | null>(null);
  const [albertsonsResult, setAlbertsonsResult] =
    useState<ScrapeResult | null>(null);
  const getCacheKey = (store: StoreKey) => `flyers-cache:${store}`;

  const handleStoreTabChange = (value: string) => {
    setActiveStoreTab(value);
    writeLastStoreTab(value);
    const params = new URLSearchParams(window.location.search);
    params.set("store", STORE_SLUG_BY_TAB[value]);
    params.delete("page");
    params.delete("flyer");
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  useEffect(() => {
    writeLastStoreTab(activeStoreTab);
  }, [activeStoreTab]);

  // Make sure the address bar carries the selected store on first load too, so
  // copying it (or the Copy link button) is shareable.
  useEffect(() => {
    if (pageTab !== "deals") return;
    const params = new URLSearchParams(window.location.search);
    const slug = params.get("store")?.trim().toLowerCase();
    if (slug && TAB_BY_STORE_SLUG[slug] === activeStoreTab) return;
    params.set("store", STORE_SLUG_BY_TAB[activeStoreTab]);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Remember the list scroll position per page tab.
  useEffect(() => {
    const key = `flyers-scroll:${pageTab}`;
    let saveTimer: number | null = null;
    const save = () => {
      try {
        window.localStorage.setItem(key, String(Math.round(window.scrollY)));
      } catch {
        // Ignore storage failures.
      }
    };
    const onScroll = () => {
      if (saveTimer !== null) return;
      saveTimer = window.setTimeout(() => {
        saveTimer = null;
        save();
      }, 120);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", save);

    let cancelled = false;
    let attempts = 0;
    let restoreTimer: number | null = null;
    const restore = () => {
      if (cancelled) return;
      let saved = 0;
      try {
        saved = Number(window.localStorage.getItem(key)) || 0;
      } catch {
        saved = 0;
      }
      if (saved <= 0) return;
      if (document.documentElement.scrollHeight >= saved + window.innerHeight) {
        window.scrollTo({ top: saved, behavior: "auto" });
        return;
      }
      if (attempts < 10) {
        attempts += 1;
        restoreTimer = window.setTimeout(restore, 200);
      }
    };
    restoreTimer = window.setTimeout(restore, 50);

    return () => {
      cancelled = true;
      if (restoreTimer !== null) window.clearTimeout(restoreTimer);
      if (saveTimer !== null) {
        window.clearTimeout(saveTimer);
        save();
      }
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", save);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageTab]);

  // Read the persisted cache: in-memory Map first, then IndexedDB (which can
  // hold the large flyer payloads that overflow localStorage).
  const getCachedResult = async (store: StoreKey) => {
    const memoryCached = flyerCache.get(store);
    if (memoryCached) {
      return memoryCached.data;
    }

    try {
      const cachedItem = await idbGet<{
        savedAt: number;
        data: ScrapeResult;
      }>(getCacheKey(store));
      if (!cachedItem) {
        return null;
      }

      let cachedData = cachedItem.data;
      if (hasLegacyMediaUris(cachedData)) {
        // Migrate base64 caches to compact binary Blobs once.
        cachedData = await materializeFlyerMedia(cachedData);
        void idbSet(getCacheKey(store), {
          savedAt: cachedItem.savedAt,
          data: cachedData,
        });
      }
      flyerCache.set(store, {
        savedAt: cachedItem.savedAt,
        data: cachedData,
      });
      return cachedData;
    } catch {
      return null;
    }
  };

  const setCachedResult = async (store: StoreKey, result: ScrapeResult) => {
    const cacheEntry = { savedAt: Date.now(), data: result };
    flyerCache.set(store, cacheEntry);
    await idbSet(getCacheKey(store), cacheEntry);
  };

  const applyStoreResult = (store: StoreKey, result: ScrapeResult | null) => {
    switch (store) {
      case "food-coop":
        setFoodCoopResult(result);
        return;
      case "shop-n-kart":
        setShopNKartResult(result);
        return;
      case "market-of-choice":
        setMarketOfChoiceResult(result);
        return;
      case "albertsons":
        setAlbertsonsResult(result);
        return;
    }
  };

  const paintResult = (store: StoreKey, result: ScrapeResult) => {
    applyStoreResult(store, result);
  };

  // One version marker: null means the probe couldn't find it on the store's
  // page (removed, markup changed, or a transient fetch failure) - unknown.
  const markerMatches = (
    live: string | number | null,
    cached: string | number | null | undefined,
  ): boolean | null => (live === null ? null : (cached ?? null) === live);

  // Any known mismatch means "changed"; all-unknown means "we can't tell".
  const anyMismatch = (...parts: (boolean | null)[]): boolean | null =>
    parts.includes(false) ? false : parts.includes(true) ? true : null;

  // Do the cached flyer's markers still match what's live right now? Returns
  // null when the probe gave us nothing to compare (see isCacheTrusted).
  const flyerMarkersMatch = (
    store: StoreKey,
    check: FlyerCheck,
    result: ScrapeResult,
  ): boolean | null => {
    if (store === "food-coop") {
      // Compare the date marker too: an older cached copy (predating the
      // dateRange field) must refresh instead of looking current just because
      // the PDF filename is unchanged.
      return anyMismatch(
        markerMatches(
          check.ashlandCoop.mainFlyerFileName,
          result.pdfFileName,
        ),
        markerMatches(check.ashlandCoop.dateRange ?? null, result.dateRange),
      );
    }
    if (store === "shop-n-kart") {
      return anyMismatch(
        markerMatches(check.shopNKart.dateRange, result.dateRange),
        markerMatches(check.shopNKart.ionDateRange, result.ionDateRange),
      );
    }
    if (store === "market-of-choice") {
      return markerMatches(check.marketOfChoice.pdfDate, result.pdfDate);
    }
    return markerMatches(
      check.albertsons?.publicationId ?? null,
      result.albertsonsPublicationId,
    );
  };

  // Cheap "is there a new flyer?" probe - returns current markers only.
  const fetchFlyerCheck = async (): Promise<FlyerCheck | null> => {
    try {
      const response = await fetch("/api/scrape/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      });
      if (!response.ok) {
        return null;
      }
      const data = await response.json();
      return data.success ? (data as FlyerCheck) : null;
    } catch {
      return null;
    }
  };

  const fetchStoreData = async (store: StoreKey): Promise<ScrapeResult> => {
    if (store === "food-coop") {
      const response = await fetch(
        `/api/scrape/ashland-coop?t=${Date.now()}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
        },
      );
      return await response.json();
    }
    if (store === "shop-n-kart") {
      const response = await fetch(
        `/api/scrape/shop-n-kart?t=${Date.now()}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
        },
      );
      return await response.json();
    }
    if (store === "albertsons") {
      const response = await fetch(
        `/api/scrape/albertsons?t=${Date.now()}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
        },
      );
      return await response.json();
    }
    const response = await fetch(
      `/api/scrape/market-of-choice?t=${Date.now()}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      },
    );
    return await response.json();
  };

  const fetchAndPaint = async (
    store: StoreKey,
    base: ScrapeResult | null,
  ) => {
    try {
      const raw = await fetchStoreData(store);
      const fresh = raw.success ? await materializeFlyerMedia(raw) : raw;
      if (fresh.success) {
        paintResult(store, fresh);
        await setCachedResult(store, fresh);
      } else if (base) {
        paintResult(store, base);
      } else {
        paintResult(store, fresh);
      }
    } catch (error) {
      if (base) {
        paintResult(store, base);
      } else {
        paintResult(store, {
          success: false,
          message: "Failed to connect",
          timestamp: new Date().toISOString(),
          error: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }
  };

  // Only flyers past their final day need checking (first check 01:00 the
  // next day); throttle those checks to once per hour (persisted across
  // reloads) and keep checking until a new date range appears.
  const runScheduledCheck = async () => {
    const now = Date.now();
    const cached = await Promise.all(STORES.map(getCachedResult));
    const due = STORES.map((store, index) => ({
      store,
      base: cached[index],
    })).filter(
      (entry): entry is { store: StoreKey; base: ScrapeResult } =>
        !!entry.base && needsUpdateCheck(entry.base, now),
    );
    if (due.length === 0) return;
    if (now - readLastCheck() < CHECK_INTERVAL_MS) return;
    writeLastCheck(now);
    const check = await fetchFlyerCheck();
    if (!check) return;
    await Promise.all(
      due.map(async ({ store, base }) => {
        if (!base.dateRange || flyerMarkersMatch(store, check, base) === false) {
          await fetchAndPaint(store, base);
        }
      }),
    );
  };

  // Paint cached flyers instantly, fetch only stores with no cache, and check
  // again every hour once a flyer is past its final day.
  useEffect(() => {
    const loadAll = async () => {
      setIsLoadingFlyers(true);
      try {
        const cached = await Promise.all(STORES.map(getCachedResult));
        cached.forEach((result, index) => {
          if (result?.success) {
            paintResult(STORES[index], result);
          }
        });

        await runScheduledCheck();
        await Promise.all(
          STORES.map(async (store, index) => {
            const base = cached[index];
            if (!base?.success) {
              await fetchAndPaint(store, null);
            }
          }),
        );
      } finally {
        setIsLoadingFlyers(false);
      }
    };

    void loadAll();
    const timer = setInterval(() => {
      void runScheduledCheck();
    }, CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onPdfError(error: Error): void {
    console.error("PDF rendering error:", error);
  }

  const storeTabClass =
    "flex h-full min-h-14 w-full flex-col items-center justify-center gap-1 whitespace-normal rounded-xl border border-border/40 bg-background/40 px-3 py-3 text-center text-[13px] font-semibold leading-tight text-foreground/70 shadow-none transition-all hover:border-border hover:bg-background hover:text-foreground data-[state=active]:border-primary data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-none sm:px-4 sm:text-base";

  return (
    <div className="min-h-screen py-8 px-3 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <header className="flex justify-between items-center mb-8">
          <div className="flex-1">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
              Grocery Deals/List
            </h1>
            <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed max-w-lg">
              Deals, shopping list &amp; recipes, together.
            </p>
          </div>
          <div className="ml-4 shrink-0">
            <ThemeToggle />
          </div>
        </header>

        {/* Page Tabs: Deals / Shopping List / Recipes */}
        <Tabs
          value={pageTab}
          onValueChange={handlePageTabChange}
          className="flex flex-col"
        >
          <TabsList className="mb-6 grid w-full grid-cols-3 gap-1 sm:inline-flex sm:w-fit">
            <TabsTrigger
              value="deals"
              className="flex items-center gap-1.5 px-2 text-[13px] sm:px-4 sm:text-sm"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
                <polyline points="10 9 9 9 8 9" />
              </svg>
              Find Deals
            </TabsTrigger>
            <TabsTrigger
              value="list"
              className="flex items-center gap-1.5 px-2 text-[13px] sm:px-4 sm:text-sm"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <path d="M16 10a4 4 0 0 1-8 0" />
              </svg>
              Shopping List
            </TabsTrigger>
            <TabsTrigger
              value="recipes"
              className="flex items-center gap-1.5 px-2 text-[13px] sm:px-4 sm:text-sm"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
                <path d="M7 2v20" />
                <path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
              </svg>
              Recipes
            </TabsTrigger>
          </TabsList>

          <TabsContent value="deals" className="mt-0">
            <DealSearch />
            <section>
              <div className="rounded-2xl border border-border/60 bg-card overflow-hidden">
                <Tabs
                  value={activeStoreTab}
                  onValueChange={handleStoreTabChange}
                  className="flex flex-col"
                >
                  <div className="px-4 pt-4 sm:px-5 sm:pt-5">
                    <TabsList className="grid h-auto w-full auto-rows-fr grid-cols-2 gap-2 rounded-2xl border border-border/60 bg-muted/40 p-2 sm:grid-cols-4">
                      <TabsTrigger
                        value="ashland-food-coop"
                        className={storeTabClass}
                      >
                        Ashland Food Coop
                      </TabsTrigger>
                      <TabsTrigger value="shop-n-kart" className={storeTabClass}>
                        Shop N Kart
                      </TabsTrigger>
                      <TabsTrigger
                        value="market-of-choice"
                        className={storeTabClass}
                      >
                        Market of Choice
                      </TabsTrigger>
                      <TabsTrigger value="albertsons" className={storeTabClass}>
                        Albertsons
                      </TabsTrigger>
                    </TabsList>
                  </div>

                  <div className="p-5">
                    <TabsContent
                      value="ashland-food-coop"
                      className="mt-0 space-y-4"
                    >
                      {isLoadingFlyers && !foodCoopResult ? (
                        <div className="flex items-center justify-center rounded-lg border border-dashed border-border p-8 text-sm text-muted-foreground">
                          <div className="flex items-center gap-2">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Loading Ashland Food Coop flyers...
                          </div>
                        </div>
                      ) : foodCoopResult?.error ? (
                        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
                          {foodCoopResult.error}
                        </div>
                      ) : foodCoopResult?.pdfData || foodCoopResult?.pdfBlob ? (
                        <div className="grid grid-cols-1 gap-4">
                          <FlyerCard
                            title="Ashland Food Coop Flyer"
                            description="Main weekly sales flyer from Ashland Food Coop"
                            pdfData={foodCoopResult.pdfData}
                            pdfBlob={foodCoopResult.pdfBlob}
                            pdfFileName={foodCoopResult.pdfFileName}
                            dateRange={foodCoopResult.dateRange}
                            url={foodCoopResult.mainFlyerLink}
                            storeSlug="coop"
                            rememberKey="coop"
                            initialPage={
                              activeStoreTab === "ashland-food-coop"
                                ? (deepLinkPage ?? undefined)
                                : undefined
                            }
                            openOnLoad={
                              activeStoreTab === "ashland-food-coop" &&
                              deepLinkPage !== null
                            }
                            onPdfError={onPdfError}
                          />
                        </div>
                      ) : (
                        <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                          No flyers are available yet for this store.
                        </div>
                      )}
                    </TabsContent>

                    <TabsContent value="shop-n-kart" className="mt-0 space-y-4">
                      {isLoadingFlyers && !shopNKartResult ? (
                        <div className="flex items-center justify-center rounded-lg border border-dashed border-border p-8 text-sm text-muted-foreground">
                          <div className="flex items-center gap-2">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Loading Shop N Kart flyers...
                          </div>
                        </div>
                      ) : shopNKartResult?.error ? (
                        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
                          {shopNKartResult.error}
                        </div>
                      ) : shopNKartResult?.flyerData ||
                        shopNKartResult?.flyerBlob ||
                        shopNKartResult?.ionFlyerData ||
                        shopNKartResult?.ionFlyerBlob ? (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          {(shopNKartResult.flyerData || shopNKartResult.flyerBlob) && (
                            <ImageFlyerCard
                              title="Shop N Kart Flyer"
                              description="Shop N Kart weekly deals and special offers"
                              imageData={shopNKartResult.flyerData}
                              imageBlob={shopNKartResult.flyerBlob}
                              imageFileName={shopNKartResult.flyerFileName}
                              url={shopNKartResult.flyerUrl}
                              dateRange={shopNKartResult.dateRange}
                              storeSlug="shop-n-kart"
                              flyerSlug="shop-n-kart"
                              openOnLoad={
                                activeStoreTab === "shop-n-kart" &&
                                flyerFromUrl === "shop-n-kart"
                              }
                            />
                          )}
                          {(shopNKartResult.ionFlyerData || shopNKartResult.ionFlyerBlob) && (
                            <ImageFlyerCard
                              title="Ion Flyer"
                              description="Ion deals and special offers"
                              imageData={shopNKartResult.ionFlyerData}
                              imageBlob={shopNKartResult.ionFlyerBlob}
                              imageFileName={shopNKartResult.ionFileName}
                              url={shopNKartResult.ionUrl}
                              dateRange={shopNKartResult.ionDateRange}
                              storeSlug="shop-n-kart"
                              flyerSlug="ion"
                              openOnLoad={
                                activeStoreTab === "shop-n-kart" &&
                                flyerFromUrl === "ion"
                              }
                            />
                          )}
                        </div>
                      ) : (
                        <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                          No flyers are available yet for this store.
                        </div>
                      )}
                    </TabsContent>

                    <TabsContent
                      value="market-of-choice"
                      className="mt-0 space-y-4"
                    >
                      {isLoadingFlyers && !marketOfChoiceResult ? (
                        <div className="flex items-center justify-center rounded-lg border border-dashed border-border p-8 text-sm text-muted-foreground">
                          <div className="flex items-center gap-2">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Loading Market of Choice flyers...
                          </div>
                        </div>
                      ) : marketOfChoiceResult?.error ? (
                        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
                          {marketOfChoiceResult.error}
                        </div>
                      ) : marketOfChoiceResult?.pdfData ||
                        marketOfChoiceResult?.pdfBlob ? (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          <FlyerCard
                            title="Market of Choice"
                            description="Weekly deals and specials"
                            pdfData={marketOfChoiceResult.pdfData}
                            pdfBlob={marketOfChoiceResult.pdfBlob}
                            pdfFileName={marketOfChoiceResult.pdfFileName}
                            dateRange={
                              marketOfChoiceResult.dateRange || "Current Week"
                            }
                            url="https://marketofchoice.com/specials/weekly/"
                            storeSlug="market-of-choice"
                            rememberKey="market-of-choice"
                            initialPage={
                              activeStoreTab === "market-of-choice"
                                ? (deepLinkPage ?? undefined)
                                : undefined
                            }
                            openOnLoad={
                              activeStoreTab === "market-of-choice" &&
                              deepLinkPage !== null
                            }
                            onPdfError={onPdfError}
                          />
                        </div>
                      ) : (
                        <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                          No flyers are available yet for this store.
                        </div>
                      )}
                    </TabsContent>

                    <TabsContent value="albertsons" className="mt-0 space-y-4">
                      {isLoadingFlyers && !albertsonsResult ? (
                        <div className="flex items-center justify-center rounded-lg border border-dashed border-border p-8 text-sm text-muted-foreground">
                          <div className="flex items-center gap-2">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Loading Albertsons flyers...
                          </div>
                        </div>
                      ) : albertsonsResult?.error ? (
                        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
                          {albertsonsResult.error}
                        </div>
                      ) : albertsonsResult?.pdfUrl ? (
                        <div className="grid grid-cols-1 gap-4">
                          <FlyerCard
                            title="Albertsons Weekly Ad"
                            description="Weekly deals and specials from Albertsons"
                            pdfUrl={albertsonsResult.pdfUrl}
                            pdfFileName={albertsonsResult.pdfFileName}
                            dateRange={albertsonsResult.dateRange}
                            url="https://www.albertsons.com/weeklyad"
                            storeSlug="albertsons"
                            rememberKey="albertsons"
                            initialPage={
                              activeStoreTab === "albertsons"
                                ? (deepLinkPage ?? undefined)
                                : undefined
                            }
                            openOnLoad={
                              activeStoreTab === "albertsons" &&
                              deepLinkPage !== null
                            }
                            onPdfError={onPdfError}
                          />
                        </div>
                      ) : (
                        <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                          No flyers are available yet for this store.
                        </div>
                      )}
                    </TabsContent>
                  </div>
                </Tabs>
              </div>
            </section>
          </TabsContent>

          <TabsContent value="list" className="mt-0">
            <ShoppingList />
          </TabsContent>

          <TabsContent value="recipes" className="mt-0">
            <RecipeFren />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}