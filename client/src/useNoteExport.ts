/* Getting a long note out of the app: printing it, and exporting its handwriting as an image. */
import { detailsFromTextBox } from "@nwsnotes/shared";
import { usePrintView } from "./PrintView";
import type { HandwrittenPagesState } from "./useHandwrittenPages";

/** Space between the pages in an exported image, in canvas pixels, with a thin grey line across its middle. */
const EXPORT_PAGE_GAP = 32;

export interface NoteExportInput {
  kind: "text" | "image";
  noteId: number | undefined;
  title: string;
  /** Typed details, as the text box holds them. */
  detailsText: string;
  /** Handwritten details. */
  pages: HandwrittenPagesState;
  setError: (error: string) => void;
}

export function useNoteExport({ kind, noteId, title, detailsText, pages, setError }: NoteExportInput) {
  const printView = usePrintView();

  /** Prints the note's title and details (every handwritten page with writing, packed together). */
  function printNote() {
    if (kind === "text") printView.print({ title, text: detailsFromTextBox(detailsText), noteId });
    else
      printView.print({
        title,
        pages: pages.pagePads()
          .filter((pad) => pad?.hasInk())
          .map((pad) => pad!.toCanvas("#fff")),
      });
  }

  /**
   * The handwritten details as one PNG (the ink on white): each page with writing, cropped to its ink,
   * one under another (lined up on the left), with a thin grey line between pages. Blank pages are left out.
   */
  function joinedPages(): string | undefined {
    const parts = pages.pagePads()
      .filter((pad) => pad?.hasInk())
      .map((pad) => pad!.toCanvas("#fff"));
    if (parts.length === 0) return undefined;
    const joined = document.createElement("canvas");
    joined.width = Math.max(...parts.map((part) => part.width));
    joined.height = parts.reduce((total, part) => total + part.height, 0) + EXPORT_PAGE_GAP * (parts.length - 1);
    const context = joined.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, joined.width, joined.height);
    let top = 0;
    parts.forEach((part, index) => {
      if (index > 0) {
        context.fillStyle = "#ccc";
        context.fillRect(0, top - EXPORT_PAGE_GAP / 2 - 1, joined.width, 2);
      }
      context.drawImage(part, 0, top);
      top += part.height + EXPORT_PAGE_GAP;
    });
    return joined.toDataURL("image/png");
  }

  /**
   * Exports the handwritten details (every page) as a PNG: through the device's share sheet where the
   * browser can share files (Android), otherwise as a download.
   */
  function exportAsImage() {
    const dataUrl = joinedPages();
    if (!dataUrl) return;
    const file = new File([dataUrlToBlob(dataUrl)], exportFileName(title), { type: "image/png" });
    // Shared straight away (no waiting first), as sharing needs the tap that asked for it.
    if (navigator.canShare?.({ files: [file] })) {
      navigator.share({ files: [file] }).catch((err: unknown) => {
        // Closing the share sheet without choosing anything isn't an error.
        if (!(err instanceof DOMException && err.name === "AbortError")) setError(`The image couldn't be shared: ${err instanceof Error ? err.message : String(err)}`);
      });
      return;
    }
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = file.name;
    link.click();
  }

  return { printNote, exportAsImage, printView: printView.view };
}

/** A data URL's contents, as a Blob. */
function dataUrlToBlob(dataUrl: string): Blob {
  const [header, data] = dataUrl.split(",", 2) as [string, string];
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: header.slice(5).split(";")[0] });
}

/** An exported image's file name: the note's title and today's date, e.g. "Garden plan 2026-11-19.png". */
function exportFileName(title: string, now = new Date()): string {
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  // Characters that file names can't have (on Windows, the strictest), and control characters.
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, 80).trim();
  return `${safe ? `${safe} ` : ""}${date}.png`;
}
