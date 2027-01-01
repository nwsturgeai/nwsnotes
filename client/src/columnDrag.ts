import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { LEVEL_STEP } from "./listDrag";

/*
 * Side by side, in edit-order mode: dragging a note by its grip within its column, or into another
 * column (see Specs/notes.md, "Side-by-side tabs: ordering and dragging between columns"). Like the
 * one-tab list's drag (listDrag.tsx), drop points are worked out from where the notes were when the drag
 * started, and the column under the pointer scrolls by itself near its top and bottom edges.
 */

/** How close (px) to a column's top or bottom edge the pointer must be to scroll it, and how fast (px per frame). */
const EDGE = 40;
const SCROLL_SPEED = 10;

/** A note being dragged, as the columns draw it. */
export interface ColumnDrag {
  noteId: number;
  /** The column it came from (its index). */
  from: number;
  /** The column under the pointer, if any (not its header). */
  over: number | undefined;
  /** Why the column under the pointer can't take the note, if it can't. */
  refused: string | undefined;
  /** Where the gap is in `over`: the index among its notes (the dragged one left out) that the note would take. */
  target: number;
  /** In a column drawn as a tree (`levelsIn`): how many levels deeper (or, negative, shallower) the note has been moved sideways. */
  shift: number;
  /** The dragged note follows the pointer at a fixed position (viewport coordinates). */
  top: number;
  left: number;
  width: number;
  height: number;
}

interface Active {
  noteId: number;
  from: number;
  pointerId: number;
  grip: HTMLElement;
  /**
   * Each column's notes' middles (the dragged note left out), in its content coordinates, and the left edge
   * of its rows (on the window). Measured once the columns have drawn the drag's start: they leave out the
   * notes inside the dragged one, which go with it (and the dragged note's copies in other columns).
   */
  mids: number[][] | undefined;
  lefts: (number | undefined)[];
  /** Where the note started in its own column: its target if it isn't moved. */
  start: number;
  /** Pointer position within the dragged note, so it doesn't jump when picked up (it follows the pointer across columns too). */
  grabX: number;
  grabY: number;
  width: number;
  height: number;
  clientX: number;
  clientY: number;
  over: number | undefined;
  target: number;
  shift: number;
  frame: number;
}

/**
 * `lists`: each column's scrolling list, by index. `refusal` says why a column can't take the note (or
 * undefined if it can); `onDrop` gets the note, the columns it came from and went to, and the index
 * among the new column's notes (the dragged one left out). It isn't called when the note is let go where
 * it started, outside the columns, or over a column that refuses it (`onRefused` is, with the reason).
 * `clamp`, if given, limits where in a column the note can go (a sorted tab keeps it among its group): it
 * gets the note, the columns, and the index the pointer is at, and returns the nearest allowed index.
 */
export function useColumnDrag(
  lists: RefObject<(HTMLElement | null)[]>,
  refusal: (noteId: number, from: number, to: number) => string | undefined,
  onDrop: (noteId: number, from: number, to: number, target: number, shift: number) => void,
  onRefused: (reason: string) => void,
  clamp?: (noteId: number, from: number, to: number, target: number) => number,
  /** Whether column `index` is drawn as a tree (Show in hierarchy), where moving the note sideways changes its level. */
  levelsIn?: (index: number) => boolean,
) {
  const [drag, setDrag] = useState<ColumnDrag>();
  const active = useRef<Active>(undefined);
  const callbacks = useRef({ refusal, onDrop, onRefused, clamp, levelsIn });
  callbacks.current = { refusal, onDrop, onRefused, clamp, levelsIn };

  function refusedFor(a: Active): string | undefined {
    return a.over === undefined || a.over === a.from ? undefined : callbacks.current.refusal(a.noteId, a.from, a.over);
  }

  function show(a: Active) {
    setDrag({
      noteId: a.noteId,
      from: a.from,
      over: a.over,
      refused: refusedFor(a),
      target: a.target,
      shift: a.shift,
      top: a.clientY - a.grabY,
      left: a.clientX - a.grabX,
      width: a.width,
      height: a.height,
    });
  }

  /** The column whose list is under the pointer (its header isn't a drop target). */
  function columnAt(x: number, y: number): number | undefined {
    const index = (lists.current ?? []).findIndex((list) => {
      if (!list) return false;
      const rect = list.getBoundingClientRect();
      return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
    });
    return index < 0 ? undefined : index;
  }

  /** Where in column `over` the pointer would drop the note. */
  function targetAt(a: Active): number {
    if (a.over === undefined) return a.start;
    const list = lists.current?.[a.over];
    const mids = a.mids?.[a.over];
    if (!list || !mids) return a.start;
    const y = a.clientY + list.scrollTop;
    const index = mids.findIndex((mid) => mid > y);
    const target = index < 0 ? mids.length : index;
    return callbacks.current.clamp ? callbacks.current.clamp(a.noteId, a.from, a.over, target) : target;
  }

  function update(a: Active) {
    a.over = columnAt(a.clientX, a.clientY);
    a.target = targetAt(a);
    const left = a.over === undefined ? undefined : a.lefts[a.over];
    a.shift = left !== undefined && callbacks.current.levelsIn?.(a.over!) ? Math.round((a.clientX - a.grabX - left) / LEVEL_STEP) : 0;
  }

  /** Measures where each column's notes are (see `Active.mids`). */
  function measure(a: Active) {
    const columns = (lists.current ?? []).map((list) =>
      list
        ? [...list.querySelectorAll<HTMLElement>("li[data-note-id]")]
            .filter((item) => Number(item.dataset.noteId) !== a.noteId)
            .map((item) => item.getBoundingClientRect())
        : [],
    );
    a.mids = columns.map((rects, index) => rects.map((rect) => (rect.top + rect.bottom) / 2 + (lists.current?.[index]?.scrollTop ?? 0)));
    a.lefts = (lists.current ?? []).map((list, index) => columns[index]?.[0]?.left ?? list?.getBoundingClientRect().left);
  }
  useLayoutEffect(() => {
    const a = active.current;
    if (a && !a.mids) measure(a);
  });

  function end(drop: boolean) {
    const a = active.current;
    if (!a) return;
    active.current = undefined;
    cancelAnimationFrame(a.frame);
    if (a.grip.hasPointerCapture(a.pointerId)) a.grip.releasePointerCapture(a.pointerId);
    setDrag(undefined);
    if (!drop || a.over === undefined) return;
    const refused = refusedFor(a);
    if (refused) callbacks.current.onRefused(refused);
    else if (a.over !== a.from || a.target !== a.start || a.shift !== 0) callbacks.current.onDrop(a.noteId, a.from, a.over, a.target, a.shift);
  }

  function startDrag(event: ReactPointerEvent<HTMLElement>, noteId: number, from: number) {
    const own = lists.current?.[from];
    if (!own || active.current || event.button !== 0) return;
    const items = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>("li[data-note-id]")];
    const ownItems = items(own);
    const start = ownItems.findIndex((item) => Number(item.dataset.noteId) === noteId);
    const dragged = ownItems[start];
    if (!dragged) return;
    event.preventDefault();
    const grip = event.currentTarget;
    grip.setPointerCapture(event.pointerId);

    const rect = dragged.getBoundingClientRect();
    const a: Active = {
      noteId,
      from,
      pointerId: event.pointerId,
      grip,
      mids: undefined,
      lefts: [],
      start,
      grabX: event.clientX - rect.left,
      grabY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      clientX: event.clientX,
      clientY: event.clientY,
      over: from,
      target: start,
      shift: 0,
      frame: 0,
    };
    active.current = a;
    show(a);

    // Scroll the column under the pointer near its edges, every frame while dragging (the pointer may be held still there).
    const tick = () => {
      if (active.current !== a) return;
      const list = a.over === undefined ? undefined : lists.current?.[a.over];
      if (list) {
        const bounds = list.getBoundingClientRect();
        const before = list.scrollTop;
        if (a.clientY < bounds.top + EDGE) list.scrollTop -= SCROLL_SPEED;
        else if (a.clientY > bounds.bottom - EDGE) list.scrollTop += SCROLL_SPEED;
        if (list.scrollTop !== before) {
          update(a);
          show(a);
        }
      }
      a.frame = requestAnimationFrame(tick);
    };
    a.frame = requestAnimationFrame(tick);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const a = active.current;
    if (!a || event.pointerId !== a.pointerId) return;
    a.clientX = event.clientX;
    a.clientY = event.clientY;
    update(a);
    show(a);
  }

  function onPointerUp(event: ReactPointerEvent<HTMLElement>) {
    if (active.current?.pointerId === event.pointerId) end(true);
  }

  function onPointerCancel(event: ReactPointerEvent<HTMLElement>) {
    if (active.current?.pointerId === event.pointerId) end(false);
  }

  // Escape cancels a drag.
  useEffect(() => {
    if (!drag) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        end(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  // A drag in progress when the columns go away (e.g. leaving the page) just stops.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Only on leaving; stopping without a drop only uses refs.
  useEffect(() => () => end(false), []);

  /** Handlers for the grip of a note in column `from`. */
  const gripHandlers = (noteId: number, from: number) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => startDrag(event, noteId, from),
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  });

  return { drag, gripHandlers };
}

/**
 * A column's rows while a note is dragged: the column it came from keeps it among its original
 * neighbours (drawn following the pointer); the column under the pointer has a gap where it would go,
 * and hides its own copy of the note if it has one. A column that refuses it has no gap.
 */
export function columnRows<T extends { id: number }>(notes: T[], index: number, drag: ColumnDrag | undefined): ({ note: T } | { gap: number })[] {
  if (!drag) return notes.map((note) => ({ note }));
  const gapHere = drag.over === index && !drag.refused;
  if (drag.from === index) {
    const rows: ({ note: T } | { gap: number })[] = notes.map((note) => ({ note }));
    const start = notes.findIndex((note) => note.id === drag.noteId);
    if (start < 0 || !gapHere) return rows;
    const [dragged] = rows.splice(start, 1);
    rows.splice(drag.target, 0, { gap: drag.height });
    rows.splice(drag.target <= start ? start + 1 : start, 0, dragged!);
    return rows;
  }
  const rows: ({ note: T } | { gap: number })[] = notes.filter((note) => note.id !== drag.noteId).map((note) => ({ note }));
  if (gapHere) rows.splice(drag.target, 0, { gap: drag.height });
  return rows;
}
