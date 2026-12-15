"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { pdfjsLib } from "@/lib/pdfjs";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { Button } from "@/components/ui/button";
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";

interface PDFViewerProps {
  file: string;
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

export default function PDFViewer({
  file,
  onDocumentLoadSuccess,
  onError,
  onClose,
}: PDFViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [renderScale] = useState<number>(2); // Fixed render scale for crisp canvas
  const [viewScale, setViewScale] = useState<number>(1); // Visual zoom scale
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const renderTaskRef = useRef<any>(null);
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);
  const movedRef = useRef(false);

  useEffect(() => {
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
        setPdfDoc(pdf);
        setNumPages(pdf.numPages);
        onDocumentLoadSuccess?.(pdf.numPages);
      } catch (error) {
        console.error("Error loading PDF:", error);
        onError?.(
          error instanceof Error ? error : new Error("Failed to load PDF"),
        );
      }
    };

    if (file) {
      loadPDF();
    }
  }, [file, onDocumentLoadSuccess, onError]);

  useEffect(() => {
    let cancelled = false;

    const renderPage = async () => {
      if (!pdfDoc || !canvasRef.current) return;

      try {
        // Cancel any previous render task
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch (e) {
            // Ignore cancellation errors
          }
          renderTaskRef.current = null;
        }

        const page: PDFPageProxy = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const viewport = page.getViewport({ scale: renderScale });

        const canvas = canvasRef.current;
        const context = canvas.getContext("2d");
        if (!context) return;

        // Check if dark mode is enabled
        const isDarkMode = document.documentElement.classList.contains("dark");
        const background = isDarkMode ? "#1a1a2e" : "#fafafa";

        // Render to an off-screen canvas first so we can trim the empty margins
        // before sizing the visible canvas.
        const buffer = document.createElement("canvas");
        buffer.width = viewport.width;
        buffer.height = viewport.height;
        const bufferContext = buffer.getContext("2d");
        if (!bufferContext) return;
        bufferContext.fillStyle = background;
        bufferContext.fillRect(0, 0, buffer.width, buffer.height);

        const renderContext = {
          canvasContext: bufferContext,
          viewport: viewport,
          canvas: buffer,
        };

        // Store the render task so we can cancel it if needed
        const task = page.render(renderContext);
        renderTaskRef.current = task;
        await task.promise;
        if (renderTaskRef.current === task) renderTaskRef.current = null;
        if (cancelled) return;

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

        canvas.width = bounds.width;
        canvas.height = bounds.height;
        context.drawImage(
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
        onError?.(
          error instanceof Error ? error : new Error("Failed to render page"),
        );
      }
    };

    renderPage();

    // Cleanup function to cancel render when component unmounts or dependencies change
    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch (e) {
          // Ignore cancellation errors
        }
        renderTaskRef.current = null;
      }
    };
  }, [pdfDoc, pageNumber, renderScale, onError]);

  // Reset position when page changes
  useEffect(() => {
    setPosition({ x: 0, y: 0 });
  }, [pageNumber]);

  const changePage = (offset: number) => {
    setPageNumber((prevPageNumber) => {
      const newPageNumber = prevPageNumber + offset;
      return Math.min(Math.max(1, newPageNumber), numPages);
    });
  };

  const previousPage = () => changePage(-1);
  const nextPage = () => changePage(1);

  const handleZoomIn = useCallback(() => {
    setViewScale((prev) => Math.min(prev + 0.2, 5));
  }, []);

  const handleZoomOut = useCallback(() => {
    setViewScale((prev) => {
      const newScale = Math.max(prev - 0.2, 0.5);
      if (newScale <= 1) {
        setPosition({ x: 0, y: 0 });
      }
      return newScale;
    });
  }, []);

  const handleReset = useCallback(() => {
    setViewScale(1);
    setPosition({ x: 0, y: 0 });
  }, []);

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
      setViewScale((prev) => {
        const newScale = Math.max(0.5, Math.min(prev - zoomStep, 5));
        if (newScale <= 1 && prev > 1) {
          setPosition({ x: 0, y: 0 });
        }
        return newScale;
      });
    };

    container.addEventListener("wheel", onWheel, { passive: false });
    return () => container.removeEventListener("wheel", onWheel);
  }, []);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      pointerDownRef.current = { x: e.clientX, y: e.clientY };
      movedRef.current = false;
      if (viewScale > 1) {
        setIsDragging(true);
        setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
      }
    },
    [viewScale, position],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (pointerDownRef.current) {
        const dx = e.clientX - pointerDownRef.current.x;
        const dy = e.clientY - pointerDownRef.current.y;
        if (dx * dx + dy * dy > 100) movedRef.current = true;
      }
      if (isDragging && viewScale > 1) {
        setPosition({
          x: e.clientX - dragStart.x,
          y: e.clientY - dragStart.y,
        });
      }
    },
    [isDragging, dragStart, viewScale],
  );

  const handleMouseUp = useCallback(() => {
    pointerDownRef.current = null;
    setIsDragging(false);
  }, []);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      pointerDownRef.current = { x: touch.clientX, y: touch.clientY };
      movedRef.current = false;
      if (viewScale > 1) {
        setIsDragging(true);
        setDragStart({
          x: touch.clientX - position.x,
          y: touch.clientY - position.y,
        });
      }
    },
    [viewScale, position],
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      if (pointerDownRef.current) {
        const dx = touch.clientX - pointerDownRef.current.x;
        const dy = touch.clientY - pointerDownRef.current.y;
        if (dx * dx + dy * dy > 100) movedRef.current = true;
      }
      if (isDragging && viewScale > 1) {
        setPosition({
          x: touch.clientX - dragStart.x,
          y: touch.clientY - dragStart.y,
        });
      }
    },
    [isDragging, dragStart, viewScale],
  );

  const handleTouchEnd = useCallback(() => {
    pointerDownRef.current = null;
    setIsDragging(false);
  }, []);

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
    <div className="flex flex-col w-full h-full relative">
      {/* Controls Overlay - Floating Top */}
      <div className="absolute top-0 left-0 right-0 p-4 flex items-start flex-wrap gap-2 z-10 pointer-events-none">
        {numPages > 1 && (
          <div className="pointer-events-none flex items-center bg-secondary/50 rounded-full px-2.5 py-1 border border-border/50 backdrop-blur-sm shadow-sm text-xs font-medium font-mono tabular-nums text-foreground/80 select-none">
            {pageNumber} / {numPages}
          </div>
        )}

        {/* Zoom Controls Pill */}
        <div className="pointer-events-auto ml-auto flex items-center max-w-full bg-secondary/50 rounded-full p-1 border border-border/50 backdrop-blur-sm shadow-sm">
          <Button
            variant="ghost"
            size="icon"
            onClick={handleZoomOut}
            disabled={viewScale <= 0.5}
            className="h-7 w-7 rounded-full hover:bg-background/80 transition-colors"
            title="Zoom Out"
            aria-label="Zoom Out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <div className="px-3 min-w-12 text-center text-xs font-medium font-mono tabular-nums text-foreground/80 select-none">
            {Math.round(viewScale * 100)}%
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleZoomIn}
            disabled={viewScale >= 5}
            className="h-7 w-7 rounded-full hover:bg-background/80 transition-colors"
            title="Zoom In"
            aria-label="Zoom In"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
          <div className="w-px h-4 bg-border mx-1" />
          <Button
            variant="ghost"
            size="icon"
            onClick={handleReset}
            className="h-7 w-7 rounded-full hover:bg-background/80 transition-colors"
            title="Reset View"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
          {onClose && (
            <>
              <div className="w-px h-4 bg-border mx-1" />
              <Button
                variant="secondary"
                size="sm"
                onClick={onClose}
                className="h-7 rounded-full gap-1 px-3 hover:bg-background/80 transition-colors"
                title="Close flyer (Esc)"
                aria-label="Close flyer"
              >
                <X className="h-3.5 w-3.5" />
                Close
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Canvas Container */}
      <div
        ref={containerRef}
        className="group relative flex-1 overflow-hidden flex items-center justify-center bg-muted/40"
        onClick={handleContainerClick}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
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
        <canvas
          ref={canvasRef}
          className="shadow-md rounded-lg select-none"
          draggable={false}
          style={{
            transform: `translate(${position.x}px, ${position.y}px) scale(${viewScale})`,
            maxWidth: "100%",
            maxHeight: "100%",
            width: "auto",
            height: "auto",
          }}
        />
      </div>
    </div>
  );
}
