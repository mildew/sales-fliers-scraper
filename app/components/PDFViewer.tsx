"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { pdfjsLib } from "@/lib/pdfjs";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { Button } from "@/components/ui/button";
import {
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  X,
  Plus,
  Check,
} from "lucide-react";
import { addShoppingItem, type ShoppingStore } from "@/lib/shopping-list";

interface PDFViewerProps {
  file: string;
  initialPage?: number;
  shoppingStore?: ShoppingStore;
  onPageChange?: (page: number) => void;
  onDocumentLoadSuccess?: (numPages: number) => void;
  onError?: (error: Error) => void;
  onClose?: () => void;
}

// Trim blank margins so the page fills the viewer. Albertsons' Flipp PDFs put a
// narrow flyer strip on an oversized page, which otherwise stays tiny and makes
// zooming centre on empty space.
function findContentBounds(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  isDarkMode: boolean,
): { x: number; y: number; width: number; height: number } {
  const full = { x: 0, y: 0, width, height };
  if (!width || !height) return full;

  const { data } = context.getImageData(0, 0, width, height);
  const [br, bg, bb] = isDarkMode ? [26, 26, 46] : [250, 250, 250];
  const tolerance = 12;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const i = rowOffset + x * 4;
      if (
        Math.abs(data[i] - br) > tolerance ||
        Math.abs(data[i + 1] - bg) > tolerance ||
        Math.abs(data[i + 2] - bb) > tolerance
      ) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return full;

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

type PdfRenderTask = ReturnType<PDFPageProxy["render"]>;

async function renderPageCanvas(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  renderScale: number,
  onTask?: (task: PdfRenderTask) => void,
): Promise<HTMLCanvasElement> {
  const page: PDFPageProxy = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: renderScale });

  const isDarkMode = document.documentElement.classList.contains("dark");
  const background = isDarkMode ? "#1a1a2e" : "#fafafa";

  const buffer = document.createElement("canvas");
  buffer.width = viewport.width;
  buffer.height = viewport.height;
  const bufferContext = buffer.getContext("2d");
  if (!bufferContext) throw new Error("Could not create canvas context");
  bufferContext.fillStyle = background;
  bufferContext.fillRect(0, 0, buffer.width, buffer.height);

  const task = page.render({
    canvasContext: bufferContext,
    viewport: viewport,
    canvas: buffer,
  });
  onTask?.(task);
  await task.promise;

  // Scan a downscaled copy: keeps the detection cheap and memory small
  // on phones while still locating the content bounds reliably.
  const sampleScale = Math.max(
    1,
    Math.ceil(Math.max(buffer.width, buffer.height) / 1000),
  );
  const sample = document.createElement("canvas");
  sample.width = Math.max(1, Math.ceil(buffer.width / sampleScale));
  sample.height = Math.max(1, Math.ceil(buffer.height / sampleScale));
  const sampleContext = sample.getContext("2d");

  let bounds = {
    x: 0,
    y: 0,
    width: buffer.width,
    height: buffer.height,
  };
  if (sampleContext) {
    sampleContext.drawImage(buffer, 0, 0, sample.width, sample.height);
    const raw = findContentBounds(
      sampleContext,
      sample.width,
      sample.height,
      isDarkMode,
    );
    if (
      raw.x !== 0 ||
      raw.y !== 0 ||
      raw.width !== sample.width ||
      raw.height !== sample.height
    ) {
      const scaleX = buffer.width / sample.width;
      const scaleY = buffer.height / sample.height;
      const pad = 8;
      const x = Math.max(0, Math.floor(raw.x * scaleX) - pad);
      const y = Math.max(0, Math.floor(raw.y * scaleY) - pad);
      const right = Math.min(
        buffer.width,
        Math.ceil((raw.x + raw.width) * scaleX) + pad,
      );
      const bottom = Math.min(
        buffer.height,
        Math.ceil((raw.y + raw.height) * scaleY) + pad,
      );
      bounds = { x, y, width: right - x, height: bottom - y };
    }
  }

  const output = document.createElement("canvas");
  output.width = bounds.width;
  output.height = bounds.height;
  const outputContext = output.getContext("2d");
  if (!outputContext) throw new Error("Could not create canvas context");
  outputContext.drawImage(
    buffer,
    bounds.x,
    bounds.y,
    bounds.width,
    bounds.height,
    0,
    0,
    bounds.width,
    bounds.height,
  );
  return output;
}

export default function PDFViewer({
  file,
  initialPage,
  shoppingStore,
  onPageChange,
  onDocumentLoadSuccess,
  onError,
  onClose,
}: PDFViewerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageWrapperRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const quickAddInputRef = useRef<HTMLInputElement>(null);
  const lastRenderedPageRef = useRef(0);
  const [quickAddText, setQuickAddText] = useState("");
  const [quickAdded, setQuickAdded] = useState(false);
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [renderScale] = useState<number>(2); // Fixed render scale for crisp canvas
  const [viewScale, setViewScale] = useState<number>(1); // Visual zoom scale
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const pageCacheRef = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const pagePromiseRef = useRef<Map<number, Promise<HTMLCanvasElement>>>(
    new Map(),
  );
  const pageTaskRef = useRef<Map<number, PdfRenderTask>>(new Map());
  const positionRef = useRef(position);
  const scaleRef = useRef(viewScale);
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
  const movedRef = useRef(false);

  useEffect(() => {
    scaleRef.current = viewScale;
    positionRef.current = position;
  }, [viewScale, position]);

  // Latest callbacks without re-running the load/render effects on parent renders.
  const initialPageRef = useRef(initialPage);
  const onDocumentLoadSuccessRef = useRef(onDocumentLoadSuccess);
  onDocumentLoadSuccessRef.current = onDocumentLoadSuccess;
  const onPageChangeRef = useRef(onPageChange);
  onPageChangeRef.current = onPageChange;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    let cancelled = false;

    const loadPDF = async () => {
      try {
        // Handle data URI format
        let pdfData: string | Uint8Array = file;
        if (file.startsWith("data:application/pdf;base64,")) {
          // Extract base64 data from data URI
          const base64Data = file.split(",")[1];
          const binaryString = atob(base64Data);
          const bytes = new Uint8Array(binaryString.length);
          for (let i = 0; i < binaryString.length; i++) {
            bytes[i] = binaryString.charCodeAt(i);
          }
          pdfData = bytes;
        }

        const loadingTask = pdfjsLib.getDocument(pdfData);
        const pdf = await loadingTask.promise;
        if (cancelled) return;
        setPdfDoc(pdf);
        setNumPages(pdf.numPages);
        setPageNumber(
          Math.min(Math.max(1, initialPageRef.current ?? 1), pdf.numPages),
        );
        onDocumentLoadSuccessRef.current?.(pdf.numPages);
      } catch (error) {
        if (cancelled) return;
        console.error("Error loading PDF:", error);
        onErrorRef.current?.(
          error instanceof Error ? error : new Error("Failed to load PDF"),
        );
      }
    };

    if (file) {
      loadPDF();
    }

    return () => {
      cancelled = true;
    };
  }, [file]);

  // Clear the rendered-page cache when the document changes or the viewer closes.
  useEffect(() => {
    pageCacheRef.current.clear();
    pagePromiseRef.current.clear();
    lastRenderedPageRef.current = 0;

    return () => {
      pageTaskRef.current.forEach((task) => {
        try {
          task.cancel();
        } catch {
          // Ignore cancellation errors
        }
      });
      pageTaskRef.current.clear();
      pageCacheRef.current.clear();
      pagePromiseRef.current.clear();
    };
  }, [pdfDoc]);

  useEffect(() => {
    let cancelled = false;
    let prefetchTimer: ReturnType<typeof setTimeout> | null = null;

    const canvas = canvasRef.current;
    if (!pdfDoc || !canvas) return;

    const getPageCanvas = (page: number): Promise<HTMLCanvasElement> => {
      const cache = pageCacheRef.current;
      const cached = cache.get(page);
      if (cached) {
        // Refresh LRU order.
        cache.delete(page);
        cache.set(page, cached);
        return Promise.resolve(cached);
      }

      const pending = pagePromiseRef.current;
      const inFlight = pending.get(page);
      if (inFlight) return inFlight;

      const promise = renderPageCanvas(pdfDoc, page, renderScale, (task) => {
        pageTaskRef.current.set(page, task);
        const clearTask = () => {
          if (pageTaskRef.current.get(page) === task) {
            pageTaskRef.current.delete(page);
          }
        };
        task.promise.then(clearTask, clearTask);
      })
        .then((rendered) => {
          pending.delete(page);
          cache.set(page, rendered);
          // Keep at most 4 rendered pages so memory stays bounded.
          while (cache.size > 4) {
            const oldest = cache.keys().next().value;
            if (oldest === undefined) break;
            cache.delete(oldest);
          }
          return rendered;
        })
        .catch((error) => {
          pending.delete(page);
          throw error;
        });

      pending.set(page, promise);
      return promise;
    };

    const showPage = async () => {
      try {
        const rendered = await getPageCanvas(pageNumber);
        if (cancelled) return;

        const context = canvas.getContext("2d");
        if (!context) return;
        canvas.width = rendered.width;
        canvas.height = rendered.height;
        context.drawImage(rendered, 0, 0);

        const wrapper = pageWrapperRef.current;
        const previousPage = lastRenderedPageRef.current;
        lastRenderedPageRef.current = pageNumber;
        if (wrapper) {
          const reduceMotion = window.matchMedia(
            "(prefers-reduced-motion: reduce)",
          ).matches;
          if (reduceMotion) {
            // Still show a clear transition when the OS asks for less motion.
            wrapper.animate(
              [
                { opacity: 0.25, transform: "scale(0.98)" },
                { opacity: 1, transform: "scale(1)" },
              ],
              { duration: 240, easing: "ease-out" },
            );
          } else {
            const forward = previousPage === 0 || pageNumber > previousPage;
            const x = forward ? 76 : -76;
            const rotate = forward ? -12 : 12;
            wrapper.animate(
              [
                {
                  opacity: 0,
                  transform: `perspective(1200px) translateX(${x}px) translateY(10px) scale(0.88) rotateY(${rotate}deg)`,
                  filter: "blur(7px)",
                },
                {
                  opacity: 1,
                  transform:
                    "perspective(1200px) translateX(0) translateY(0) scale(1.025) rotateY(0deg)",
                  filter: "blur(0px)",
                  offset: 0.68,
                },
                {
                  opacity: 1,
                  transform:
                    "perspective(1200px) translateX(0) translateY(0) scale(1) rotateY(0deg)",
                  filter: "blur(0px)",
                },
              ],
              { duration: 460, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
            );
            rootRef.current
              ?.querySelectorAll<HTMLElement>("[data-page-counter]")
              .forEach((el) => {
                el.animate(
                  [
                    { transform: "scale(1)" },
                    { transform: "scale(1.14)", offset: 0.4 },
                    { transform: "scale(1)" },
                  ],
                  { duration: 300, easing: "ease-out" },
                );
              });
          }
        }

        // Warm adjacent pages after the current one is visible so page turns
        // are a cheap blit instead of a fresh render.
        prefetchTimer = setTimeout(() => {
          if (cancelled) return;
          const next = pageNumber + 1 <= pdfDoc.numPages ? pageNumber + 1 : null;
          const previous = pageNumber - 1 >= 1 ? pageNumber - 1 : null;
          if (next !== null) {
            void getPageCanvas(next)
              .then(() => {
                if (cancelled) return;
                const afterNext = pageNumber + 2;
                if (afterNext <= pdfDoc.numPages) {
                  void getPageCanvas(afterNext).catch(() => {});
                }
                if (previous !== null) {
                  void getPageCanvas(previous).catch(() => {});
                }
              })
              .catch(() => {});
          } else if (previous !== null) {
            void getPageCanvas(previous).catch(() => {});
          }
        }, 100);
      } catch (error) {
        if (cancelled) return;
        if (
          error instanceof Error &&
          error.message &&
          error.message.includes("cancelled")
        ) {
          // Render was cancelled, don't treat as error
          return;
        }
        console.error("Error rendering page:", error);
        onErrorRef.current?.(
          error instanceof Error ? error : new Error("Failed to render page"),
        );
      }
    };

    void showPage();

    return () => {
      cancelled = true;
      if (prefetchTimer) clearTimeout(prefetchTimer);
      const task = pageTaskRef.current.get(pageNumber);
      if (task) {
        try {
          task.cancel();
        } catch {
          // Ignore cancellation errors
        }
        pageTaskRef.current.delete(pageNumber);
      }
    };
  }, [pdfDoc, pageNumber, renderScale]);

  // Reset position when page changes
  useEffect(() => {
    positionRef.current = { x: 0, y: 0 };
    setPosition({ x: 0, y: 0 });
  }, [pageNumber]);

  useEffect(() => {
    if (numPages > 0) onPageChangeRef.current?.(pageNumber);
  }, [pageNumber, numPages]);

  const changePage = (offset: number) => {
    setPageNumber((prevPageNumber) => {
      const newPageNumber = prevPageNumber + offset;
      return Math.min(Math.max(1, newPageNumber), numPages);
    });
  };

  const previousPage = () => changePage(-1);
  const nextPage = () => changePage(1);

  const handleReset = useCallback(() => {
    scaleRef.current = 1;
    positionRef.current = { x: 0, y: 0 };
    setViewScale(1);
    setPosition({ x: 0, y: 0 });
  }, []);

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

  // Native non-passive wheel listener so preventDefault actually works.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const normalizedDelta = e.deltaY / (e.deltaMode === 0 ? 100 : 3);
      const zoomStep =
        Math.sign(normalizedDelta) *
        Math.min(Math.abs(normalizedDelta) * 0.4, 0.5);
      const prev = scaleRef.current;
      const newScale = Math.max(0.5, Math.min(prev - zoomStep, 5));
      scaleRef.current = newScale;
      setViewScale(newScale);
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
  }, []);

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
        movedRef.current = false;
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
        movedRef.current = true;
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
          setViewScale(nextScale);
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
        if (dx * dx + dy * dy > 100) movedRef.current = true;
        const nextPosition = { x: pan.originX + dx, y: pan.originY + dy };
        positionRef.current = nextPosition;
        setPosition(nextPosition);
        return;
      }

      const down = pointerDownRef.current;
      if (down && down.pointerId === e.pointerId) {
        const dx = e.clientX - down.x;
        const dy = e.clientY - down.y;
        if (dx * dx + dy * dy > 100) movedRef.current = true;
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
            movedRef.current = true;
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

  const handleContainerClick = (e: React.MouseEvent) => {
    if (movedRef.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    let boundary = rect.left + rect.width / 2;
    const canvasRect = canvasRef.current?.getBoundingClientRect();
    if (
      canvasRect &&
      e.clientX >= canvasRect.left &&
      e.clientX <= canvasRect.right
    ) {
      boundary = canvasRect.left + canvasRect.width / 2;
    }
    if (e.clientX < boundary) {
      previousPage();
    } else {
      nextPage();
    }
  };

  return (
    <div ref={rootRef} className="flex flex-col w-full h-full relative">
      {/* Desktop controls overlay */}
      <div className="hidden sm:flex absolute top-0 left-0 right-0 p-4 items-center flex-wrap gap-2 z-10 pointer-events-none">
        {numPages > 1 && (
          <div data-page-counter className="pointer-events-none flex h-12 items-center bg-secondary/50 rounded-full px-4 border border-border/50 backdrop-blur-sm shadow-sm text-sm font-medium font-mono tabular-nums text-foreground/80 select-none">
            {pageNumber} / {numPages}
          </div>
        )}

        {/* Zoom status and reset */}
        <div className="pointer-events-auto ml-auto flex items-center max-w-full bg-secondary/50 rounded-full p-1 border border-border/50 backdrop-blur-sm shadow-sm">
          <div className="px-3 min-w-[3.5rem] text-center text-sm font-medium font-mono tabular-nums text-foreground/80 select-none">
            {Math.round(viewScale * 100)}%
          </div>
          <div className="w-px h-5 bg-border mx-1" />
          <Button
            variant="ghost"
            size="icon"
            onClick={handleReset}
            className="h-10 w-10 rounded-full hover:bg-background/80 transition-colors"
            title="Reset View"
          >
            <RotateCcw className="h-5 w-5" />
          </Button>
        </div>
      </div>

      {/* Canvas Container */}
      <div
        ref={containerRef}
        className="group relative flex-1 overflow-hidden flex items-center justify-center bg-muted/40"
        onClick={handleContainerClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={handlePointerEnd}
        style={{
          touchAction: "none",
          cursor:
            viewScale > 1 ? (isDragging ? "grabbing" : "grab") : "pointer",
        }}
      >
        {numPages > 1 && viewScale <= 1 && (
          <>
            {pageNumber > 1 && (
              <div className="pointer-events-none absolute inset-y-0 left-0 w-1/4 z-10 flex items-center pl-3 opacity-0 group-hover:opacity-100 transition-opacity">
                <span className="rounded-full bg-secondary/70 p-2 border border-border/50 shadow-sm">
                  <ChevronLeft className="h-5 w-5 text-foreground/70" />
                </span>
              </div>
            )}
            {pageNumber < numPages && (
              <div className="pointer-events-none absolute inset-y-0 right-0 w-1/4 z-10 flex items-center justify-end pr-3 opacity-0 group-hover:opacity-100 transition-opacity">
                <span className="rounded-full bg-secondary/70 p-2 border border-border/50 shadow-sm">
                  <ChevronRight className="h-5 w-5 text-foreground/70" />
                </span>
              </div>
            )}
          </>
        )}
        <div ref={pageWrapperRef} className="flex h-full w-full items-center justify-center">
          <canvas
            ref={canvasRef}
            className="shadow-md rounded-lg select-none"
            draggable={false}
            style={{
              transform: `translate(${position.x}px, ${position.y}px) scale(${viewScale})`,
              touchAction: "none",
              maxWidth: "100%",
              maxHeight: "100%",
              width: "auto",
              height: "auto",
            }}
          />
        </div>
      </div>

      {/* Mobile controls: bottom bar so nothing covers the flyer */}
      <div className="sm:hidden flex items-center gap-2 px-3 py-2 border-t border-border/60 bg-background/80 backdrop-blur-md z-10">
        {numPages > 1 && (
          <div data-page-counter className="flex h-12 shrink-0 items-center bg-secondary/50 rounded-full px-4 border border-border/50 text-sm font-medium font-mono tabular-nums text-foreground/80 select-none">
            {pageNumber} / {numPages}
          </div>
        )}
        <div className="ml-auto flex shrink-0 items-center bg-secondary/50 rounded-full p-1 border border-border/50">
          <div className="px-3 min-w-12 text-center text-sm font-medium font-mono tabular-nums text-foreground/80 select-none">
            {Math.round(viewScale * 100)}%
          </div>
          <div className="w-px h-5 bg-border mx-1" />
          <Button
            variant="ghost"
            size="icon"
            onClick={handleReset}
            className="h-10 w-10 rounded-full hover:bg-background/80 transition-colors"
            title="Reset View"
            aria-label="Reset View"
          >
            <RotateCcw className="h-5 w-5" />
          </Button>
        </div>
        {onClose && (
          <Button
            variant="secondary"
            size="sm"
            onClick={onClose}
            className="h-11 shrink-0 rounded-full gap-1.5 px-4 text-base hover:bg-accent"
            title="Close flyer"
            aria-label="Close flyer"
          >
            <X className="h-5 w-5" />
            Close
          </Button>
        )}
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
            className="h-11 min-w-0 flex-1 rounded-full border border-border/60 bg-muted/40 px-4 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-ring/30 focus:border-ring/50 transition-all"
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
    </div>
  );
}
