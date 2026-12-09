"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import styles from "./pdf-viewer.module.scss";
import { AnnotationColor, PdfAnnotation, usePdfStore } from "../store/pdf";
import { showToast } from "./ui-lib";
import { downloadAs } from "../utils";
import clsx from "clsx";

interface PdfSidePanelProps {
  onClose: () => void;
  onQuoteToChat: (markdownQuote: string) => void;
  onAskInChat: (promptText: string) => void;
}

export function PdfSidePanel({
  onClose,
  onQuoteToChat,
  onAskInChat,
}: PdfSidePanelProps) {
  const pdfStore = usePdfStore();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [docName, setDocName] = useState<string>("");
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [numPages, setNumPages] = useState<number>(0);
  const [zoom, setZoom] = useState<number>(1.15);
  const [pageText, setPageText] = useState<string>("");
  const [selectedSnippet, setSelectedSnippet] = useState<string>("");
  const [noteInput, setNoteInput] = useState<string>("");
  const [color, setColor] = useState<AnnotationColor>("yellow");
  const [bottomTab, setBottomTab] = useState<"text" | "annotations">("text");
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [dragging, setDragging] = useState(false);

  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const loadingTaskRef = useRef<PDFDocumentLoadingTask | null>(null);

  const docAnnotations = pdfStore.annotations.filter(
    (a) => a.docName === docName,
  );

  const releaseActivePdf = useCallback(async () => {
    if (pdfDocRef.current) {
      await pdfDocRef.current.cleanup(false).catch(() => {});
      pdfDocRef.current = null;
    }
    if (loadingTaskRef.current) {
      await loadingTaskRef.current.destroy().catch(() => {});
      loadingTaskRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      // Release PDF.js document, worker buffers, and canvas bitmap on unmount
      void releaseActivePdf();
      if (canvasRef.current) {
        canvasRef.current.width = 0;
        canvasRef.current.height = 0;
      }
    };
  }, [releaseActivePdf]);

  const loadPdfBuffer = useCallback(
    async (buffer: ArrayBuffer, name: string) => {
      setLoadingDoc(true);
      try {
        await releaseActivePdf();
        setPdfDoc(null);
        const pdfjsLib = await import("pdfjs-dist");
        pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const loadingTask = pdfjsLib.getDocument({ data: buffer });
        loadingTaskRef.current = loadingTask;
        const doc = await loadingTask.promise;
        pdfDocRef.current = doc;
        setPdfDoc(doc);
        setDocName(name);
        setNumPages(doc.numPages);
        setPageNumber(1);
        setSelectedSnippet("");
        showToast(`Loaded "${name}" (${doc.numPages} pages)`);
      } catch (err) {
        console.error("[PDF Viewer] failed to load PDF", err);
        showToast(
          err instanceof Error ? err.message : "Failed to load PDF file",
        );
      } finally {
        setLoadingDoc(false);
      }
    },
    [releaseActivePdf],
  );

  const handleFile = useCallback(
    async (file: File | undefined | null) => {
      if (!file) return;
      if (
        !file.name.toLowerCase().endsWith(".pdf") &&
        file.type !== "application/pdf"
      ) {
        showToast("Please select a valid .pdf file");
        return;
      }
      const buf = await file.arrayBuffer();
      await loadPdfBuffer(buf, file.name);
    },
    [loadPdfBuffer],
  );

  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null =
      null;

    (async () => {
      let page: Awaited<ReturnType<PDFDocumentProxy["getPage"]>> | null = null;
      try {
        page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale: zoom });
        const canvas = canvasRef.current;
        if (canvas) {
          const context = canvas.getContext("2d");
          const dpr = window.devicePixelRatio || 1;
          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;

          if (context) {
            context.setTransform(dpr, 0, 0, dpr, 0, 0);
            renderTask = page.render({
              canvas,
              canvasContext: context,
              viewport,
            });
            await renderTask.promise;
          }
        }

        const textContent = await page.getTextContent();
        if (cancelled) return;
        const lines: string[] = [];
        let lastY: number | null = null;
        for (const item of textContent.items) {
          if ("str" in item) {
            const y = Array.isArray(item.transform) ? item.transform[5] : null;
            if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
              lines.push("\n");
            } else if (
              lines.length > 0 &&
              !lines[lines.length - 1].endsWith("\n")
            ) {
              lines.push(" ");
            }
            lines.push(item.str);
            lastY = y;
          }
        }
        setPageText(lines.join("").replace(/ +/g, " ").trim());
      } catch (err: any) {
        if (err?.name !== "RenderingCancelledException") {
          console.error("[PDF Viewer] render error", err);
        }
      } finally {
        try {
          page?.cleanup();
        } catch {
          // Ignore page cleanup errors
        }
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // Ignore cancellation
      }
    };
  }, [pdfDoc, pageNumber, zoom]);

  const captureWindowSelection = () => {
    const sel = window.getSelection()?.toString().trim();
    if (sel) {
      setSelectedSnippet(sel);
    }
  };

  const formatQuoteMarkdown = (quote: string, page: number, note?: string) => {
    const quotedLines = quote
      .split("\n")
      .map((l) => `> ${l}`)
      .join("\n");
    const header = `> **[PDF: ${docName || "Document"} — Page ${page}]**`;
    const noteLine = note?.trim() ? `\n\nAnnotation note: ${note.trim()}` : "";
    return `${header}\n${quotedLines}${noteLine}`;
  };

  const getActiveSnippet = () => {
    const sel = window.getSelection()?.toString().trim();
    if (sel) return sel;
    if (selectedSnippet.trim()) return selectedSnippet.trim();
    return pageText.slice(0, 1200).trim();
  };

  const handleSaveHighlight = () => {
    const snippet = getActiveSnippet();
    if (!snippet) {
      showToast("Select text or load a PDF page with text first");
      return;
    }
    pdfStore.addAnnotation({
      docName,
      page: pageNumber,
      quote: snippet,
      note: noteInput.trim(),
      color,
    });
    setNoteInput("");
    setSelectedSnippet("");
    setBottomTab("annotations");
    showToast(`Saved highlight on page ${pageNumber}`);
  };

  const handleQuoteSelection = () => {
    const snippet = getActiveSnippet();
    if (!snippet) {
      showToast("No text available on this page");
      return;
    }
    onQuoteToChat(formatQuoteMarkdown(snippet, pageNumber, noteInput));
    showToast("Quoted snippet into chat input");
  };

  const handleAskAboutPage = () => {
    const snippet = getActiveSnippet();
    if (!snippet) {
      showToast("No text available on this page");
      return;
    }
    onAskInChat(
      `${formatQuoteMarkdown(
        snippet,
        pageNumber,
        noteInput,
      )}\n\nPlease explain and summarize this excerpt.`,
    );
  };

  const exportAnnotationsMarkdown = () => {
    if (docAnnotations.length === 0) {
      showToast("No annotations to export");
      return;
    }
    const md = [
      `# PDF Annotations: ${docName}`,
      "",
      ...docAnnotations.map(
        (a) =>
          `## Page ${a.page} (${a.color})\n> ${a.quote.replace(
            /\n/g,
            "\n> ",
          )}\n${a.note ? `\n**Note:** ${a.note}\n` : ""}`,
      ),
    ].join("\n");
    downloadAs(md, `${docName.replace(/\.pdf$/i, "")}-annotations.md`);
  };

  return (
    <div className={styles["pdf-pane"]}>
      <div className={styles["pdf-header"]}>
        <div className={styles["pdf-title-wrap"]}>
          <div className={styles["pdf-title"]}>
            {docName || "PDF Annotation Workspace"}
          </div>
          <div className={styles["pdf-subtitle"]}>
            {pdfDoc
              ? `Page ${pageNumber} of ${numPages} • ${docAnnotations.length} highlight(s)`
              : "Side-by-side PDF reader & chat quote tool"}
          </div>
        </div>
        <div className={styles["pdf-controls"]}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            style={{ display: "none" }}
            onChange={(e) => {
              handleFile(e.target.files?.[0]);
              e.currentTarget.value = "";
            }}
          />
          <button
            type="button"
            className={styles["pdf-btn"]}
            onClick={() => fileInputRef.current?.click()}
          >
            {pdfDoc ? "Open PDF" : "Choose PDF"}
          </button>
          {docAnnotations.length > 0 && (
            <button
              type="button"
              className={styles["pdf-btn"]}
              onClick={exportAnnotationsMarkdown}
            >
              Export MD
            </button>
          )}
          <button type="button" className={styles["pdf-btn"]} onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      {pdfDoc && (
        <div className={styles["pdf-toolbar"]}>
          <div className={styles["pdf-controls"]}>
            <button
              type="button"
              className={styles["pdf-btn"]}
              disabled={pageNumber <= 1}
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            >
              Prev
            </button>
            <span>
              Page{" "}
              <input
                type="number"
                className={styles["pdf-page-input"]}
                min={1}
                max={numPages}
                value={pageNumber}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  if (!Number.isNaN(val)) {
                    setPageNumber(Math.min(numPages, Math.max(1, val)));
                  }
                }}
              />{" "}
              / {numPages}
            </span>
            <button
              type="button"
              className={styles["pdf-btn"]}
              disabled={pageNumber >= numPages}
              onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
            >
              Next
            </button>
          </div>

          <div className={styles["pdf-controls"]}>
            <button
              type="button"
              className={styles["pdf-btn"]}
              onClick={() =>
                setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))
              }
            >
              -
            </button>
            <span>{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className={styles["pdf-btn"]}
              onClick={() =>
                setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))
              }
            >
              +
            </button>
            <button
              type="button"
              className={clsx(styles["pdf-btn"], styles.primary)}
              onClick={handleQuoteSelection}
            >
              Quote to Chat
            </button>
            <button
              type="button"
              className={styles["pdf-btn"]}
              onClick={handleAskAboutPage}
            >
              Ask AI
            </button>
          </div>
        </div>
      )}

      <div className={styles["pdf-body"]}>
        {!pdfDoc ? (
          <div
            className={clsx(styles["pdf-dropzone"], {
              [styles.dragging]: dragging,
            })}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFile(e.dataTransfer.files?.[0]);
            }}
          >
            <strong>
              {loadingDoc
                ? "Loading PDF..."
                : "Drop a PDF file here or click to open"}
            </strong>
            <span style={{ fontSize: 12, opacity: 0.75 }}>
              Render pages locally, save color-coded annotations, and quote
              snippets directly into your NcoDer chat.
            </span>
          </div>
        ) : (
          <>
            <div className={styles["pdf-canvas-wrap"]}>
              <div className={styles["pdf-canvas-container"]}>
                <canvas ref={canvasRef} />
              </div>
            </div>

            <div className={styles["pdf-bottom-tabs"]}>
              <div className={styles["pdf-tab-bar"]}>
                <div className={styles["pdf-tab-buttons"]}>
                  <button
                    type="button"
                    className={clsx(styles["pdf-tab"], {
                      [styles.active]: bottomTab === "text",
                    })}
                    onClick={() => setBottomTab("text")}
                  >
                    Page Text & Highlight
                  </button>
                  <button
                    type="button"
                    className={clsx(styles["pdf-tab"], {
                      [styles.active]: bottomTab === "annotations",
                    })}
                    onClick={() => setBottomTab("annotations")}
                  >
                    Annotations ({docAnnotations.length})
                  </button>
                </div>
              </div>

              <div className={styles["pdf-tab-content"]}>
                <div className={styles["pdf-annotator-bar"]}>
                  {(["yellow", "blue", "green"] as AnnotationColor[]).map(
                    (c) => (
                      <button
                        type="button"
                        key={c}
                        aria-label={`Highlight ${c}`}
                        className={clsx(styles["color-dot"], styles[c], {
                          [styles.selected]: color === c,
                        })}
                        onClick={() => setColor(c)}
                      />
                    ),
                  )}
                  <input
                    type="text"
                    placeholder="Add annotation note (select text below first)..."
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className={clsx(styles["pdf-btn"], styles.primary)}
                    onClick={handleSaveHighlight}
                  >
                    Save Highlight
                  </button>
                </div>

                {bottomTab === "text" ? (
                  <div
                    className={styles["pdf-text-select"]}
                    onMouseUp={captureWindowSelection}
                    onKeyUp={captureWindowSelection}
                  >
                    {pageText || "No selectable text layer found on this page."}
                  </div>
                ) : (
                  <div className={styles["annotation-list"]}>
                    {docAnnotations.length === 0 && (
                      <div style={{ opacity: 0.7 }}>
                        Select text in &ldquo;Page Text &amp; Highlight&rdquo;
                        and click &ldquo;Save Highlight&rdquo; to annotate this
                        PDF.
                      </div>
                    )}
                    {docAnnotations.map((ann: PdfAnnotation) => (
                      <div
                        key={ann.id}
                        className={clsx(
                          styles["annotation-card"],
                          styles[ann.color],
                        )}
                      >
                        <div className={styles["annotation-quote"]}>
                          &ldquo;{ann.quote}&rdquo;
                        </div>
                        {ann.note && (
                          <div className={styles["annotation-note"]}>
                            Note: {ann.note}
                          </div>
                        )}
                        <div className={styles["annotation-actions"]}>
                          <button
                            type="button"
                            className={styles["pdf-btn"]}
                            onClick={() => setPageNumber(ann.page)}
                          >
                            Go to p.{ann.page}
                          </button>
                          <button
                            type="button"
                            className={clsx(styles["pdf-btn"], styles.primary)}
                            onClick={() => {
                              onQuoteToChat(
                                formatQuoteMarkdown(
                                  ann.quote,
                                  ann.page,
                                  ann.note,
                                ),
                              );
                              showToast("Annotation quoted into chat");
                            }}
                          >
                            Quote in Chat
                          </button>
                          <button
                            type="button"
                            className={styles["pdf-btn"]}
                            onClick={() => {
                              onAskInChat(
                                `${formatQuoteMarkdown(
                                  ann.quote,
                                  ann.page,
                                  ann.note,
                                )}\n\nPlease analyze this highlighted passage.`,
                              );
                            }}
                          >
                            Ask AI
                          </button>
                          <button
                            type="button"
                            className={styles["pdf-btn"]}
                            onClick={() => pdfStore.removeAnnotation(ann.id)}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
