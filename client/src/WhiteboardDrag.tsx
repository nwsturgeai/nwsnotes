/*
 * Dragging notes on a whiteboard tab (Specs/whiteboard.md): a placed note by its title, or a benched note from
 * the bench onto the board. Both work alike, with a mouse, a finger or a pen: once the pointer has moved a few
 * pixels the note is picked up, and a copy of it, drawn as it looks on the board, follows the pointer (the note
 * itself is hidden meanwhile). Near the board's edges the board scrolls that way. Let go over the board, the note
 * is placed where its copy is, on top of the others; anywhere else (off the board, or over the bench or the
 * button bar) nothing changes. Escape puts it back too.
 *
 * Pointer events go to the window while a note is held, so the pointer can leave the note (and the board).
 *
 * A text label on the board is dragged by its text the same way (it can only be moved, never benched), and a
 * rectangle by its outline.
 *
 * At a zoom, the copy is drawn at the board's zoom (scaled from its top-left, where it's held from), so it's the
 * size it has, or will have, on the board.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { WHITEBOARD_LABEL_MAX_WIDTH, WHITEBOARD_NOTE_MAX_WIDTH, WHITEBOARD_NOTE_MIN_WIDTH, type Note, type WhiteboardLabel, type WhiteboardRect } from "@nwsnotes/shared";
import type { WhiteboardHandle } from "./Whiteboard";

/** How far (px) the pointer must move before the note is picked up, so a click or tap (on a link, say) still works. */
const PICK_UP = 5;
/** How close (px) to the board's edge the pointer must be to scroll it, and how fast (px per frame): as list dragging. */
const EDGE = 40;
const SCROLL_SPEED = 10;
/** Where a note picked up from the bench is held, from its copy's top-left (its size isn't known until it's drawn). */
const BENCH_GRAB = { x: 16, y: 12 };

/** Where a note came from. */
export type DragSource = "board" | "bench";

/** What's being dragged: a note, a text label or a rectangle. */
type DragItem = { kind: "note"; note: Note } | { kind: "label"; label: WhiteboardLabel } | { kind: "rect"; rect: WhiteboardRect };

/** The selector for the element on the board that draws an item. */
function itemSelector(item: DragItem): string {
  if (item.kind === "note") return `[data-note-id="${item.note.id}"]`;
  return item.kind === "label" ? `[data-label-id="${item.label.id}"]` : `[data-rect-id="${item.rect.id}"]`;
}

export interface WhiteboardDragHandle {
  /** A press on a placed note's title, or on a bench row: the note may be picked up (if the pointer moves). */
  press: (note: Note, source: DragSource, event: ReactPointerEvent<HTMLElement>) => void;
  /** A press on a label's text: the label may be picked up (if the pointer moves). */
  pressLabel: (label: WhiteboardLabel, event: ReactPointerEvent<HTMLElement>) => void;
  /** A press on a rectangle's outline: the rectangle may be picked up (if the pointer moves). */
  pressRect: (rect: WhiteboardRect, event: ReactPointerEvent<HTMLElement>) => void;
  /**
   * Two fingers are down on the board: they may zoom it unless a note has been picked up. A press that hasn't
   * picked its note up yet is let go, so the pinch doesn't move the note.
   */
  pinchAllowed: () => boolean;
}

interface Held {
  item: DragItem;
  source: DragSource;
  pointerId: number;
  startX: number;
  startY: number;
  /** The pointer's place in the note's copy. */
  grabX: number;
  grabY: number;
  /** Picked up (the pointer has moved far enough). */
  lifted: boolean;
  /** Edge scrolling only starts once the pointer has been over the board away from its edges (the bench is near them). */
  armed: boolean;
  clientX: number;
  clientY: number;
  frame: number;
}

export interface WhiteboardDragProps {
  board: RefObject<WhiteboardHandle | null>;
  /** Draws a note as it is on the board (for the copy that follows the pointer). */
  renderNote: (note: Note) => ReactNode;
  /** Draws a label as it is on the board. */
  renderLabel: (label: WhiteboardLabel) => ReactNode;
  /** Draws a rectangle as it is on the board. */
  renderRect: (rect: WhiteboardRect) => ReactNode;
  /** A note was let go over the board, with its top-left here (board coordinates). */
  onDrop: (note: Note, source: DragSource, at: { x: number; y: number }) => void;
  /** A label was let go over the board, with its top-left here (board coordinates). */
  onDropLabel: (label: WhiteboardLabel, at: { x: number; y: number }) => void;
  /** A rectangle was let go over the board, with its top-left here (board coordinates). */
  onDropRect: (rect: WhiteboardRect, at: { x: number; y: number }) => void;
}

/** True if the point is over the board's visible area, and not over the bench or the button bar floating on it. */
function overBoard(board: WhiteboardHandle, clientX: number, clientY: number): boolean {
  const area = board.screenArea();
  if (!area || clientX < area.left || clientX >= area.right || clientY < area.top || clientY >= area.bottom) return false;
  const under = document.elementFromPoint(clientX, clientY);
  return !under?.closest(".whiteboard-bench, .whiteboard-bar");
}

export const WhiteboardDrag = forwardRef<WhiteboardDragHandle, WhiteboardDragProps>(function WhiteboardDrag({ board, renderNote, renderLabel, renderRect, onDrop, onDropLabel, onDropRect }, ref) {
  const held = useRef<Held | undefined>(undefined);
  /** The copy following the pointer: which note or label, and where its top-left is on the screen. */
  const [copy, setCopy] = useState<{ item: DragItem; left: number; top: number; zoom: number }>();
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;
  const onDropLabelRef = useRef(onDropLabel);
  onDropLabelRef.current = onDropLabel;
  const onDropRectRef = useRef(onDropRect);
  onDropRectRef.current = onDropRect;
  /** The listeners on the window while a note is pressed, to take away when it's let go. */
  const detach = useRef<(() => void) | undefined>(undefined);

  useEffect(() => () => detach.current?.(), []);

  /** The note or label itself (on the board) is hidden while its copy is held. */
  function hideSource(item: DragItem, hidden: boolean) {
    for (const element of document.querySelectorAll<HTMLElement>(`.whiteboard ${itemSelector(item)}`)) {
      element.classList.toggle("drag-source", hidden);
    }
  }

  function end(drop: boolean) {
    const current = held.current;
    held.current = undefined;
    detach.current?.();
    detach.current = undefined;
    if (!current) return;
    window.cancelAnimationFrame(current.frame);
    if (!current.lifted) return;
    hideSource(current.item, false);
    setCopy(undefined);
    // The click that follows letting go mustn't count (on a link in the title, say).
    const swallow = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
    const handle = board.current;
    if (!drop || !handle || !overBoard(handle, current.clientX, current.clientY)) return;
    const at = handle.boardPoint(current.clientX - current.grabX, current.clientY - current.grabY);
    if (!at) return;
    if (current.item.kind === "note") onDropRef.current(current.item.note, current.source, at);
    else if (current.item.kind === "label") onDropLabelRef.current(current.item.label, at);
    else onDropRectRef.current(current.item.rect, at);
  }

  /** Each frame while a note is held: near an edge of the board, it scrolls that way. */
  function edgeScroll() {
    const current = held.current;
    const handle = board.current;
    if (!current || !handle) return;
    current.frame = window.requestAnimationFrame(edgeScroll);
    const area = handle.screenArea();
    if (!area) return;
    const { clientX: x, clientY: y } = current;
    const inside = x > area.left + EDGE && x < area.right - EDGE && y > area.top + EDGE && y < area.bottom - EDGE;
    if (inside) current.armed = true;
    if (!current.armed) return;
    const dx = x < area.left + EDGE ? -SCROLL_SPEED : x > area.right - EDGE ? SCROLL_SPEED : 0;
    const dy = y < area.top + EDGE ? -SCROLL_SPEED : y > area.bottom - EDGE ? SCROLL_SPEED : 0;
    handle.scrollBy(dx, dy);
  }

  function move(event: PointerEvent) {
    const current = held.current;
    if (!current || event.pointerId !== current.pointerId) return;
    current.clientX = event.clientX;
    current.clientY = event.clientY;
    if (!current.lifted) {
      if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < PICK_UP) return;
      current.lifted = true;
      hideSource(current.item, true);
      current.frame = window.requestAnimationFrame(edgeScroll);
    }
    // While held, the page doesn't scroll or select text under it.
    event.preventDefault();
    setCopy({ item: current.item, left: event.clientX - current.grabX, top: event.clientY - current.grabY, zoom: board.current?.zoom() ?? 1 });
  }

  useImperativeHandle(ref, () => ({
    pinchAllowed() {
      if (held.current?.lifted) return false;
      end(false);
      return true;
    },
    press(note, source, event) {
      pick({ kind: "note", note }, source, event);
    },
    pressLabel(label, event) {
      pick({ kind: "label", label }, "board", event);
    },
    pressRect(rect, event) {
      pick({ kind: "rect", rect }, "board", event);
    },
  }));

  /** A press on something that can be picked up: it is once the pointer moves far enough. */
  function pick(item: DragItem, source: DragSource, event: ReactPointerEvent<HTMLElement>) {
    if (held.current || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    // A mouse press doesn't start selecting text (or dragging a handwritten title's picture).
    if (event.pointerType === "mouse") event.preventDefault();
    const element = event.currentTarget.closest<HTMLElement>(item.kind === "note" ? "[data-note-id]" : item.kind === "label" ? "[data-label-id]" : "[data-rect-id]");
    const bounds = source === "board" && element ? element.getBoundingClientRect() : undefined;
    held.current = {
      item,
      source,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      grabX: bounds ? event.clientX - bounds.left : BENCH_GRAB.x,
      grabY: bounds ? event.clientY - bounds.top : BENCH_GRAB.y,
      lifted: false,
      armed: false,
      clientX: event.clientX,
      clientY: event.clientY,
      frame: 0,
    };
    const up = (pointer: PointerEvent) => {
      if (pointer.pointerId === held.current?.pointerId) end(true);
    };
    const cancel = (pointer: PointerEvent) => {
      if (pointer.pointerId === held.current?.pointerId) end(false);
    };
    const key = (keyboard: KeyboardEvent) => {
      if (keyboard.key === "Escape" && held.current?.lifted) end(false);
    };
    // Not passive, so a touch held on a note can't scroll the page.
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key);
    detach.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key);
    };
  }

  if (!copy) return null;
  const { item } = copy;
  const kindClass = item.kind === "note" ? "" : item.kind === "label" ? " whiteboard-label-item" : " whiteboard-rect-item";
  const size =
    item.kind === "note"
      ? { maxWidth: WHITEBOARD_NOTE_MAX_WIDTH, minWidth: WHITEBOARD_NOTE_MIN_WIDTH }
      : item.kind === "label"
        ? { maxWidth: WHITEBOARD_LABEL_MAX_WIDTH }
        : { width: item.rect.width, height: item.rect.height };
  return (
    <div
      className={`whiteboard-item${kindClass} whiteboard-drag-copy`}
      aria-hidden
      style={{
        left: copy.left,
        top: copy.top,
        ...size,
        ...(copy.zoom !== 1 && { transform: `scale(${copy.zoom})`, transformOrigin: "0 0" }),
      }}
    >
      {item.kind === "note" ? renderNote(item.note) : item.kind === "label" ? renderLabel(item.label) : renderRect(item.rect)}
    </div>
  );
});
