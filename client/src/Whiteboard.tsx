/*
 * A whiteboard tab's board (Specs/whiteboard.md): the notes the tab shows, each at its own position on a board
 * you scroll. Made of DOM elements: a scrolling element (scrollbars always showing) with a content element
 * sized to the scroll extent inside it, and each note absolutely positioned in that. Wheel, trackpad and touch
 * scrolling are the browser's own; a left-button drag on empty board pans it too.
 *
 * Positions are in the board's own coordinates, which don't change. The content element's top-left is the
 * extent's (`extent.left`, `extent.top`), which does change as the extent grows, so the scroll position is
 * moved to match and the view stays where it was.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useReducer, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { sameBox, scrollExtent, startingView, WHITEBOARD_NOTE_MAX_WIDTH, WHITEBOARD_NOTE_MIN_WIDTH, withoutMarkers, type Box, type Note, type WhiteboardNote } from "@nwsnotes/shared";

/** How often at most a device's position is written (ms). */
const REMEMBER_MS = 300;

/** Local-storage key for the board position this device last had on a tab: the board coordinate at the view's top-left. */
function positionKey(tabId: number): string {
  return `nwsnotes.whiteboard.${tabId}`;
}

function loadPosition(tabId: number): { x: number; y: number } | undefined {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(positionKey(tabId)) ?? "null");
    if (typeof parsed !== "object" || parsed === null) return undefined;
    const { x, y } = parsed as { x?: unknown; y?: unknown };
    return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
  } catch {
    // Storage can be unavailable (e.g. blocked site data); the board then opens in its usual place.
    return undefined;
  }
}

function savePosition(tabId: number, view: { x: number; y: number }) {
  try {
    window.localStorage.setItem(positionKey(tabId), JSON.stringify(view));
  } catch {
    // See loadPosition().
  }
}

/** What the page can ask the board. */
export interface WhiteboardHandle {
  /** The part of the board in view, in board coordinates (undefined before the board has first been drawn). */
  view: () => Box | undefined;
  /** The board coordinate at a point on the screen (anywhere, on the board or not); undefined before the board has been drawn. */
  boardPoint: (clientX: number, clientY: number) => { x: number; y: number } | undefined;
  /** Where the board's visible area is on the screen, without its scrollbars. */
  screenArea: () => { left: number; top: number; right: number; bottom: number } | undefined;
  /** Scrolls the board by this much (growing its extent if need be), as dragging a note to its edge does. */
  scrollBy: (dx: number, dy: number) => void;
}

/**
 * About how big a note will be drawn, for placing one before it has been (a new note goes with its centre at the
 * view's centre): its width fits its title up to the 200px limit, and the title wraps in what's left of it.
 */
export function estimateNoteSize(note: Note): { width: number; height: number } {
  const chars = note.titleImage !== undefined ? 0 : withoutMarkers(note.titleText ?? "").length;
  const padding = 14;
  const width = note.titleImage !== undefined ? WHITEBOARD_NOTE_MAX_WIDTH : Math.min(WHITEBOARD_NOTE_MAX_WIDTH, Math.max(WHITEBOARD_NOTE_MIN_WIDTH, Math.round(chars * 7.5) + padding));
  const lines = Math.max(1, Math.ceil((chars * 7.5) / (width - padding)));
  return { width, height: lines * 21 + padding + (note.tagIds.length > 1 ? 24 : 0) };
}

export interface BoardProps {
  tabId: number;
  /** The notes to show: those the tab shows (and the filter row and search let through). Ones without a place here aren't drawn. */
  notes: readonly Note[];
  /** The tab's placed notes. */
  placed: readonly WhiteboardNote[];
  /** Draws one note's contents; the board gives it its place. */
  renderNote: (note: Note) => ReactNode;
  /** Set to what the page can ask the board. */
  handle?: RefObject<WhiteboardHandle | null>;
}

/** The shown notes with where they are, drawn in z order (then by id, for notes with the same z). */
function shownNotes(notes: readonly Note[], placed: readonly WhiteboardNote[]) {
  const byId = new Map(notes.map((note) => [note.id, note]));
  return placed
    .flatMap((place) => {
      const note = byId.get(place.noteId);
      return note ? [{ note, x: place.x, y: place.y, z: place.z }] : [];
    })
    .sort((a, b) => a.z - b.z || a.note.id - b.note.id);
}

export function Whiteboard({ tabId, notes, placed, renderNote, handle }: BoardProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const shown = shownNotes(notes, placed);
  /** The scroll extent the content element is sized to (undefined until the first measurement). */
  const [extent, setExtent] = useState<Box>();
  /** Worked out again when something this can't see changes (the board's size, a picture loading). */
  const [, remeasure] = useReducer((count: number) => count + 1, 0);
  /** Every shown note's size, measured after each render. */
  const sizes = useRef(new Map<number, { width: number; height: number }>());
  /** The board coordinate at the view's top-left: the truth about where we are, kept apart from the DOM. */
  const view = useRef<{ x: number; y: number } | undefined>(undefined);
  /** The scroll position should be set from `view` once the content element has been resized to `extent`. */
  const syncScroll = useRef(false);
  const extentRef = useRef<Box | undefined>(undefined);
  /** The board has been moved on this page: only then is its position this device's to remember. */
  const moved = useRef(false);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  useImperativeHandle(handle, () => ({
    view: () => {
      const at = view.current;
      if (!at || !scrollRef.current) return undefined;
      const size = viewport();
      return { left: at.x, top: at.y, right: at.x + size.width, bottom: at.y + size.height };
    },
    boardPoint: (clientX, clientY) => {
      const at = view.current;
      const area = screenArea();
      if (!at || !area) return undefined;
      return { x: Math.round(at.x + clientX - area.left), y: Math.round(at.y + clientY - area.top) };
    },
    screenArea,
    scrollBy: (dx, dy) => {
      const at = view.current;
      if (at && (dx !== 0 || dy !== 0)) moveView({ x: at.x + dx, y: at.y + dy }, true);
    },
  }));

  function screenArea() {
    const element = scrollRef.current;
    if (!element) return undefined;
    const bounds = element.getBoundingClientRect();
    const left = bounds.left + element.clientLeft;
    const top = bounds.top + element.clientTop;
    return { left, top, right: left + element.clientWidth, bottom: top + element.clientHeight };
  }

  /** The shown notes' boxes, from their measured sizes. */
  function noteBoxes(): Box[] {
    return shownRef.current.map(({ note, x, y }) => {
      const size = sizes.current.get(note.id) ?? { width: WHITEBOARD_NOTE_MAX_WIDTH, height: 0 };
      return { left: x, top: y, right: x + size.width, bottom: y + size.height };
    });
  }

  function viewport() {
    const element = scrollRef.current!;
    return { width: element.clientWidth, height: element.clientHeight };
  }

  /** The extent for a view at `at`; if it's not the one in use, it's taken up and the scroll position follows once it's drawn. */
  function moveView(at: { x: number; y: number }, scroll: boolean) {
    view.current = at;
    moved.current = true;
    remember(at);
    const size = viewport();
    const next = scrollExtent(noteBoxes(), { left: at.x, top: at.y, right: at.x + size.width, bottom: at.y + size.height });
    if (!sameBox(next, extentRef.current)) {
      extentRef.current = next;
      syncScroll.current = true;
      setExtent(next);
    } else if (scroll && !syncScroll.current) {
      applyScroll();
    }
  }

  function applyScroll() {
    const element = scrollRef.current;
    const at = view.current;
    const current = extentRef.current;
    if (!element || !at || !current) return;
    element.scrollLeft = at.x - current.left;
    element.scrollTop = at.y - current.top;
  }

  // Each device's position, written as the board scrolls, a few times a second at most (and once more on leaving).
  const lastWritten = useRef(0);
  const writeTimer = useRef<number | undefined>(undefined);
  function remember(at: { x: number; y: number }) {
    const wait = lastWritten.current + REMEMBER_MS - Date.now();
    if (wait <= 0) {
      lastWritten.current = Date.now();
      savePosition(tabId, at);
    } else if (writeTimer.current === undefined) {
      writeTimer.current = window.setTimeout(() => {
        writeTimer.current = undefined;
        lastWritten.current = Date.now();
        if (view.current) savePosition(tabId, view.current);
      }, wait);
    }
  }
  useEffect(
    () => () => {
      window.clearTimeout(writeTimer.current);
      if (view.current && moved.current) savePosition(tabId, view.current);
    },
    // The board is a new one for each tab (see the key where it's used).
    [],
  );

  // After every render: measure the notes, find the starting view the first time, and keep the extent right
  // (a note moved, or arrived, or left; the board resized). Then put the scroll position where `view` says.
  useLayoutEffect(() => {
    const element = scrollRef.current!;
    const measured = new Map<number, { width: number; height: number }>();
    for (const item of element.querySelectorAll<HTMLElement>("[data-note-id]")) {
      measured.set(Number(item.dataset.noteId), { width: item.offsetWidth, height: item.offsetHeight });
    }
    sizes.current = measured;
    if (!view.current) {
      view.current = loadPosition(tabId) ?? startingView(noteBoxes(), viewport());
    }
    const at = view.current;
    const size = viewport();
    const next = scrollExtent(noteBoxes(), { left: at.x, top: at.y, right: at.x + size.width, bottom: at.y + size.height });
    if (!sameBox(next, extentRef.current)) {
      extentRef.current = next;
      syncScroll.current = true;
      setExtent(next);
      return;
    }
    if (syncScroll.current) {
      syncScroll.current = false;
      applyScroll();
    }
  });

  // The board's size changing (the window, or the filter row wrapping) changes how much of it is in view.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const observer = new ResizeObserver(remeasure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /** Scrolling (a wheel, a bar, touch, or our own panning): the view is wherever the board now is. */
  function onScroll() {
    const element = scrollRef.current!;
    const current = extentRef.current;
    // Not while the content element is still being resized (the position is put right once it has been).
    if (!current || syncScroll.current) return;
    const at = { x: Math.round(current.left + element.scrollLeft), y: Math.round(current.top + element.scrollTop) };
    if (view.current && at.x === view.current.x && at.y === view.current.y) return;
    moveView(at, false);
  }

  /** Panning: a left-button drag starting on empty board (a press on a note doesn't pan). Touch pans by scrolling natively. */
  const pan = useRef<{ pointerId: number; x: number; y: number; from: { x: number; y: number } } | undefined>(undefined);
  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0 || !view.current) return;
    if ((event.target as Element).closest("[data-note-id]")) return;
    // Over the scrollbars the browser does its own thing: only the content's area counts.
    const element = scrollRef.current!;
    const bounds = element.getBoundingClientRect();
    if (event.clientX >= bounds.left + element.clientWidth || event.clientY >= bounds.top + element.clientHeight) return;
    pan.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, from: view.current };
    element.setPointerCapture(event.pointerId);
    event.preventDefault();
  }
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const start = pan.current;
    if (!start || event.pointerId !== start.pointerId) return;
    // Dragging moves the board with the pointer, so the view goes the other way. Past the extent, it grows.
    moveView({ x: Math.round(start.from.x - (event.clientX - start.x)), y: Math.round(start.from.y - (event.clientY - start.y)) }, true);
  }
  function onPointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (pan.current?.pointerId !== event.pointerId) return;
    pan.current = undefined;
    scrollRef.current?.releasePointerCapture(event.pointerId);
  }

  const left = extent?.left ?? 0;
  const top = extent?.top ?? 0;
  return (
    <div
      className="whiteboard"
      ref={scrollRef}
      data-testid="whiteboard"
      onScroll={onScroll}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      // A handwritten title's picture loading changes its note's size, and so the extent.
      onLoadCapture={remeasure}
    >
      <div className="whiteboard-content" style={{ width: extent ? extent.right - extent.left : 0, height: extent ? extent.bottom - extent.top : 0 }}>
        {shown.map(({ note, x, y }) => (
          <div
            key={note.id}
            className="whiteboard-item"
            data-note-id={note.id}
            style={{ left: x - left, top: y - top, maxWidth: WHITEBOARD_NOTE_MAX_WIDTH, minWidth: WHITEBOARD_NOTE_MIN_WIDTH }}
          >
            {renderNote(note)}
          </div>
        ))}
      </div>
    </div>
  );
}
