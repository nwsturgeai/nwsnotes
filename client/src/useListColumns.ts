/*
 * The notes page's one-tab list in columns (the Columns setting): how many fit its width, and filling
 * them top to bottom, one after another, until they're all full (then balancing them).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { columnCount, useZoom, type ColumnsChoice } from "./stylusMode";

/**
 * `listRef`: the scrolling list. `listShown`: whether it's there (not side by side); it's a new element
 * each time it comes back. Returns how many columns there are, the ref for the list's <ul>, and
 * `fitColumns`, to run again when what's in the columns changes size (a handwritten note's picture loading).
 */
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
  }, [listShown]);
  /**
   * The note list's visible height: with several columns, each is filled to this before the next one starts.
   * Only set, never read: a new height re-renders the page, and so fits the columns again (below).
   */
  const [, setListHeight] = useState(0);
  const [zoom] = useZoom();
  const columnTotal = columnCount(columns, listWidth, zoom / 100);
  const columnsRef = useRef<HTMLUListElement>(null);
  /**
   * With several columns, the first is filled down to the bottom of the list before notes go on into the next.
   * Once every column is full, they're balanced instead and the list scrolls up and down as before.
   */
  const fitColumns = useCallback(() => {
    const ul = columnsRef.current;
    const list = listRef.current;
    if (!ul || !list) return;
    // Trying the list's height below briefly leaves nothing to scroll, so the browser would jump the list to the
    // top (e.g. on the once-a-minute re-render for due dates): where it was scrolled to is put back afterwards.
    const scroll = list.scrollTop;
    if (columnTotal <= 1) {
      ul.style.height = "";
      ul.style.columnFill = "";
    } else {
      ul.style.columnFill = "auto";
      ul.style.height = `${list.clientHeight}px`;
      // More notes than the columns hold at that height spill out to the side: balance them instead.
      if (ul.scrollWidth > ul.clientWidth + 1) {
        ul.style.height = "";
        ul.style.columnFill = "balance";
      }
    }
    list.scrollTop = scroll;
    // The browser only draws the line between columns where there are notes on both sides, so when the columns
    // to the right are empty, the notes in the last column with any get a line down their own right-hand edge.
    // (The note being dragged floats above the list, so it isn't in a column.)
    const rows = [...ul.children].filter((li) => !li.classList.contains("dragging"));
    const lefts = rows.map((li) => Math.round(li.getBoundingClientRect().left));
    const lastLeft = Math.max(...lefts);
    const emptyColumns = columnTotal > 1 && new Set(lefts).size < columnTotal;
    for (const li of ul.children) li.toggleAttribute("data-last-column", false);
    rows.forEach((li, i) => li.toggleAttribute("data-last-column", emptyColumns && lefts[i] === lastLeft));
  }, [columnTotal]);
  useLayoutEffect(fitColumns);
  return { columnTotal, columnsRef, fitColumns };
}
