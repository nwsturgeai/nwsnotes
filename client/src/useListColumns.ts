/*
 * The notes page's one-tab list in columns (the Columns setting): how many fit its width, and filling
 * them top to bottom, one after another. When there are more notes than the columns hold, the rest go
 * on to further pages of columns off to the right, and the list pages sideways (Specs/notes.md).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { columnCount, useZoom, type ColumnsChoice } from "./stylusMode";

/** How long (ms) the wheel must be still before another turn of it moves another page. */
const WHEEL_GESTURE_GAP = 200;

/** The longest (ms) a slide to another page is waited for, should the browser never say it has stopped. */
const SLIDE_LONGEST = 1500;

/** Paging sideways: how many pages there are and which one shows (counted from 0). */
export interface ListPages {
  count: number;
  current: number;
}

/** The notes in the list, without the one being dragged (it floats above the list, so it isn't in a column). */
function rowsOf(ul: HTMLUListElement): HTMLElement[] {
  return [...ul.children].filter((li): li is HTMLElement => li instanceof HTMLElement && !li.classList.contains("dragging"));
}

/** Whether the list is paging sideways (set on the list itself by `fitColumns`). */
export function isPaged(list: HTMLElement): boolean {
  return list.hasAttribute("data-paged");
}

/** How far apart (px) the pages are: the list's width and the 1px gap between the last column of one page and the first of the next. */
function pageStride(list: HTMLElement): number {
  return list.clientWidth + 1;
}

/** Which page an element in the paging list is on (counted from 0). */
function pageOf(list: HTMLElement, element: Element): number {
  const left = element.getBoundingClientRect().left - list.getBoundingClientRect().left + list.scrollLeft;
  // A note starts at its column's left edge, so it's on the page that edge is in (rounded, for fractional columns).
  return Math.max(0, Math.floor((left + 2) / pageStride(list)));
}

/**
 * The page sliding to, while the list slides to another page (`slideTo`), or undefined. Meanwhile the list
 * doesn't snap to page starts: a browser re-snapping part way (to the page the slide started from, when the
 * columns are laid out again or a stray scroll comes in) would pull the list back to where it was.
 */
function slideTarget(list: HTMLElement): number | undefined {
  const target = list.dataset.slideTo;
  return target === undefined ? undefined : Number(target);
}

/** Stops treating the list as sliding to another page: it snaps to page starts again. */
function endSlide(list: HTMLElement) {
  delete list.dataset.slideTo;
}

/** The page showing: the one it's sliding to, or else the nearest page start to where the list is scrolled to. */
function currentPage(list: HTMLElement): number {
  if (!isPaged(list)) return 0;
  return slideTarget(list) ?? Math.round(list.scrollLeft / pageStride(list));
}

/**
 * `listRef`: the scrolling list. `listShown`: whether it's there (not side by side); it's a new element
 * each time it comes back. Returns how many columns there are, the ref for the list's <ul>, `fitColumns`,
 * to run again when what's in the columns changes size (a handwritten note's picture loading), and, for
 * paging sideways, the pages and ways to move between them.
 */
export type ListColumns = ReturnType<typeof useListColumns>;

export function useListColumns(listRef: RefObject<HTMLDivElement | null>, columns: ColumnsChoice, listShown: boolean) {
  /** The note list's width, for how many columns fit (worked out again whenever it changes). */
  const [listWidth, setListWidth] = useState(0);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observer = new ResizeObserver(() => {
      setListWidth(list.clientWidth);
      setListHeight(list.clientHeight);
    });
    observer.observe(list);
    return () => observer.disconnect();
    // Side by side, the one-tab list isn't there; it's a new one when it comes back.
  }, [listRef, listShown]);
  /**
   * The note list's visible height: with several columns, each is filled to this before the next one starts.
   * Only set, never read: a new height re-renders the page, and so fits the columns again (below).
   */
  const [, setListHeight] = useState(0);
  const [zoom] = useZoom();
  const columnTotal = columnCount(columns, listWidth, zoom / 100);
  const columnsRef = useRef<HTMLUListElement>(null);
  /** Paging sideways: how many pages, and which one shows (one page when the list doesn't page). */
  const [pageCount, setPageCount] = useState(1);
  const [page, setPage] = useState(0);
  /**
   * Whether the list was last scrolled right to its end (where the newest notes are), and which page it was on:
   * noted as it scrolls, as by the time the columns are fitted again, the browser may already have moved it.
   */
  const position = useRef({ atEnd: false, page: 0 });
  const notePosition = useCallback((list: HTMLElement) => {
    const target = slideTarget(list);
    const atEnd = isPaged(list)
      ? target !== undefined
        ? target >= (Number(list.style.getPropertyValue("--pages")) || 1) - 1
        : list.scrollLeft >= list.scrollWidth - list.clientWidth - 2
      : list.scrollHeight > list.clientHeight + 1 && list.scrollTop >= list.scrollHeight - list.clientHeight - 2;
    position.current = { atEnd, page: currentPage(list) };
  }, []);

  /**
   * With several columns, the first is filled down to the bottom of the list before notes go on into the next.
   * Once every column is full, the rest go on to more pages of columns to the right, and the list pages sideways.
   * If a note is taller than the list, it couldn't fit in a column on a page, so the columns are balanced instead
   * and the list scrolls up and down.
   */
  const fitColumns = useCallback(() => {
    const ul = columnsRef.current;
    const list = listRef.current;
    if (!ul || !list) return;
    const wasPaged = isPaged(list);
    // Trying the list's height below briefly leaves nothing to scroll, so the browser would jump the list to the
    // top (e.g. on the once-a-minute re-render for due dates): where it was scrolled to is put back afterwards.
    const scroll = list.scrollTop;
    // Scrolled right to the end (where the newest notes are, e.g. when the page opens), the list stays at the end.
    // Otherwise the first note showing stays in view: paging, the page with it on shows.
    const { atEnd } = position.current;
    const pageBefore = wasPaged ? position.current.page : 0;
    const listTop = list.getBoundingClientRect().top;
    const anchor = wasPaged
      ? rowsOf(ul).find((li) => pageOf(list, li) === pageBefore)
      : rowsOf(ul).find((li) => li.getBoundingClientRect().bottom > listTop + 1);
    let paged = false;
    if (columnTotal <= 1) {
      ul.style.height = "";
      ul.style.columnFill = "";
    } else {
      ul.style.columnFill = "auto";
      ul.style.height = `${list.clientHeight}px`;
      // A note too tall for a column is split across two (it has a box in each).
      const tooTall = rowsOf(ul).some((li) => li.getClientRects().length > 1 || li.offsetHeight > list.clientHeight);
      if (tooTall) {
        ul.style.height = "";
        ul.style.columnFill = "balance";
      } else {
        // More notes than the columns hold at that height spill out to the side, into more pages.
        paged = ul.scrollWidth > ul.clientWidth + 1;
      }
    }
    list.toggleAttribute("data-paged", paged);
    const rows = rowsOf(ul);
    let pages = 1;
    for (const li of ul.children) li.toggleAttribute("data-page-start", false);
    if (paged) {
      // Each page's first note is where the list stops when paging (scroll snapping).
      const pageOfRow = rows.map((li) => pageOf(list, li));
      pages = Math.max(...pageOfRow) + 1;
      pageOfRow.forEach((p, i) => {
        if (i === 0 || p !== pageOfRow[i - 1]) rows[i]!.toggleAttribute("data-page-start", true);
      });
      // Room for the whole of the last page, so it can be scrolled to even with only one column of notes.
      list.style.setProperty("--pages", String(pages));
      // (Setting where the list is scrolled to, even to where it is, would stop a slide to another page part way.)
      if (list.scrollTop !== 0) list.scrollTop = 0;
      const target = atEnd ? pages - 1 : anchor?.isConnected ? pageOf(list, anchor) : Math.min(pageBefore, pages - 1);
      if (target !== pageBefore || !wasPaged) {
        endSlide(list);
        list.scrollLeft = target * pageStride(list);
      }
    } else {
      endSlide(list);
      list.style.removeProperty("--pages");
      if (list.scrollLeft !== 0) list.scrollLeft = 0;
      if (wasPaged && atEnd) list.scrollTop = list.scrollHeight;
      else if (wasPaged && anchor?.isConnected) {
        // No longer paging (a note too tall for a page): the note that started the page shows at the top.
        list.scrollTop += anchor.getBoundingClientRect().top - list.getBoundingClientRect().top;
      } else if (list.scrollTop !== scroll) list.scrollTop = scroll;
    }
    setPageCount(pages);
    setPage(currentPage(list));
    notePosition(list);
    // The browser only draws the line between columns where there are notes on both sides, so when the columns
    // to the right are empty, the notes in the last column with any get a line down their own right-hand edge.
    const lefts = rows.map((li) => Math.round(li.getBoundingClientRect().left + list.scrollLeft));
    const lastLeft = Math.max(...lefts);
    const emptyColumns = columnTotal > 1 && new Set(lefts).size % columnTotal !== 0;
    for (const li of ul.children) li.toggleAttribute("data-last-column", false);
    rows.forEach((li, i) => li.toggleAttribute("data-last-column", emptyColumns && lefts[i] === lastLeft));
  }, [listRef, columnTotal, notePosition]);
  useLayoutEffect(fitColumns);

  /** Shows the start of the list (the first page) or its end (the last page, or the bottom in a single column). */
  const jumpTo = useCallback(
    (end: "start" | "end") => {
      const list = listRef.current;
      if (!list) return;
      endSlide(list);
      list.scrollTop = end === "start" ? 0 : list.scrollHeight;
      list.scrollLeft = end === "start" ? 0 : list.scrollWidth;
      notePosition(list);
    },
    [listRef, notePosition],
  );

  /** When a slide to another page is given up on, should the browser never say it has stopped. */
  const slideTimer = useRef<number>(undefined);
  /** The list has arrived at the page it was sliding to (or the slide was given up on): it snaps to page starts again. */
  const finishSlide = useCallback(
    (list: HTMLElement) => {
      window.clearTimeout(slideTimer.current);
      if (slideTarget(list) === undefined) return;
      endSlide(list);
      setPage(currentPage(list));
      notePosition(list);
    },
    [notePosition],
  );

  /** Slides the list to page `p` (counted from 0), not snapping to page starts on the way. */
  const slideTo = useCallback(
    (list: HTMLElement, p: number) => {
      const pages = Number(list.style.getPropertyValue("--pages")) || 1;
      const target = Math.max(0, Math.min(pages - 1, p));
      // Already there (the wheel turned on past the last page): nothing to slide.
      if (Math.abs(list.scrollLeft - target * pageStride(list)) < 1) return finishSlide(list);
      list.dataset.slideTo = String(target);
      setPage(target);
      notePosition(list);
      window.clearTimeout(slideTimer.current);
      slideTimer.current = window.setTimeout(() => finishSlide(list), SLIDE_LONGEST);
      list.scrollTo({ left: target * pageStride(list), behavior: "smooth" });
    },
    [finishSlide, notePosition],
  );

  /** Shows page `p` (counted from 0), sliding to it unless `instant`. */
  const goToPage = useCallback(
    (p: number, instant = false) => {
      const list = listRef.current;
      if (!list || !isPaged(list)) return;
      if (instant) {
        endSlide(list);
        list.scrollTo({ left: p * pageStride(list), behavior: "instant" });
      } else slideTo(list, p);
    },
    [listRef, slideTo],
  );

  /** Paging: shows the page with this note (or anything in it) on, straight away. */
  const showPageOf = useCallback((element: Element) => {
    const list = listRef.current;
    if (!list || !isPaged(list)) return;
    endSlide(list);
    list.scrollLeft = pageOf(list, element) * pageStride(list);
  }, [listRef]);

  // Paging: which page shows, as the list scrolls; the wheel (up and down) moves a page at a time; and
  // moving the keyboard focus to a note on another page shows that page.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const onScroll = () => {
      // Arrived at the page it was sliding to.
      const target = slideTarget(list);
      if (target !== undefined && Math.abs(list.scrollLeft - target * pageStride(list)) < 1) finishSlide(list);
      setPage(currentPage(list));
      notePosition(list);
    };
    const onScrollEnd = () => finishSlide(list);
    let lastWheel = 0;
    const onWheel = (event: WheelEvent) => {
      if (!isPaged(list) || event.ctrlKey) return;
      const sliding = slideTarget(list) !== undefined;
      // A sideways swipe (a trackpad) scrolls the list itself, snapping to a page; but not during a slide to
      // another page, which it would stop part way. Every other wheel event (even one that moves nothing, as
      // some mice send after a turn) is kept from scrolling the list, for the same reason.
      if (!sliding && Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      // One page for each turn of the wheel (a trackpad's flick sends many events, with its momentum).
      const now = event.timeStamp;
      const newTurn = now - lastWheel > WHEEL_GESTURE_GAP;
      lastWheel = now;
      if (!newTurn) return;
      // Turned again while sliding: on from the page it's sliding to.
      slideTo(list, currentPage(list) + Math.sign(event.deltaY));
    };
    const onFocusIn = (event: FocusEvent) => {
      const row = event.target instanceof Element ? event.target.closest("li") : null;
      if (row && isPaged(list) && pageOf(list, row) !== currentPage(list)) {
        endSlide(list);
        list.scrollLeft = pageOf(list, row) * pageStride(list);
      }
    };
    list.addEventListener("scroll", onScroll, { passive: true });
    list.addEventListener("scrollend", onScrollEnd);
    list.addEventListener("wheel", onWheel, { passive: false });
    list.addEventListener("focusin", onFocusIn);
    return () => {
      window.clearTimeout(slideTimer.current);
      endSlide(list);
      list.removeEventListener("scroll", onScroll);
      list.removeEventListener("scrollend", onScrollEnd);
      list.removeEventListener("wheel", onWheel);
      list.removeEventListener("focusin", onFocusIn);
    };
  }, [listRef, listShown, finishSlide, notePosition, slideTo]);

  const pages: ListPages = { count: pageCount, current: Math.min(page, pageCount - 1) };
  return { columnTotal, columnsRef, fitColumns, pages, goToPage, showPageOf, jumpTo };
}
