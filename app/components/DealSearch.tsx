"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Search, Tag } from "lucide-react";
import type { Deal } from "@/lib/deal-search";

interface StoreStatus {
  store: string;
  storeName: string;
  ok: boolean;
  matched: number;
  error?: string;
}

interface SearchResponse {
  success: boolean;
  query: string;
  results: Deal[];
  stores: StoreStatus[];
  message?: string;
}

function flyerHref(deal: Deal): string {
  const params = new URLSearchParams();
  params.set("store", deal.store);
  if (deal.store === "shop-n-kart" && deal.flyerSlug) {
    params.set("flyer", deal.flyerSlug);
  }
  if (deal.page) params.set("page", String(deal.page));
  return `/deals?${params.toString()}`;
}

function flyerLabel(deal: Deal): string {
  if (deal.store === "shop-n-kart" && deal.flyerSlug === "ion") {
    return "Open Ion flyer";
  }
  if (deal.page) return `Open flyer p. ${deal.page}`;
  return "Open flyer";
}

export default function DealSearch() {
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<SearchResponse | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const q = query.trim();
    if (!q) return;
    setLoading(true);
    setError(null);
    setSubmitted(q);
    try {
      const response = await fetch(
        `/api/deals/search?q=${encodeURIComponent(q)}`,
        { cache: "no-store" },
      );
      const body = (await response.json()) as SearchResponse;
      if (!response.ok || !body.success) {
        setData(null);
        setError(body.message || "Could not search the flyers right now.");
      } else {
        setData(body);
      }
    } catch {
      setData(null);
      setError("Could not search the flyers right now. Check your connection.");
    } finally {
      setLoading(false);
    }
  };

  const results = data?.results ?? [];
  const best = results[0] ?? null;
  const rest = results.slice(1);

  return (
    <section className="mb-6 rounded-2xl border border-border/60 bg-card p-4 sm:p-5">
      <div className="flex items-center gap-2 mb-3">
        <Tag className="h-4 w-4 text-primary" />
        <h2 className="text-sm font-semibold text-foreground">
          Find the best deal across all four flyers
        </h2>
      </div>
      <form onSubmit={handleSubmit} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a product — e.g. butter, eggs, milk"
            aria-label="Search all flyers for a product"
            className="h-10 w-full rounded-xl border border-border/60 bg-background pl-9 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary"
          />
        </div>
        <button
          type="submit"
          disabled={loading || query.trim().length === 0}
          className="inline-flex h-10 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Search"}
        </button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">
        Checks Ashland Food Coop, Shop N Kart, Market of Choice and Albertsons
        current flyers and ranks the cheapest match.
      </p>

      {loading && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-dashed border-border p-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Searching all four flyers — the first search can take up to ~30s
          while the image flyers are read.
        </div>
      )}

      {error && !loading && (
        <div className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {data && !loading && (
        <div className="mt-4 space-y-3">
          {results.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              No matches for “{submitted}” in this week’s flyers.
            </div>
          ) : (
            <>
              {best && (
                <div className="rounded-xl border border-primary/50 bg-primary/5 p-3">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary">
                    <Tag className="h-3.5 w-3.5" />
                    Best deal
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">
                        {best.product}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {best.storeName}
                        {best.size ? ` · ${best.size}` : ""}
                        {best.saleStory ? ` · ${best.saleStory}` : ""}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-bold leading-tight text-foreground">
                        {best.priceText}
                      </p>
                      {best.unitPriceText && (
                        <p className="text-xs text-muted-foreground">
                          {best.unitPriceText}
                        </p>
                      )}
                    </div>
                  </div>
                  <a
                    href={flyerHref(best)}
                    className="mt-2 inline-block text-xs font-medium text-primary underline underline-offset-2"
                  >
                    {flyerLabel(best)}
                  </a>
                </div>
              )}

              {rest.length > 0 && (
                <ul className="divide-y divide-border/60 rounded-xl border border-border/60">
                  {rest.map((deal, index) => (
                    <li
                      key={`${deal.store}-${deal.product}-${deal.priceText}-${index}`}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">
                          {deal.product}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {deal.storeName}
                          {deal.size ? ` · ${deal.size}` : ""}
                          {deal.saleStory ? ` · ${deal.saleStory}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 text-right">
                        <div>
                          <p className="text-sm font-semibold text-foreground">
                            {deal.priceText}
                          </p>
                          {deal.unitPriceText && (
                            <p className="text-xs text-muted-foreground">
                              {deal.unitPriceText}
                            </p>
                          )}
                        </div>
                        <a
                          href={flyerHref(deal)}
                          className="whitespace-nowrap text-xs font-medium text-primary underline underline-offset-2"
                        >
                          {flyerLabel(deal)}
                        </a>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {data.stores.map((store, index) => (
              <span key={store.store}>
                {index > 0 ? " · " : ""}
                {store.storeName}:{" "}
                {store.ok
                  ? store.matched > 0
                    ? `${store.matched} match${store.matched === 1 ? "" : "es"}`
                    : "no match"
                  : `couldn’t check (${store.error ?? "error"})`}
              </span>
            ))}
          </p>
        </div>
      )}
    </section>
  );
}
