"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Download,
  Eye,
  FilePlus2,
  FileText,
  GripVertical,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import {
  formatFileSize,
  inspectPdfFile,
  mergePdfFiles,
  sanitizeOutputFilename,
  type PdfFileItem,
} from "@/lib/pdf";
import { PdfPreviewer, type PageSourceInfo } from "@/components/PdfPreviewer";

export function PdfMergerApp() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [files, setFiles] = useState<PdfFileItem[]>([]);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [previewTab, setPreviewTab] = useState<"merged" | "file">("merged");
  const [outputName, setOutputName] = useState("dokumen-gabungan");

  const [mergedState, setMergedState] = useState<{
    key: string;
    bytes: Uint8Array;
  } | null>(null);
  const [isAddingFiles, setIsAddingFiles] = useState(false);
  const [isDraggingOverDropzone, setIsDraggingOverDropzone] = useState(false);
  const [draggedItemIndex, setDraggedItemIndex] = useState<number | null>(null);
  const [dragOverItemIndex, setDragOverItemIndex] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const totalPages = useMemo(
    () => files.reduce((acc, f) => acc + f.pageCount, 0),
    [files]
  );

  const filesKey = useMemo(
    () => files.map((f) => f.id).join("|"),
    [files]
  );

  const selectedFile = useMemo(
    () => files.find((f) => f.id === selectedFileId) ?? files[0] ?? null,
    [files, selectedFileId]
  );

  const mergedBytes = files.length > 0 ? mergedState?.bytes ?? null : null;
  const isMerging = files.length > 0 && mergedState?.key !== filesKey;

  // Keep merged preview synchronized with the current ordered file list.
  useEffect(() => {
    if (files.length === 0) return;

    let cancelled = false;
    const keySnapshot = filesKey;

    const timer = window.setTimeout(() => {
      mergePdfFiles(files)
        .then((result) => {
          if (!cancelled) {
            setMergedState({ key: keySnapshot, bytes: result });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setErrorMessage(
              "Terjadi kesalahan saat menggabungkan preview PDF. Pastikan semua file valid."
            );
          }
        });
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [files, filesKey]);

  const handleAddFiles = useCallback(async (incoming: FileList | File[]) => {
    const fileArray = Array.from(incoming);
    if (fileArray.length === 0) return;

    setErrorMessage(null);
    const pdfCandidates = fileArray.filter(
      (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
    );

    if (pdfCandidates.length === 0) {
      setErrorMessage("Hanya file berformat .pdf yang didukung.");
      return;
    }

    setIsAddingFiles(true);
    const loaded: PdfFileItem[] = [];
    const errors: string[] = [];

    for (const file of pdfCandidates) {
      try {
        const item = await inspectPdfFile(file);
        loaded.push(item);
      } catch (err) {
        errors.push(
          err instanceof Error
            ? err.message
            : `Gagal membaca file "${file.name}".`
        );
      }
    }

    if (loaded.length > 0) {
      setFiles((prev) => {
        const next = [...prev, ...loaded];
        return next;
      });
      setSelectedFileId((prev) => prev ?? loaded[0].id);
    }

    if (errors.length > 0) {
      setErrorMessage(errors.join(" "));
    } else if (pdfCandidates.length < fileArray.length) {
      setErrorMessage("Sebagian file diabaikan karena bukan format PDF.");
    }

    setIsAddingFiles(false);
  }, []);

  const moveFile = (fromIndex: number, toIndex: number) => {
    if (
      fromIndex === toIndex ||
      toIndex < 0 ||
      toIndex >= files.length ||
      fromIndex < 0 ||
      fromIndex >= files.length
    ) {
      return;
    }
    setFiles((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const removeFile = (id: string) => {
    setFiles((prev) => {
      const next = prev.filter((item) => item.id !== id);
      if (selectedFileId === id) {
        setSelectedFileId(next[0]?.id ?? null);
      }
      if (next.length === 0) {
        setPreviewTab("merged");
      }
      return next;
    });
  };

  const clearAllFiles = () => {
    setFiles([]);
    setSelectedFileId(null);
    setMergedState(null);
    setPreviewTab("merged");
    setErrorMessage(null);
  };

  const handleDownloadMerged = async () => {
    if (files.length < 2) return;
    setErrorMessage(null);

    try {
      const bytesToSave = mergedBytes ?? (await mergePdfFiles(files));
      const arrayBuffer = bytesToSave.buffer.slice(
        bytesToSave.byteOffset,
        bytesToSave.byteOffset + bytesToSave.byteLength
      ) as ArrayBuffer;
      const blob = new Blob([arrayBuffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = url;
      link.download = sanitizeOutputFilename(outputName);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setErrorMessage("Gagal mengunduh PDF gabungan.");
    }
  };

  const getPageSourceInfo = useCallback(
    (pageNumber: number): PageSourceInfo | null => {
      let running = 0;
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (pageNumber <= running + f.pageCount) {
          return {
            fileName: f.name,
            filePage: pageNumber - running,
            fileIndex: i,
          };
        }
        running += f.pageCount;
      }
      return null;
    },
    [files]
  );

  const previewBytes =
    previewTab === "merged" ? mergedBytes : selectedFile?.bytes ?? null;

  const previewTitle =
    previewTab === "merged"
      ? `${sanitizeOutputFilename(outputName)} (${totalPages} halaman)`
      : selectedFile
      ? `${selectedFile.name} (${selectedFile.pageCount} halaman)`
      : "Belum ada file";

  const previewDocKey =
    previewTab === "merged"
      ? `merged-${filesKey}`
      : `file-${selectedFile?.id ?? "none"}`;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Simple Top Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-900">
                Satuin PDF
              </h1>
              <p className="text-xs text-slate-500 sm:text-sm">
                Satukan beberapa file PDF, atur urutan, dan lihat preview langsung di browser.
              </p>
            </div>
          </div>

          {files.length > 0 && (
            <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-700">
              <span>{files.length} file</span>
              <span className="text-slate-300">•</span>
              <span>{totalPages} total halaman</span>
            </div>
          )}
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12 lg:px-8">
        {/* Left Panel: Upload, File List, Reorder, Merge */}
        <div className="flex flex-col gap-4 lg:col-span-5">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingOverDropzone(true);
            }}
            onDragLeave={() => setIsDraggingOverDropzone(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingOverDropzone(false);
              if (e.dataTransfer.files?.length) {
                void handleAddFiles(e.dataTransfer.files);
              }
            }}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`group flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-7 text-center transition-all ${
              isDraggingOverDropzone
                ? "border-indigo-500 bg-indigo-50/70"
                : "border-slate-300 bg-white hover:border-indigo-400 hover:bg-slate-50/80"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handleAddFiles(e.target.files);
                  e.target.value = "";
                }
              }}
            />
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 transition-transform group-hover:scale-105">
              {isAddingFiles ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Upload className="h-5 w-5" />
              )}
            </div>
            <p className="text-sm font-semibold text-slate-800">
              {isAddingFiles
                ? "Memproses file PDF..."
                : "Tarik & lepas file PDF di sini"}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              atau klik untuk memilih beberapa file sekaligus
            </p>
          </div>

          {/* Error Banner */}
          {errorMessage && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="flex-1 leading-relaxed">{errorMessage}</p>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="font-medium text-red-600 hover:text-red-800"
              >
                Tutup
              </button>
            </div>
          )}

          {/* File Queue */}
          <section className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-800">
                Urutan File PDF ({files.length})
              </h2>
              <div className="flex items-center gap-2">
                {files.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-50"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" />
                      Tambah
                    </button>
                    <button
                      type="button"
                      onClick={clearAllFiles}
                      className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-red-600"
                    >
                      Hapus Semua
                    </button>
                  </>
                )}
              </div>
            </div>

            {files.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-400">
                Belum ada file yang ditambahkan.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                {files.map((item, index) => {
                  const isPreviewingThisFile =
                    previewTab === "file" && selectedFile?.id === item.id;
                  const isDropTarget =
                    dragOverItemIndex === index && draggedItemIndex !== index;

                  return (
                    <li
                      key={item.id}
                      draggable
                      onDragStart={() => setDraggedItemIndex(index)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverItemIndex !== index) {
                          setDragOverItemIndex(index);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (draggedItemIndex !== null) {
                          moveFile(draggedItemIndex, index);
                        }
                        setDraggedItemIndex(null);
                        setDragOverItemIndex(null);
                      }}
                      onDragEnd={() => {
                        setDraggedItemIndex(null);
                        setDragOverItemIndex(null);
                      }}
                      className={`flex items-center gap-3 px-3 py-2.5 transition-colors ${
                        isPreviewingThisFile ? "bg-indigo-50/50" : "hover:bg-slate-50"
                      } ${isDropTarget ? "border-t-2 border-t-indigo-500" : ""}`}
                    >
                      <div
                        className="cursor-grab text-slate-300 hover:text-slate-500 active:cursor-grabbing"
                        title="Geser untuk mengubah urutan"
                      >
                        <GripVertical className="h-4 w-4" />
                      </div>

                      {/* Page 1 Thumbnail */}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFileId(item.id);
                          setPreviewTab("file");
                        }}
                        title="Klik untuk preview file ini"
                        className="relative h-14 w-10 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-100 shadow-2xs transition-transform hover:scale-105"
                      >
                        {item.thumbnailUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.thumbnailUrl}
                            alt={`Preview ${item.name}`}
                            className="h-full w-full object-cover object-top"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-slate-400">
                            <FileText className="h-4 w-4" />
                          </div>
                        )}
                        <span className="absolute left-0.5 top-0.5 rounded bg-slate-900/75 px-1 text-[10px] font-semibold text-white">
                          {index + 1}
                        </span>
                      </button>

                      {/* File Metadata */}
                      <div className="min-w-0 flex-1">
                        <p
                          className="truncate text-sm font-medium text-slate-800"
                          title={item.name}
                        >
                          {item.name}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {item.pageCount} halaman • {formatFileSize(item.size)}
                        </p>
                      </div>

                      {/* Item Controls */}
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFileId(item.id);
                            setPreviewTab("file");
                          }}
                          title="Preview file ini"
                          aria-label={`Preview ${item.name}`}
                          className={`rounded-lg p-1.5 transition-colors ${
                            isPreviewingThisFile
                              ? "bg-indigo-100 text-indigo-700"
                              : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          }`}
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => moveFile(index, index - 1)}
                          title="Naikkan urutan"
                          aria-label={`Naikkan ${item.name}`}
                          className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30 disabled:hover:bg-transparent"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={index === files.length - 1}
                          onClick={() => moveFile(index, index + 1)}
                          title="Turunkan urutan"
                          aria-label={`Turunkan ${item.name}`}
                          className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30 disabled:hover:bg-transparent"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFile(item.id)}
                          title="Hapus file"
                          aria-label={`Hapus ${item.name}`}
                          className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Output Name & Primary Download Action */}
            <div className="border-t border-slate-100 bg-slate-50/70 p-4 rounded-b-2xl">
              <label
                htmlFor="output-filename"
                className="block text-xs font-medium text-slate-600"
              >
                Nama file hasil gabungan
              </label>
              <div className="mt-1.5 flex items-center rounded-xl border border-slate-200 bg-white px-3 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-100">
                <input
                  id="output-filename"
                  type="text"
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  placeholder="dokumen-gabungan"
                  className="w-full py-2 text-sm text-slate-800 outline-none placeholder:text-slate-400"
                />
                <span className="text-xs font-medium text-slate-400">.pdf</span>
              </div>

              <button
                type="button"
                onClick={handleDownloadMerged}
                disabled={files.length < 2 || isMerging}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {isMerging ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Menyatukan PDF...
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" />
                    Gabungkan & Unduh PDF
                  </>
                )}
              </button>

              {files.length === 1 && (
                <p className="mt-2 text-center text-xs text-slate-500">
                  Tambahkan minimal 1 file PDF lagi untuk digabungkan.
                </p>
              )}
            </div>
          </section>
        </div>

        {/* Right Panel: Live PDF Preview */}
        <div className="lg:col-span-7">
          <div className="lg:sticky lg:top-6">
            <PdfPreviewer
              bytes={previewBytes}
              documentKey={previewDocKey}
              title={previewTitle}
              emptyTitle="Preview PDF akan tampil di sini"
              emptyDescription="Unggah file PDF di sebelah kiri untuk melihat preview tiap file maupun preview hasil gabungan secara langsung."
              isPreparing={previewTab === "merged" && isMerging && files.length > 0}
              onDownload={handleDownloadMerged}
              downloadDisabled={files.length < 2 || isMerging}
              getPageSourceInfo={getPageSourceInfo}
              activeTab={previewTab}
              onTabChange={setPreviewTab}
              hasFiles={files.length > 0}
              hasSelectedFile={Boolean(selectedFile)}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
