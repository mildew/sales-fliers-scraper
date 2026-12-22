"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import PDFViewer from "@/app/components/PDFViewer";
import { Button } from "./ui/button";
import { Check, Link2, X } from "lucide-react";
import type { ShoppingStore } from "@/lib/shopping-list";

interface FlyerCardProps {
  title: string;
  description: string;
  pdfData?: string;
  pdfBlob?: Blob;
  pdfUrl?: string;
  pdfFileName?: string;
  url?: string;
  dateRange?: string;
  storeSlug?: string;
  rememberKey?: string;
  initialPage?: number;
  openOnLoad?: boolean;
  onDocumentLoadSuccess?: (numPages: number) => void;
  onPdfError?: (error: Error) => void;
}

export default function FlyerCard({
  title,
  description,
  pdfData,
  pdfBlob,
  pdfUrl,
  pdfFileName,
  url,
  dateRange,
  storeSlug,
  rememberKey,
  initialPage,
  openOnLoad,
  onDocumentLoadSuccess,
  onPdfError,
}: FlyerCardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(!!openOnLoad);
  const pageStorageKey = rememberKey
    ? `flyers-last-page:${rememberKey}:${pdfFileName ?? ""}:${dateRange ?? ""}`
    : "";
  const [currentPage, setCurrentPage] = useState(() => {
    if (initialPage && initialPage > 0) return initialPage;
    if (!pageStorageKey || typeof window === "undefined") return 1;
    try {
      const stored = Number(window.localStorage.getItem(pageStorageKey));
      return Number.isInteger(stored) && stored > 0 ? stored : 1;
    } catch {
      return 1;
    }
  });
  const [copied, setCopied] = useState(false);
  const blobUrl = useMemo(() => {
    if (!pdfBlob || !isOpen) return null;
    if (typeof URL === "undefined" || !URL.createObjectURL) return null;
    return URL.createObjectURL(pdfBlob);
  }, [pdfBlob, isOpen]);
  useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);
  const pdfSource = pdfData ?? blobUrl ?? pdfUrl;
  const shoppingStore: ShoppingStore | undefined =
    storeSlug === "coop"
      ? "food-coop"
      : storeSlug === "shop-n-kart" ||
          storeSlug === "market-of-choice" ||
          storeSlug === "albertsons"
        ? storeSlug
        : undefined;

  useEffect(() => {
    if (!storeSlug) return;
    const params = new URLSearchParams(window.location.search);
    let changed = false;
    if (isOpen) {
      if (params.get("store") !== storeSlug) {
        params.set("store", storeSlug);
        changed = true;
      }
      if (params.get("page") !== String(currentPage)) {
        params.set("page", String(currentPage));
        changed = true;
      }
    } else if (params.has("page")) {
      params.delete("page");
      changed = true;
    }
    if (changed) {
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    }
  }, [isOpen, currentPage, storeSlug, pathname, router]);

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    if (!pageStorageKey || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(pageStorageKey, String(page));
    } catch {
      // Ignore storage failures.
    }
  };

  const handleCopyLink = async () => {
    const link = new URL("/deals", window.location.origin);
    if (storeSlug) link.searchParams.set("store", storeSlug);
    link.searchParams.set("page", String(currentPage));
    try {
      await navigator.clipboard.writeText(link.toString());
    } catch {
      // Clipboard may be unavailable; still show feedback.
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }; 

  // Extract date from URL or filename
  const extractDateFromUrl = (url?: string): string | null => {
    if (!url) return null;

    // Handle "Month X to Month Y" pattern (e.g., "December%203%20to%20December%209")
    const monthRangePattern =
      /(January|February|March|April|May|June|July|August|September|October|November|December)%20(\d{1,2})%20to%20(January|February|March|April|May|June|July|August|September|October|November|December)%20(\d{1,2})/;
    const monthRangeMatch = url.match(monthRangePattern);
    if (monthRangeMatch) {
      const [, startMonth, startDay, endMonth, endDay] = monthRangeMatch;
      const startMonthAbbr = startMonth.slice(0, 3);
      const endMonthAbbr = endMonth.slice(0, 3);
      return `${startMonthAbbr} ${startDay} – ${endMonthAbbr} ${endDay}`;
    }

    // Handle single month with range (e.g., "December%203%20to%209")
    const singleMonthRangePattern =
      /(January|February|March|April|May|June|July|August|September|October|November|December)%20(\d{1,2})%20to%20(\d{1,2})/;
    const singleMonthRangeMatch = url.match(singleMonthRangePattern);
    if (singleMonthRangeMatch) {
      const [, month, startDay, endDay] = singleMonthRangeMatch;
      const monthAbbr = month.slice(0, 3);
      return `${monthAbbr} ${startDay} – ${monthAbbr} ${endDay}`;
    }

    // Common date patterns in URLs
    const datePatterns = [
      /\d{4}-\d{2}-\d{2}/, // YYYY-MM-DD
      /\d{2}-\d{2}-\d{4}/, // MM-DD-YYYY
      /\d{2}\/\d{2}\/\d{4}/, // MM/DD/YYYY
      /\d{4}\/\d{2}\/\d{2}/, // YYYY/MM/DD
      /\d{8}/, // YYYYMMDD
    ];

    for (const pattern of datePatterns) {
      const match = url.match(pattern);
      if (match) {
        const dateStr = match[0];
        // Try to parse and format the date
        let formattedDate: string;

        if (dateStr.includes("-")) {
          formattedDate = dateStr; // Already in readable format
        } else if (dateStr.includes("/")) {
          formattedDate = dateStr; // Already in readable format
        } else if (dateStr.length === 8) {
          // YYYYMMDD format
          formattedDate = `${dateStr.slice(0, 4)}-${dateStr.slice(
            4,
            6,
          )}-${dateStr.slice(6, 8)}`;
        } else {
          formattedDate = dateStr;
        }

        return formattedDate;
      }
    }

    return null;
  };

  // Extract date from filename as fallback
  const extractDateFromFilename = (filename?: string): string | null => {
    if (!filename) return null;

    // Decode URL-encoded filename
    const decodedFilename = decodeURIComponent(filename);

    // Handle "Month X to Month Y" pattern in filename (e.g., "December 3 to December 9")
    const monthRangePattern =
      /(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}) to (January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2})/i;
    const monthRangeMatch = decodedFilename.match(monthRangePattern);
    if (monthRangeMatch) {
      const [, startMonth, startDay, endMonth, endDay] = monthRangeMatch;
      const startMonthAbbr = startMonth.slice(0, 3);
      const endMonthAbbr = endMonth.slice(0, 3);
      return `${startMonthAbbr} ${startDay} – ${endMonthAbbr} ${endDay}`;
    }

    // Handle single month with range (e.g., "December 3 to 9")
    const singleMonthRangePattern =
      /(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}) to (\d{1,2})/i;
    const singleMonthRangeMatch = decodedFilename.match(
      singleMonthRangePattern,
    );
    if (singleMonthRangeMatch) {
      const [, month, startDay, endDay] = singleMonthRangeMatch;
      const monthAbbr = month.slice(0, 3);
      return `${monthAbbr} ${startDay} – ${monthAbbr} ${endDay}`;
    }

    // Common date patterns in filenames
    const datePatterns = [
      /\d{4}-\d{2}-\d{2}/, // YYYY-MM-DD
      /\d{2}-\d{2}-\d{4}/, // MM-DD-YYYY
      /\d{2}\/\d{2}\/\d{4}/, // MM/DD/YYYY
      /\d{4}\/\d{2}\/\d{2}/, // YYYY/MM/DD
      /\d{8}/, // YYYYMMDD
    ];

    for (const pattern of datePatterns) {
      const match = decodedFilename.match(pattern);
      if (match) {
        const dateStr = match[0];
        // Try to parse and format the date
        let formattedDate: string;

        if (dateStr.includes("-")) {
          formattedDate = dateStr; // Already in readable format
        } else if (dateStr.includes("/")) {
          formattedDate = dateStr; // Already in readable format
        } else if (dateStr.length === 8) {
          // YYYYMMDD format
          formattedDate = `${dateStr.slice(0, 4)}-${dateStr.slice(
            4,
            6,
          )}-${dateStr.slice(6, 8)}`;
        } else {
          formattedDate = dateStr;
        }

        return formattedDate;
      }
    }

    return null;
  };

  const rawDate =
    dateRange ||
    extractDateFromUrl(url) ||
    extractDateFromFilename(pdfFileName);
  const extractedDate = rawDate
    ? rawDate.replace(/(?:,\s*|\s+)\d{4}$/, "")
    : null;

  return (
    <>
      <div
        className="group relative bg-card hover:shadow-xl hover:shadow-black/3 dark:hover:shadow-black/15 transition-all duration-300 ease-out hover:-translate-y-1 rounded-xl border border-border/50 overflow-hidden cursor-pointer"
        onClick={() => setIsOpen(true)}
      >
        <div className="p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-semibold text-base text-card-foreground leading-snug group-hover:text-primary transition-colors">
              {title}
            </h3>
            {extractedDate && (
              <span className="inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors border-transparent bg-secondary text-secondary-foreground whitespace-nowrap shrink-0">
                {extractedDate}
              </span>
            )}
          </div>

          <p className="text-sm text-muted-foreground line-clamp-2 leading-relaxed">
            {description}
          </p>

          <div className="pt-1 flex items-center gap-1.5 text-xs font-medium text-primary/70 group-hover:text-primary opacity-0 group-hover:opacity-100 transition-all -translate-x-2 group-hover:translate-x-0 duration-300">
            <span>Click to view</span>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 12h14" />
              <path d="m12 5 7 7-7 7" />
            </svg>
          </div>
        </div>
      </div>

      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent
          showCloseButton={false}
          className="inset-0 top-0 left-0 translate-x-0 translate-y-0 w-screen h-[100dvh] max-w-none sm:max-w-none gap-0! m-0 overflow-hidden p-0! flex flex-col bg-background/95 backdrop-blur-sm border-none shadow-none rounded-none"
        >
          <div className="px-4 py-2 border-b border-border/60 flex items-center gap-4 bg-background/70 backdrop-blur-md z-10">
            <DialogTitle className="text-base font-semibold tracking-tight text-foreground/90 truncate flex-1">
              {title}
            </DialogTitle>
            {extractedDate && (
              <span className="text-[11px] font-medium text-muted-foreground bg-secondary px-2 py-0.5 rounded-md shrink-0">
                {extractedDate}
              </span>
            )}
            <Button
              variant="secondary"
              size="icon"
              onClick={handleCopyLink}
              className="h-11 w-11 shrink-0 gap-1.5 rounded-full p-0 shadow-sm hover:bg-accent sm:w-auto sm:px-4"
              aria-label="Copy link to this flyer page"
              title="Copy link to this flyer page"
            >
              {copied ? (
                <Check className="size-5" />
              ) : (
                <Link2 className="size-5" />
              )}
              <span className="hidden text-sm sm:inline">
                {copied ? "Copied" : "Copy link"}
              </span>
            </Button>
            <DialogClose asChild>
              <Button
                variant="secondary"
                size="icon"
                className="hidden h-11 w-11 shrink-0 rounded-full shadow-sm hover:bg-accent sm:inline-flex"
                aria-label="Close flyer"
                title="Close (Esc)"
              >
                <X className="h-6 w-6" />
              </Button>
            </DialogClose>
          </div>
          <div className="flex-1 min-h-0">
            {pdfSource ? (
              <PDFViewer
                file={pdfSource}
                initialPage={currentPage}
                shoppingStore={shoppingStore}
                onPageChange={handlePageChange}
                onDocumentLoadSuccess={onDocumentLoadSuccess}
                onError={onPdfError}
                onClose={() => setIsOpen(false)}
              />
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                PDF not available
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
