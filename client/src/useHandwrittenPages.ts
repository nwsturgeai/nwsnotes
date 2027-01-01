/*
 * The pages of a long note's handwritten details: each one's canvas and image, turning them, and adding,
 * moving and deleting them. What's drawn is in HandwrittenPages.tsx, and the page menu in HandwritingTools.tsx.
 */
import { useRef, useState } from "react";
import { detailsPagesOf, MAX_DETAILS_PAGES, type Note } from "@nwsnotes/shared";
import { useEditorMenu } from "./editorMenu";
import type { StylusPadHandle } from "./StylusPad";

/** Why no more pages can be added. */
export const PAGE_LIMIT_HINT = `${MAX_DETAILS_PAGES} pages is the most a note can have`;

/** One page of handwritten details: a key for its canvas, and the saved image it starts from (if any). */
interface DetailsPage {
  key: number;
  image?: string;
}

let nextPageKey = 1;

/** A note's pages; always at least one. */
function pagesFor(note: Note | undefined): DetailsPage[] {
  const images = note ? detailsPagesOf(note) : [];
  return (images.length > 0 ? images : [""]).map((image) => ({ key: nextPageKey++, ...(image && { image }) }));
}

export interface HandwrittenPagesInput {
  /** The note as the editor opened on it. */
  note: Note | undefined;
  /** Something was written or rubbed out, or a page added, moved or deleted: to be saved like any other change. */
  onEdited: () => void;
  onNotice: (text: string) => void;
  setError: (error: string) => void;
}

export type HandwrittenPagesState = ReturnType<typeof useHandwrittenPages>;

export function useHandwrittenPages({ note, onEdited, onNotice, setError }: HandwrittenPagesInput) {
  /**
   * Handwritten details' pages. Each has its own canvas; they're all kept (stacked, only the current
   * one shown), so turning the page never redraws or moves what's written.
   */
  const [pages, setPages] = useState<DetailsPage[]>(() => pagesFor(note));
  const [pageIndex, setPageIndex] = useState(0);
  /** Each page's canvas, by its key. */
  const pads = useRef(new Map<number, StylusPadHandle>());
  /** Which pages' canvases have any ink (by key), for the export button. */
  const [inkedPages, setInkedPages] = useState<ReadonlySet<number>>(new Set());
  const padHasInk = pages.some((page) => inkedPages.has(page.key));
  /** Handwriting written or rubbed out, or a page added, moved or deleted: images aren't compared, so it stays changed. */
  const [inkChanged, setInkChanged] = useState(false);
  /** A page of handwriting couldn't be loaded: the note can't be changed here, so nothing of it is lost. */
  const [loadFailed, setLoadFailed] = useState(false);
  const menu = useEditorMenu();
  const [confirmingDeletePage, setConfirmingDeletePage] = useState(false);

  /** The pages as they are now, for saves that run from a timer. */
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  /** As many pages as handwritten details can have: no more can be added. */
  const atPageLimit = pages.length >= MAX_DETAILS_PAGES;

  /** Each page's canvas, in page order. */
  function pagePads(): (StylusPadHandle | undefined)[] {
    return pagesRef.current.map((page) => pads.current.get(page.key));
  }

  /** Pages (by key) already reported as having been kept rather than saved blank, so it's said only once. */
  const keptPages = useRef(new Set<number>());

  /**
   * A page's image to save. While its canvas is unchanged, the image it was saved with (even if it hasn't
   * finished loading); otherwise what's on the canvas. A page that had writing is never saved blank unless
   * it was erased or cleared: if that ever seems to happen, its writing is kept, and the user told.
   */
  function pageImage(page: DetailsPage, index: number): string {
    const pad = pads.current.get(page.key);
    if (!pad || !pad.changed()) return page.image ?? "";
    if (pad.hasInk()) return pad.toImage();
    if (page.image && !pad.erased()) {
      if (!keptPages.current.has(page.key)) {
        keptPages.current.add(page.key);
        onNotice(`Page ${index + 1} looked blank although it had writing, so its writing was kept.`);
      }
      return page.image;
    }
    return "";
  }

  /** Every page's image to save, in page order. */
  function pageImages(): string[] {
    return pagesRef.current.map(pageImage);
  }

  /** The current page's image, or "" when it's blank. */
  function currentPageImage(): string {
    return pageImage(pagesRef.current[pageIndex]!, pageIndex);
  }

  /** Shows a newer saved version of the note's pages in place of what's shown. */
  function showVersion(saved: Note) {
    const next = pagesFor(saved);
    setPages(next);
    pagesRef.current = next;
    setInkedPages(new Set());
    setPageIndex((index) => Math.min(index, next.length - 1));
  }

  /** Something was written or rubbed out, or the pages changed. */
  function edited() {
    setInkChanged(true);
    onEdited();
  }

  /** Whether a page's canvas (by its key) has any ink has changed. */
  function inkOnPage(key: number, inked: boolean) {
    setInkedPages((was) => {
      if (was.has(key) === inked) return was;
      const next = new Set(was);
      if (inked) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  /** A page's handwriting couldn't be loaded. */
  function pageLoadFailed(index: number) {
    setLoadFailed(true);
    setError(`Page ${index + 1}'s handwriting couldn't be loaded, so this note can't be changed here. Close it and open it again.`);
  }

  /** Turns to another page (the menu closes). */
  function goToPage(index: number) {
    menu.close();
    setPageIndex(Math.max(0, Math.min(pagesRef.current.length - 1, index)));
  }

  /** The next page; on the last page, adds one (unless there are already as many as there can be). */
  function goToNextPage() {
    if (pageIndex < pages.length - 1) goToPage(pageIndex + 1);
    else if (pages.length < MAX_DETAILS_PAGES) addPage();
  }

  /** Adds a blank page after the current one, and turns to it. Saved like any other change. */
  function addPage() {
    menu.close();
    if (pagesRef.current.length >= MAX_DETAILS_PAGES) return;
    const next = [...pagesRef.current];
    next.splice(pageIndex + 1, 0, { key: nextPageKey++ });
    pagesRef.current = next;
    setPages(next);
    setPageIndex(pageIndex + 1);
    edited();
  }

  /** Adds a blank page before the current one, and turns to it. Saved like any other change. */
  function addPageBefore() {
    menu.close();
    if (pagesRef.current.length >= MAX_DETAILS_PAGES) return;
    const next = [...pagesRef.current];
    next.splice(pageIndex, 0, { key: nextPageKey++ });
    pagesRef.current = next;
    setPages(next);
    // The new page is at this position now.
    setPageIndex(pageIndex);
    edited();
  }

  /** Swaps the current page with the next (`1`) or previous (`-1`) one; the view follows the page. */
  function movePage(step: 1 | -1) {
    menu.close();
    const other = pageIndex + step;
    if (other < 0 || other >= pagesRef.current.length) return;
    const next = [...pagesRef.current];
    [next[pageIndex], next[other]] = [next[other]!, next[pageIndex]!];
    pagesRef.current = next;
    setPages(next);
    setPageIndex(other);
    edited();
  }

  /**
   * Takes the current page out of this note (after it has been put elsewhere). The only page is replaced by a
   * blank one, as a note always has at least one page.
   */
  function takeOutPage() {
    const next =
      pagesRef.current.length <= 1 ? [{ key: nextPageKey++ }] : pagesRef.current.filter((_, index) => index !== pageIndex);
    pagesRef.current = next;
    setPages(next);
    setPageIndex(Math.min(pageIndex, next.length - 1));
  }

  /**
   * Deletes the current page, and shows the one before it (or the new first page).
   * Deleting the only page replaces it with a blank one, as a note always has at least one page.
   */
  function deletePage() {
    setConfirmingDeletePage(false);
    const next =
      pagesRef.current.length <= 1 ? [{ key: nextPageKey++ }] : pagesRef.current.filter((_, index) => index !== pageIndex);
    pagesRef.current = next;
    setPages(next);
    setPageIndex(Math.max(0, pageIndex - 1));
    edited();
  }

  return {
    pages,
    pageIndex,
    pads,
    padHasInk,
    inkChanged,
    loadFailed,
    atPageLimit,
    /** The page menu. */
    menu,
    confirmingDeletePage,
    setConfirmingDeletePage,
    pagePads,
    pageImages,
    currentPageImage,
    showVersion,
    edited,
    inkOnPage,
    pageLoadFailed,
    goToPage,
    goToNextPage,
    addPage,
    addPageBefore,
    movePage,
    takeOutPage,
    deletePage,
  };
}
