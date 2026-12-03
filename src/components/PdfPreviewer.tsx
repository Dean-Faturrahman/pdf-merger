"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { formatFileSize, openPdfDocument } from "@/lib/pdf";

export interface PageSourceInfo {
  fileName: string;
  filePage: number;
  fileIndex: number;
}

interface PdfPreviewerProps {
  bytes: Uint8Array | null;
  documentKey?: string;
  title: string;
  emptyTitle: string;
  emptyDescription: string;
  isPreparing?: boolean;
  onDownload?: () => void;
  downloadDisabled?: boolean;
  getPageSourceInfo?: (pageNumber: number) => PageSourceInfo | null;
  activeTab: "merged" | "file";
  onTabChange: (tab: "merged" | "file") => void;
  hasFiles: boolean;
  hasSelectedFile: boolean;
}

export function PdfPreviewer({
  bytes,
  documentKey = "default",
  title,
  emptyTitle,
  emptyDescription,
  isPreparing = false,
  onDownload,
  downloadDisabled = false,
  getPageSourceInfo,
  activeTab,
  onTabChange,
  hasFiles,
  hasSelectedFile,
}: PdfPreviewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);

  const [loadedState, setLoadedState] = useState<{
    bytes: Uint8Array;
    doc: PDFDocumentProxy;
  } | null>(null);
  const [docErrorState, setDocErrorState] = useState<{
    bytes: Uint8Array;
    message: string;
  } | null>(null);
  const [pageState, setPageState] = useState<{ key: string; page: number }>({
    key: documentKey,
    page: 1,
  });
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(640);
  const [renderedKey, setRenderedKey] = useState<string | null>(null);
  const [renderErrorState, setRenderErrorState] = useState<{
    key: string;
    message: string;
  } | null>(null);

  // Track preview viewport width so 100% zoom cleanly fits available space.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      if (el.clientWidth > 0) {
        setContainerWidth(el.clientWidth);
      }
    };
    updateWidth();

    const observer = new ResizeObserver(() => updateWidth());
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Load PDFDocumentProxy asynchronously when bytes change.
  useEffect(() => {
    if (!bytes) return;

    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;

    openPdfDocument(bytes)
      .then((doc) => {
        if (cancelled) {
          doc.destroy();
          return;
        }
        loadedDoc = doc;
        setLoadedState({ bytes, doc });
      })
      .catch(() => {
        if (!cancelled) {
          setDocErrorState({
            bytes,
            message: "Gagal merender preview PDF.",
          });
        }
      });

    return () => {
      cancelled = true;
      if (loadedDoc) {
        loadedDoc.destroy();
      }
    };
  }, [bytes]);

  const pdfDoc = bytes && loadedState?.bytes === bytes ? loadedState.doc : null;
  const totalPages = pdfDoc?.numPages ?? 0;
  const rawPage = pageState.key === documentKey ? pageState.page : 1;
  const currentPage =
    totalPages > 0 ? Math.min(Math.max(1, rawPage), totalPages) : 1;

  const isLoadingDoc = Boolean(
    bytes && loadedState?.bytes !== bytes && docErrorState?.bytes !== bytes
  );

  const currentRenderKey = pdfDoc
    ? `${documentKey}:${pdfDoc.fingerprints[0] ?? ""}:${currentPage}:${zoom}:${containerWidth}`
    : null;

  const docError =
    bytes && docErrorState?.bytes === bytes ? docErrorState.message : null;
  const pageRenderError =
    currentRenderKey && renderErrorState?.key === currentRenderKey
      ? renderErrorState.message
      : null;
  const renderError = docError ?? pageRenderError;

  const isRenderingPage = Boolean(
    currentRenderKey && renderedKey !== currentRenderKey && !pageRenderError
  );

  // Render active page onto canvas.
  useEffect(() => {
    if (!pdfDoc || !currentRenderKey) return;

    let cancelled = false;
    const renderKeySnapshot = currentRenderKey;

    async function renderPage() {
      const canvas = canvasRef.current;
      if (!pdfDoc || !canvas || currentPage < 1 || currentPage > pdfDoc.numPages) {
        return;
      }

      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore cancellation errors.
        }
        renderTaskRef.current = null;
      }

      try {
        const page = await pdfDoc.getPage(currentPage);
        if (cancelled) {
          page.cleanup();
          return;
        }

        const baseViewport = page.getViewport({ scale: 1 });
        const availableWidth = Math.max(260, containerWidth - 48);
        const fitScale = Math.min(1.6, availableWidth / baseViewport.width);
        const displayScale = fitScale * zoom;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const displayViewport = page.getViewport({ scale: displayScale });
        const renderViewport = page.getViewport({ scale: displayScale * dpr });

        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        canvas.style.width = `${Math.floor(displayViewport.width)}px`;
        canvas.style.height = `${Math.floor(displayViewport.height)}px`;

        const task = page.render({
          canvas,
          viewport: renderViewport,
        });
        renderTaskRef.current = task;
        await task.promise;
        page.cleanup();

        if (!cancelled) {
          setRenderedKey(renderKeySnapshot);
        }
      } catch (err) {
        if (
          err &&
          typeof err === "object" &&
          "name" in err &&
          err.name === "RenderingCancelledException"
        ) {
          return;
        }
        if (!cancelled) {
          setRenderErrorState({
            key: renderKeySnapshot,
            message: "Tidak dapat menampilkan halaman ini.",
          });
        }
      }
    }

    void renderPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore cancellation errors.
        }
      }
    };
  }, [pdfDoc, currentPage, zoom, containerWidth, currentRenderKey]);

  const goToPage = (nextPage: number) => {
    setPageState({
      key: documentKey,
      page: Math.min(Math.max(1, nextPage), Math.max(1, totalPages)),
    });
  };

  const sourceInfo =
    activeTab === "merged" && getPageSourceInfo
      ? getPageSourceInfo(currentPage)
      : null;

  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Header & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              onTabChange("merged");
              setPageState({ key: "merged", page: 1 });
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
              activeTab === "merged"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Preview Gabungan
          </button>
          <button
            type="button"
            disabled={!hasSelectedFile}
            onClick={() => {
              onTabChange("file");
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm ${
              activeTab === "file"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Preview File Terpilih
          </button>
        </div>

        <div className="flex items-center gap-2">
          {bytes && (
            <span className="hidden text-xs text-slate-500 sm:inline">
              {formatFileSize(bytes.byteLength)}
            </span>
          )}
          {activeTab === "merged" && onDownload && (
            <button
              type="button"
              onClick={onDownload}
              disabled={downloadDisabled || !bytes}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300 sm:text-sm"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh
            </button>
          )}
        </div>
      </div>

      {/* Document Info & Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <p
            className="truncate text-xs font-medium text-slate-700 sm:text-sm"
            title={title}
          >
            {hasFiles ? title : "Belum ada dokumen"}
          </p>
          {sourceInfo && (
            <span className="hidden shrink-0 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700 sm:inline-block">
              #{sourceInfo.fileIndex + 1} {sourceInfo.fileName} (hal.{" "}
              {sourceInfo.filePage})
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Page Navigation */}
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-1 py-0.5">
            <button
              type="button"
              onClick={() => goToPage(currentPage - 1)}
              disabled={!pdfDoc || currentPage <= 1}
              aria-label="Halaman sebelumnya"
              className="rounded p-1 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-transparent"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[68px] text-center text-xs font-medium tabular-nums text-slate-700">
              {totalPages > 0 ? `${currentPage} / ${totalPages}` : "0 / 0"}
            </span>
            <button
              type="button"
              onClick={() => goToPage(currentPage + 1)}
              disabled={!pdfDoc || currentPage >= totalPages}
              aria-label="Halaman berikutnya"
              className="rounded p-1 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-transparent"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-1 py-0.5">
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))
              }
              disabled={!pdfDoc || zoom <= 0.5}
              aria-label="Perkecil"
              className="rounded p-1 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-35"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="min-w-[44px] text-center text-xs font-medium tabular-nums text-slate-700">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))
              }
              disabled={!pdfDoc || zoom >= 2}
              aria-label="Perbesar"
              className="rounded p-1 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-35"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            {zoom !== 1 && (
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Reset zoom"
                title="Reset zoom ke 100%"
                className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Canvas Preview Viewport */}
      <div
        ref={containerRef}
        className="relative flex min-h-[460px] max-h-[72vh] flex-1 items-start justify-center overflow-auto bg-slate-100 p-4 sm:p-6"
      >
        {(isPreparing || isLoadingDoc || isRenderingPage) && (bytes || isPreparing) && (
          <div className="pointer-events-none absolute right-4 top-4 z-10 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/95 px-3 py-1 text-xs font-medium text-slate-600 shadow-xs backdrop-blur-xs">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
            {isPreparing ? "Menyiapkan preview..." : "Memuat halaman..."}
          </div>
        )}

        {!bytes && !isPreparing ? (
          <div className="my-auto flex max-w-xs flex-col items-center py-12 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-slate-400 shadow-xs ring-1 ring-slate-200">
              <FileText className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-slate-700">{emptyTitle}</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              {emptyDescription}
            </p>
          </div>
        ) : renderError ? (
          <div className="my-auto rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
            {renderError}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3">
            {sourceInfo && (
              <span className="rounded-full bg-white px-3 py-1 text-[11px] font-medium text-indigo-700 shadow-xs ring-1 ring-slate-200 sm:hidden">
                #{sourceInfo.fileIndex + 1} {sourceInfo.fileName} (hal.{" "}
                {sourceInfo.filePage})
              </span>
            )}
            <canvas
              ref={canvasRef}
              className="rounded-md bg-white shadow-md ring-1 ring-slate-200/80"
            />
          </div>
        )}
      </div>
    </section>
  );
}
