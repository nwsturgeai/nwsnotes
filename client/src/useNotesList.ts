/*
 * The notes page's list (Specs/tabs.md, Specs/notes.md): what it lists (see useNoteListing.ts) from the tab, the filter
 * row and the search, changing those choices, and where the list is scrolled (or paged) to as they and the notes change.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { searchWordsOf, type Tab } from "@nwsnotes/shared";
import { useExtraFilters, useSideCollapsed } from "./extraFilters";
import { useNotebook } from "./notebookContext";
import type { NotesSearch, SideBySideView } from "./NotesPage";
import { LONG_FORM_COLLAPSED_ID, LONG_FORM_FILTER_ID, toggleLongFormTick } from "./parents";
import type { TagSelection } from "./TagPickers";
import { isPaged, type ListColumns } from "./useListColumns";
import { useNoteListing } from "./useNoteListing";

/** No filter-row choices (one object, so it stays the same between renders). */
const NO_EXTRA_SELECTION: TagSelection = {};

export interface NotesListInput {
  selectedTab: Tab | undefined;
  /** The tab, when it's a whiteboard shown as one. */
  whiteboardTab: Tab | undefined;
  /** Side-by-side tabs, when they're showing. */
  sideBySide: SideBySideView | undefined;
  /** The search, kept by the app (see NotesPage's props). */
  search: NotesSearch;
  onSearchChange: (search: NotesSearch) => void;
  /** The one-tab list, and its columns and pages. */
  listRef: RefObject<HTMLDivElement | null>;
  listColumns: ListColumns;
}

export function useNotesList({ selectedTab, whiteboardTab, sideBySide, search, onSearchChange, listRef, listColumns }: NotesListInput) {
  const { notes } = useNotebook();
  const { showPageOf, jumpTo } = listColumns;
  const sideBySideOn = sideBySide !== undefined;
  /** A whiteboard ignores Show in hierarchy and Sort by. */
  const listingTab = useMemo(
    () => (whiteboardTab ? { ...whiteboardTab, hierarchy: undefined, sortCategoryId: undefined } : selectedTab),
    [whiteboardTab, selectedTab],
  );
  const [savedExtraSelection, setExtraSelection] = useExtraFilters(selectedTab?.id);
  /** Side by side there's no filter row: its choices are kept for one-tab mode, but don't apply. */
  const extraSelection = sideBySide ? NO_EXTRA_SELECTION : savedExtraSelection;
  /** Side by side: each column's tab's collapsed notes (the same as its one-tab list's). */
  const [sideCollapsed, toggleSideCollapsed] = useSideCollapsed(sideBySide?.columns.map((column) => column.tab?.id) ?? []);

  // Hidden notes aren't changed, just not listed. Bin notes are hidden unless a filter ticks Bin.
  // Every tab ("All" included) lists the notes in the shared order, then any unordered ones in creation order.
  /** Search: on while the box is shown; its text narrows the list further. Kept across tabs, not remembered. */
  // Kept by the app, so a search by voice (on the Conversation page) shows here too.
  const { on: searchOn, text: searchText } = search;
  const setSearchText = (text: string) => onSearchChange({ on: true, text });
  const searchWords = useMemo(() => searchWordsOf(searchText), [searchText]);
  // Side by side there's no search: an open one is closed.
  useEffect(() => {
    if (!sideBySideOn) return;
    onSearchChange({ on: false, text: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only as side by side goes on or off; `onSearchChange` can be a fresh function each render.
  }, [sideBySideOn]);

  /** The time due dates are compared with, updated each minute so they turn bold, then red, by themselves
   * (and the Properties filter's due-date rules follow along). */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const listing = useNoteListing({
    selectedTab: listingTab,
    extraSelection,
    sideBySide,
    sideCollapsed,
    searchWords,
    now,
  });
  const { allFilters, noneFilters, properties, longFormTicks, collapsedIds, visibleNotes } = listing;

  /** Ticks or unticks a long note in the filter (ticking it ticks the notes under it too). */
  function tickLongForm(noteId: number, tick: boolean) {
    setExtraSelection({ ...extraSelection, [LONG_FORM_FILTER_ID]: toggleLongFormTick(notes, longFormTicks, noteId, tick) });
  }
  /** Ticks only this long note in the filter, unticking any others (the child-count pill). */
  function tickOnlyLongForm(noteId: number) {
    setExtraSelection({ ...extraSelection, [LONG_FORM_FILTER_ID]: [noteId] });
  }
  /** Hides the notes under this one in the list (a caret, or the Long filter's grey tick), or shows them again. */
  function toggleCollapsed(noteId: number) {
    // The note stays where it is in the window while the notes under it come and go (see the list's scrolling below).
    const list = listRef.current;
    const row = list?.querySelector(`[data-note-id="${noteId}"]`);
    if (list && row) collapseAnchor.current = { noteId, top: row.getBoundingClientRect().top - list.getBoundingClientRect().top };
    const next = new Set(collapsedIds);
    if (!next.delete(noteId)) next.add(noteId);
    setExtraSelection({ ...extraSelection, [LONG_FORM_COLLAPSED_ID]: [...next] });
  }

  function toggleSearch() {
    onSearchChange({ on: !searchOn, text: "" });
  }

  /** A note was just added at the top, so the list scrolls to the top instead of the bottom. */
  const scrollToTop = useRef(false);

  /** A note whose caret (or grey tick) was just used, and how far below the list's top it was then. */
  const collapseAnchor = useRef<{ noteId: number; top: number }>(undefined);

  /** What the list last showed (the tab, its filter row and the search) and how many notes. */
  const listShown = useRef<{ key: string; length: number }>(undefined);

  // Newest notes are at the bottom, so the list jumps to the bottom when the page opens, when a note
  // is added (here or elsewhere), and when the tab, the filter row or the search changes. When a note
  // just leaves the list (archived, moved to the bin, or changed elsewhere), it stays where it is: the
  // browser keeps the notes in view from moving (scroll anchoring).
  useLayoutEffect(() => {
    const key = JSON.stringify([selectedTab?.id ?? null, allFilters, noneFilters.map((none) => none.id), properties, longFormTicks, searchWords, sideBySideOn]);
    const before = listShown.current;
    listShown.current = { key, length: visibleNotes.length };
    const jump = !before || before.key !== key || visibleNotes.length > before.length;
    const list = listRef.current;
    const anchor = collapseAnchor.current;
    collapseAnchor.current = undefined;
    const anchorRow = anchor && list?.querySelector(`[data-note-id="${anchor.noteId}"]`);
    if (list && anchor && anchorRow) {
      // Expanding or collapsing a note's children: it's put back where it was in the window, not jumped to the bottom.
      // Paging sideways, its page shows.
      if (isPaged(list)) showPageOf(anchorRow);
      else list.scrollTop += anchorRow.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.top;
    } else if (list && jump) {
      // Paging sideways, the newest notes are on the last page (or, added at the top, the first).
      jumpTo(scrollToTop.current ? "start" : "end");
    }
    scrollToTop.current = false;
  }, [visibleNotes.length, selectedTab?.id, allFilters, noneFilters, properties, longFormTicks, searchWords, sideBySideOn, listRef, jumpTo, showPageOf]);

  return {
    ...listing,
    searchOn,
    searchText,
    setSearchText,
    toggleSearch,
    searchWords,
    now,
    extraSelection,
    setExtraSelection,
    sideCollapsed,
    toggleSideCollapsed,
    tickLongForm,
    tickOnlyLongForm,
    toggleCollapsed,
    scrollToTop,
  };
}
