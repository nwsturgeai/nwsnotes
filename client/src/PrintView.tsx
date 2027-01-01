import { createPortal, flushSync } from "react-dom";
import { useState, type ReactNode } from "react";
import { FormattedText } from "./FormattedText";
import { INK_SCALE } from "./StylusPad";
import "./PrintView.css";

/** What's printed of a long note: its title, then its typed details (as saved; `noteId` for its pasted images) or its handwritten pages. */
export type PrintContent = { title: string } & ({ text: string; noteId?: number } | { pages: HTMLCanvasElement[] });

/**
 * Printing a long note. `print` shows only the note (title and details, without the editor around it)
 * to the browser's print dialog: a print-only copy of it, placed straight in the page's body, which
 * the print styles show in place of everything else (see .print-view in PrintView.css). It's there only
 * while printing.
 */
export function usePrintView(): { print: (content: PrintContent) => void; view: ReactNode } {
  const [content, setContent] = useState<PrintContent>();

  function print(next: PrintContent) {
    // Shown at once, so it's in the page when the print dialog takes its copy.
    flushSync(() => setContent(next));
    const done = () => {
      window.removeEventListener("afterprint", done);
      setContent(undefined);
    };
    window.addEventListener("afterprint", done);
    window.print();
  }

  return { print, view: content && createPortal(<PrintView content={content} />, document.body) };
}

function PrintView({ content }: { content: PrintContent }) {
  return (
    <div className="print-view" data-testid="print-view">
      <h1 className="print-title">{content.title}</h1>
      {"text" in content ? (
        <div className="print-details">
          <FormattedText text={content.text} details noteId={content.noteId} />
        </div>
      ) : (
        <div
          className="print-pages"
          ref={(holder) => {
            if (!holder) return;
            // The handwriting at the size it's written, packed one page under another.
            for (const page of content.pages) page.style.width = `${page.width / INK_SCALE}px`;
            holder.replaceChildren(...content.pages);
          }}
        />
      )}
    </div>
  );
}
