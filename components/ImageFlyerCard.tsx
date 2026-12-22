"use client";

import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "./ui/button";
import { Check, Link2, Plus, RotateCcw, X } from "lucide-react";
import { addShoppingItem, type ShoppingStore } from "@/lib/shopping-list";

interface ImageFlyerCardProps {
  title: string;
  description: string;
  imageData?: string;
  imageBlob?: Blob;
  imageFileName?: string;
  url?: string;
  dateRange?: string;
  storeSlug?: string;
  flyerSlug?: string;
  openOnLoad?: boolean;
}

export default function ImageFlyerCard({
  title,
  description,
  imageData,
  imageBlob,
  imageFileName,
  url,
  dateRange,
  storeSlug,
  flyerSlug,
  openOnLoad,
}: ImageFlyerCardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(!!openOnLoad);
  const [copied, setCopied] = useState(false);
  const [quickAddText, setQuickAddText] = useState("");
  const [quickAdded, setQuickAdded] = useState(false);
  const blobUrl = useMemo(() => {
    if (!imageBlob || !isOpen) return null;
    if (typeof URL === "undefined" || !URL.createObjectURL) return null;
    return URL.createObjectURL(imageBlob);
  }, [imageBlob, isOpen]);
  useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);
  const imageSrc = imageData ?? blobUrl;
  const quickAddInputRef = useRef<HTMLInputElement>(null);
  const shoppingStore: ShoppingStore | undefined =
    storeSlug === "coop"
      ? "food-coop"
      : storeSlug === "shop-n-kart" ||
          storeSlug === "market-of-choice" ||
          storeSlug === "albertsons"
        ? storeSlug
        : undefined;
  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shoppingStore) return;
    const item = addShoppingItem(shoppingStore, quickAddText);
    if (!item) return;
    setQuickAddText("");
    setQuickAdded(true);
    window.setTimeout(() => setQuickAdded(false), 1500);
    quickAddInputRef.current?.focus();
  };
  const handleCopyLink = async () => {
    const link = new URL("/deals", window.location.origin);
    if (storeSlug) link.searchParams.set("store", storeSlug);
    if (flyerSlug) link.searchParams.set("flyer", flyerSlug);
    try {
      await navigator.clipboard.writeText(link.toString());
    } catch {
      // Clipboard may be unavailable; still show feedback.
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  useEffect(() => {
    if (!storeSlug && !flyerSlug) return;
    const params = new URLSearchParams(window.location.search);
    let changed = false;
    if (isOpen) {
      if (storeSlug && params.get("store") !== storeSlug) {
        params.set("store", storeSlug);
        changed = true;
      }
      if (flyerSlug && params.get("flyer") !== flyerSlug) {
        params.set("flyer", flyerSlug);
        changed = true;
      }
      if (params.has("page")) {
        params.delete("page");
        changed = true;
      }
    } else if (flyerSlug && params.get("flyer") === flyerSlug) {
      params.delete("flyer");
      changed = true;
    }
    if (changed) {
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    }
  }, [isOpen, storeSlug, flyerSlug, pathname, router]);
  const displayDateRange = dateRange
    ? dateRange.replace(/(?:,\s*|\s+)\d{4}$/, "")
    : null;
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [containerNode, setContainerNode] = useState<HTMLDivElement | null>(
    null,
  );
  const positionRef = useRef(position);
  const scaleRef = useRef(scale);
  const pointerDownRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
  } | null>(null);
  const panRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const pinchRef = useRef<{
    pointerIds: [number, number];
    startDistance: number;
    startScale: number;
    startMidX: number;
    startMidY: number;
    startPosX: number;
    startPosY: number;
  } | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());

  useEffect(() => {
    scaleRef.current = scale;
    positionRef.current = position;
  }, [scale, position]);

  // Reset zoom and position when dialog closes
  const handleOpenChange = (open: boolean) => {
    if (!open) {
      scaleRef.current = 1;
      positionRef.current = { x: 0, y: 0 };
      pointersRef.current.clear();
      panRef.current = null;
      pinchRef.current = null;
      setScale(1);
      setPosition({ x: 0, y: 0 });
    }
    setIsOpen(open);
  };

  const handleReset = useCallback(() => {
    scaleRef.current = 1;
    positionRef.current = { x: 0, y: 0 };
    setScale(1);
    setPosition({ x: 0, y: 0 });
  }, []);

  // Use native non-passive listener to properly preventDefault (fixes "zoom too much" browser interference)
  useEffect(() => {
    const container = containerNode;
    if (!container) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();

      const normalizedDelta = e.deltaY / (e.deltaMode === 0 ? 100 : 3);
      // Tuned clamp: max 4% change per event (doubled from ultra-conservative 2%)
      const zoomStep =
        Math.sign(normalizedDelta) *
        Math.min(Math.abs(normalizedDelta) * 0.4, 0.5);

      const prev = scaleRef.current;
      const newScale = Math.max(0.5, Math.min(prev - zoomStep, 5));
      scaleRef.current = newScale;
      setScale(newScale);
      if (
        newScale <= 1 &&
        (positionRef.current.x !== 0 || positionRef.current.y !== 0)
      ) {
        positionRef.current = { x: 0, y: 0 };
        setPosition({ x: 0, y: 0 });
      }
    };

    container.addEventListener("wheel", onWheel, { passive: false });
    return () => container.removeEventListener("wheel", onWheel);
  }, [containerNode]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (
        (e.target as HTMLElement).closest(
          "button, a, input, textarea, select, [data-pan-ignore]",
        )
      ) {
        return;
      }
      const pointers = pointersRef.current;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      e.currentTarget.setPointerCapture(e.pointerId);

      if (pointers.size === 1) {
        pointerDownRef.current = {
          pointerId: e.pointerId,
          x: e.clientX,
          y: e.clientY,
        };
        if (scaleRef.current > 1) {
          panRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            originX: positionRef.current.x,
            originY: positionRef.current.y,
          };
          setIsDragging(true);
        }
      } else if (pointers.size === 2) {
        pointerDownRef.current = null;
        panRef.current = null;
        setIsDragging(false);
        const [[idA, a], [idB, b]] = [...pointers.entries()];
        pinchRef.current = {
          pointerIds: [idA, idB],
          startDistance: Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1),
          startScale: scaleRef.current,
          startMidX: (a.x + b.x) / 2,
          startMidY: (a.y + b.y) / 2,
          startPosX: positionRef.current.x,
          startPosY: positionRef.current.y,
        };
      }
    },
    [],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const pointers = pointersRef.current;
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      const pinch = pinchRef.current;
      if (pinch) {
        const a = pointers.get(pinch.pointerIds[0]);
        const b = pointers.get(pinch.pointerIds[1]);
        if (a && b) {
          const dist = Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1);
          const nextScale = Math.max(
            0.5,
            Math.min((pinch.startScale * dist) / pinch.startDistance, 5),
          );
          const midX = (a.x + b.x) / 2;
          const midY = (a.y + b.y) / 2;
          scaleRef.current = nextScale;
          setScale(nextScale);
          if (nextScale <= 1) {
            positionRef.current = { x: 0, y: 0 };
            setPosition({ x: 0, y: 0 });
          } else {
            const rect = e.currentTarget.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const ratio = nextScale / pinch.startScale;
            const nextPosition = {
              x: midX - cx - ratio * (pinch.startMidX - cx - pinch.startPosX),
              y: midY - cy - ratio * (pinch.startMidY - cy - pinch.startPosY),
            };
            positionRef.current = nextPosition;
            setPosition(nextPosition);
          }
        }
        return;
      }

      const pan = panRef.current;
      if (pan && pan.pointerId === e.pointerId) {
        const dx = e.clientX - pan.startX;
        const dy = e.clientY - pan.startY;
        const nextPosition = { x: pan.originX + dx, y: pan.originY + dy };
        positionRef.current = nextPosition;
        setPosition(nextPosition);
      }
    },
    [],
  );

  const handlePointerEnd = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const pointers = pointersRef.current;
      pointers.delete(e.pointerId);
      if (pointerDownRef.current?.pointerId === e.pointerId) {
        pointerDownRef.current = null;
      }
      if (panRef.current?.pointerId === e.pointerId) {
        panRef.current = null;
        setIsDragging(false);
      }
      if (pinchRef.current) {
        const [idA, idB] = pinchRef.current.pointerIds;
        if (e.pointerId === idA || e.pointerId === idB) {
          pinchRef.current = null;
          const remaining = pointers.entries().next().value;
          if (remaining && scaleRef.current > 1) {
            panRef.current = {
              pointerId: remaining[0],
              startX: remaining[1].x,
              startY: remaining[1].y,
              originX: positionRef.current.x,
              originY: positionRef.current.y,
            };
            setIsDragging(true);
          }
        }
      }
      if (pointers.size === 0) {
        panRef.current = null;
        pinchRef.current = null;
        setIsDragging(false);
      }
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    },
    [],
  );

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
            {displayDateRange && (
              <span className="inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors border-transparent bg-secondary text-secondary-foreground whitespace-nowrap shrink-0">
                {displayDateRange}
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

      <Dialog open={isOpen} onOpenChange={handleOpenChange}>
        <DialogContent
          showCloseButton={false}
          className="inset-0 top-0 left-0 translate-x-0 translate-y-0 w-screen h-[100dvh] max-w-none sm:max-w-none gap-0! m-0 overflow-hidden p-0! flex flex-col bg-background/95 backdrop-blur-sm border-none shadow-none rounded-none"
        >
          <div className="px-4 py-2 border-b border-border/60 flex items-center gap-3 bg-background/70 backdrop-blur-md z-10">
            <DialogTitle className="text-base font-semibold tracking-tight text-foreground/90 truncate flex-1">
              {title}
            </DialogTitle>
            {displayDateRange && (
              <span className="text-[11px] font-medium text-muted-foreground bg-secondary px-2 py-0.5 rounded-md shrink-0">
                {displayDateRange}
              </span>
            )}
            <Button
              variant="secondary"
              size="icon"
              onClick={handleCopyLink}
              className="h-11 w-11 shrink-0 gap-1.5 rounded-full p-0 shadow-sm hover:bg-accent sm:w-auto sm:px-4"
              aria-label="Copy link to this flyer"
              title="Copy link to this flyer"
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

          <div
            ref={setContainerNode}
            className="relative overflow-hidden flex-1 min-h-0 flex items-center justify-center bg-muted/50"
            // Native wheel listener attached in useEffect
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onLostPointerCapture={handlePointerEnd}
            style={{
              touchAction: "none",
              cursor:
                scale > 1 ? (isDragging ? "grabbing" : "grab") : "default",
            }}
          >
            {/* Desktop floating zoom status and reset */}
            <div className="hidden sm:flex absolute top-3 left-3 right-3 items-start justify-between gap-2 z-10 pointer-events-none">
              <div className="pointer-events-auto flex items-center gap-1 bg-secondary/50 rounded-full p-1 border border-border/50 backdrop-blur-sm shadow-sm">
                <div className="flex items-center justify-center min-w-12 px-2 text-sm font-medium tabular-nums text-muted-foreground select-none">
                  {Math.round(scale * 100)}%
                </div>
                <div className="w-px h-5 bg-border mx-0.5" />
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-10 w-10 hover:bg-accent"
                  onClick={handleReset}
                  disabled={scale === 1 && position.x === 0 && position.y === 0}
                  title="Reset Zoom"
                >
                  <RotateCcw className="h-5 w-5" />
                  <span className="sr-only">Reset</span>
                </Button>
              </div>
            </div>

            {imageSrc ? (
              <img
                src={imageSrc}
                alt={title}
                className="object-contain select-none block"
                draggable={false}
                style={{
                  maxWidth: "100%",
                  maxHeight: "100%",
                  width: "auto",
                  height: "auto",
                  touchAction: "none",
                  transform: `translate(${position.x}px, ${position.y}px) scale(${scale})`,
                  // Removing transition to prevent lag/jumps during mouse wheel zooming
                  transition: "none",
                }}
              />
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                Flyer not available
              </div>
            )}
          </div>

          {/* Mobile controls: bottom bar so nothing covers the flyer */}
          <div className="sm:hidden flex items-center justify-between gap-2 px-3 py-2 border-t border-border/60 bg-background/80 backdrop-blur-md z-10">
            <div className="flex items-center gap-1 bg-secondary/50 rounded-full p-1 border border-border/50">
              <div className="flex min-w-12 items-center justify-center px-2 text-sm font-medium tabular-nums text-muted-foreground select-none">
                {Math.round(scale * 100)}%
              </div>
              <div className="w-px h-5 bg-border mx-0.5" />
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 hover:bg-accent"
                onClick={handleReset}
                disabled={scale === 1 && position.x === 0 && position.y === 0}
                title="Reset Zoom"
                aria-label="Reset Zoom"
              >
                <RotateCcw className="h-5 w-5" />
                <span className="sr-only">Reset</span>
              </Button>
            </div>
            <DialogClose asChild>
              <Button
                variant="secondary"
                size="sm"
                className="h-11 rounded-full gap-1.5 px-4 text-base shadow-sm hover:bg-accent"
                aria-label="Close flyer"
                title="Close flyer"
              >
                <X className="h-5 w-5" />
                Close
              </Button>
            </DialogClose>
          </div>

          {shoppingStore && (
            <form
              onSubmit={handleQuickAdd}
              className="flex items-center gap-2 border-t border-border/60 bg-background/80 px-3 py-2 backdrop-blur-md"
            >
              <input
                ref={quickAddInputRef}
                type="text"
                value={quickAddText}
                onChange={(e) => setQuickAddText(e.target.value)}
                placeholder="Add an item to your shopping list…"
                aria-label="Add an item to your shopping list"
                className="h-11 min-w-0 flex-1 rounded-full border border-border/60 bg-muted/40 px-4 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-ring/50 focus:outline-none focus:ring-2 focus:ring-ring/30 transition-all"
              />
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                disabled={!quickAddText.trim()}
                className="h-11 shrink-0 gap-1.5 rounded-full px-4 transition-all"
                aria-label="Add item to shopping list"
              >
                {quickAdded ? (
                  <Check className="size-4" />
                ) : (
                  <Plus className="size-4" />
                )}
                <span>{quickAdded ? "Added" : "Add to list"}</span>
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
