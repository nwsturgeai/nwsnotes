/* Moving a page of a long note's handwriting out of it, into a new note or onto the end of another one. */
import { useState, type RefObject } from "react";
import { detailsPagesOf, MAX_DETAILS_PAGES, type Note } from "@nwsnotes/shared";
import { dueOf, dueRequest } from "./DueDateDialog";
import { useNotebook } from "./notebookContext";
import { isWaiting, offlineApi } from "./offline";
import type { HandwrittenPagesState } from "./useHandwrittenPages";

export interface PageExtractionInput {
  pages: HandwrittenPagesState;
  /** Whether the editor is busy, as soon as that's set. */
  busyNow: RefObject<boolean>;
  setBusy: (busy: boolean) => void;
  setError: (error: string | undefined) => void;
  /** Deals with a refused or failed save, `what` being what didn't happen. */
  failed: (err: unknown, what: string) => void;
  /** Saves this note straight away, without the page. */
  saveNow: () => void;
  /** "Save and set parent": asks for the parent of the note just made. */
  onSetParent: (note: Note, tagIds: number[]) => void;
}

export type PageExtraction = ReturnType<typeof usePageExtraction>;

export function usePageExtraction({ pages, busyNow, setBusy, setError, failed, saveNow, onSetParent }: PageExtractionInput) {
  const { onNoteAdded, onNoteUpdated } = useNotebook();
  /** Moving the current page out of the note: asking for the new note's title, or which note to add it to. */
  const [extracting, setExtracting] = useState<"new" | "existing">();

  /**
   * Moves the current page into a new note with the given title and tags. The page only leaves
   * this note once the new note is saved.
   */
  async function extractToNewNote(titleText: string, tagIds: number[], thenSetParent = false) {
    setExtracting(undefined);
    if (busyNow.current) return;
    setBusy(true);
    try {
      const created = await offlineApi.addNote({
        titleText,
        tagIds,
        detailsImage: pages.currentPageImage(),
      });
      onNoteAdded(created);
      pages.takeOutPage();
      saveNow();
      setError(undefined);
      // "Save and set parent": the Parent pop-up for the note just made.
      if (thenSetParent) onSetParent(created, tagIds);
    } catch (err) {
      failed(err, "The page wasn't moved");
    } finally {
      setBusy(false);
    }
  }

  /**
   * Moves the current page to the end of another handwritten note. The page only leaves this note once the
   * other note is saved; if that note has changed since this editor got it, nothing is moved.
   */
  async function extractToNote(target: Note) {
    setExtracting(undefined);
    if (busyNow.current) return;
    const targetPages = detailsPagesOf(target);
    if (targetPages.length >= MAX_DETAILS_PAGES) {
      setError(`The page wasn't moved: that note already has ${MAX_DETAILS_PAGES} pages`);
      return;
    }
    setBusy(true);
    try {
      const [first = "", ...more] = [...targetPages, pages.currentPageImage()];
      const saved = await offlineApi.updateNote(
        target.id,
        {
          titleText: target.titleText ?? "",
          tagIds: target.tagIds,
          detailsImage: first,
          detailsMorePages: more,
          ...dueRequest(dueOf(target)),
        },
        isWaiting(target.id) ? undefined : target.lastModifiedDateTime,
      );
      onNoteUpdated(saved);
      pages.takeOutPage();
      saveNow();
      setError(undefined);
    } catch (err) {
      failed(err, "The page wasn't moved");
    } finally {
      setBusy(false);
    }
  }

  return { extracting, setExtracting, extractToNewNote, extractToNote };
}
