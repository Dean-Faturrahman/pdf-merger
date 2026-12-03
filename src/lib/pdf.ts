import { PDFDocument } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";

export interface PdfFileItem {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
  thumbnailUrl: string | null;
}

let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;

export async function getPdfJs() {
  if (typeof window === "undefined") {
    throw new Error("PDF.js hanya dapat dijalankan di browser.");
  }

  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      return pdfjs;
    });
  }

  return pdfjsPromise;
}

export async function openPdfDocument(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const pdfjs = await getPdfJs();
  // Copy bytes so PDF.js worker transfer does not detach the caller's Uint8Array.
  const loadingTask = pdfjs.getDocument({ data: bytes.slice() });
  return loadingTask.promise;
}

export async function renderThumbnailDataUrl(
  pdfDoc: PDFDocumentProxy,
  maxWidth = 140
): Promise<string | null> {
  if (pdfDoc.numPages < 1) return null;

  const page = await pdfDoc.getPage(1);
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = maxWidth / baseViewport.width;
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  await page.render({
    canvas,
    viewport,
  }).promise;

  page.cleanup();
  return canvas.toDataURL("image/png");
}

export async function inspectPdfFile(file: File): Promise<PdfFileItem> {
  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  try {
    await PDFDocument.load(bytes);
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    if (msg.includes("encrypt")) {
      throw new Error(
        `File "${file.name}" dilindungi password / terenkripsi sehingga tidak dapat digabungkan.`
      );
    }
    throw new Error(`File "${file.name}" bukan PDF yang valid atau rusak.`);
  }

  let pdfDoc: PDFDocumentProxy | null = null;
  try {
    pdfDoc = await openPdfDocument(bytes);
    const pageCount = pdfDoc.numPages;
    const thumbnailUrl = await renderThumbnailDataUrl(pdfDoc);

    return {
      id: `${file.name}-${file.size}-${crypto.randomUUID()}`,
      name: file.name,
      size: file.size,
      pageCount,
      bytes,
      thumbnailUrl,
    };
  } finally {
    if (pdfDoc) {
      await pdfDoc.destroy();
    }
  }
}

export async function mergePdfFiles(items: PdfFileItem[]): Promise<Uint8Array> {
  const mergedPdf = await PDFDocument.create();

  for (const item of items) {
    const sourcePdf = await PDFDocument.load(item.bytes);
    const pageIndices = sourcePdf.getPageIndices();
    const copiedPages = await mergedPdf.copyPages(sourcePdf, pageIndices);
    for (const page of copiedPages) {
      mergedPdf.addPage(page);
    }
  }

  return mergedPdf.save();
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function sanitizeOutputFilename(name: string): string {
  const trimmed = name.trim() || "dokumen-gabungan";
  const withoutInvalid = trimmed.replace(/[<>:"/\\|?*]+/g, "-");
  return withoutInvalid.toLowerCase().endsWith(".pdf")
    ? withoutInvalid
    : `${withoutInvalid}.pdf`;
}
