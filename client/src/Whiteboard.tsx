/*
 * A whiteboard tab's board (Specs/whiteboard.md): the notes the tab shows, each at its own position on a board
 * you scroll. Made of DOM elements: a scrolling element (scrollbars always showing) with a content element
 * sized to the scroll extent inside it, and each note absolutely positioned in that. Wheel, trackpad and touch
 * scrolling are the browser's own; a left-button drag on empty board pans it too.
 *
 * Positions are in the board's own coordinates, which don't change. The content element's top-left is the
 * extent's (`extent.left`, `extent.top`), which does change as the extent grows, so the scroll position is
 * moved to match and the view stays where it was.
 *
 * Zoom: the content element is the extent's size times the zoom, and the notes are in one layer inside it,
 * scaled (and moved by the extent's top-left) with a transform, so they never need drawing again as the zoom or
 * the extent changes. The zoom buttons are in the button bar, which the board draws (with the page's buttons
 * first); Ctrl/Cmd+wheel, a trackpad pinch and a two-finger touch pinch zoom smoothly.
 *
 * Text labels are in the same layer, before the notes, so they're always drawn under them. They count with the
 * notes for the scroll extent, the starting view and Zoom to fit all. Their text (unlike empty board round it) doesn't pan.
 *
 * Rectangles are in a layer of their own before the labels. Their boxes come from their data, and count likewise.
 * Only their outlines, corner handles and buttons take presses: inside one, the board pans as usual. While the page
 * has drawing turned on (Add rectangle), the board takes every press itself, before anything on it sees it, and a
 * drag draws a rectangle.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import {
  clampZoom,
  fitView,
  sameBox,
  scrollExtent,
  startingView,
  WHITEBOARD_LABEL_MAX_WIDTH,
  WHITEBOARD_NOTE_MAX_WIDTH,
  WHITEBOARD_NOTE_MIN_WIDTH,
  withoutMarkers,
  zoomAround,
  zoomStep,
  type BoardView,
  type Box,
  type Note,
  type WhiteboardLabel,
  type WhiteboardNote,
  type WhiteboardRect,
} from "@nwsnotes/shared";
import { WhiteboardBar, ZoomControls } from "./WhiteboardBench";
import "./Whiteboard.css";
import { noteKey } from "./noteKey";

/** How often at most a device's position is written (ms). */
const REMEMBER_MS = 300;

/** How much Ctrl+wheel (or a trackpad pinch) zooms for each pixel of `deltaY`, and the most one event counts for (a mouse wheel's notch is about 100). */
const WHEEL_ZOOM = 0.01;
const WHEEL_MOST = 25;

/**
 * Local-storage key for where this device last was on a tab's board: `{ cx, cy, zoom }`, the board coordinate at
 * the middle of the view and the zoom. (Before zoom it was `{ x, y }`, the board coordinate at the view's top-left.)
 */
function positionKey(tabId: number): string {
  return `nwsnotes.whiteboard.${tabId}`;
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** The saved view, for a board whose view is `size` (screen pixels). */
function loadPosition(tabId: number, size: { width: number; height: number }): BoardView | undefined {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(positionKey(tabId)) ?? "null");
    if (typeof parsed !== "object" || parsed === null) return undefined;
    const { cx, cy, zoom, x, y } = parsed as { cx?: unknown; cy?: unknown; zoom?: unknown; x?: unknown; y?: unknown };
    if (finite(cx) && finite(cy)) {
      const at = clampZoom(finite(zoom) ? zoom : 1);
      return { x: cx - size.width / at / 2, y: cy - size.height / at / 2, zoom: at };
    }
    // An older saved position: the top-left corner, at 100%.
    return finite(x) && finite(y) ? { x, y, zoom: 1 } : undefined;
  } catch {
    // Storage can be unavailable (e.g. blocked site data); the board then opens in its usual place.
    return undefined;
  }
}

function savePosition(tabId: number, view: BoardView, size: { width: number; height: number }) {
  const round = (value: number) => Math.round(value * 100) / 100;
  try {
    window.localStorage.setItem(
      positionKey(tabId),
      JSON.stringify({ cx: round(view.x + size.width / view.zoom / 2), cy: round(view.y + size.height / view.zoom / 2), zoom: round(view.zoom) }),
    );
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
  /** Scrolls the board by this many screen pixels (growing its extent if need be), as dragging a note to its edge does. */
  scrollBy: (dx: number, dy: number) => void;
  /** The board's zoom (1 is 100%). */
  zoom: () => number;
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
  /** The tab's text labels (a new one not saved yet included). */
  labels: readonly WhiteboardLabel[];
  /** Draws one label's contents; the board gives it its place. */
  renderLabel: (label: WhiteboardLabel) => ReactNode;
  /** The tab's rectangles. */
  rects: readonly WhiteboardRect[];
  /** Draws one rectangle's contents; the board gives it its place and size. */
  renderRect: (rect: WhiteboardRect) => ReactNode;
  /** Drawing is on (Add rectangle): a drag on the board draws a rectangle. */
  drawingRect?: boolean;
  /**
   * Drawing ended: the rectangle drawn (board coordinates, any size: the page decides whether it's big enough), or
   * undefined when Escape, or a cancelled pointer, ended it.
   */
  onDrawEnd?: (box: { x: number; y: number; width: number; height: number } | undefined) => void;
  /** Set to what the page can ask the board. */
  handle?: RefObject<WhiteboardHandle | null>;
  /** The page's buttons for the button bar, before the zoom buttons. */
  barStart?: ReactNode;
  /** Two fingers are down on the board: may they zoom it? (Not while a note is being dragged.) */
  pinchAllowed?: () => boolean;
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

/** Where a press doesn't pan the board: on a note, on a label's text, button or text box, or on a rectangle's outline, handles or buttons. */
const NOT_PANNING = "[data-note-id], .board-label-text, .board-label-menu, .board-label-editor, .board-rect-edge, .board-rect-handle, .board-rect-menu";

/** Sorts by id: labels so ones that overlap stay the same way round, and rectangles so newer ones (later ids) are on top. */
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function Whiteboard({ tabId, notes, placed, renderNote, labels, renderLabel, rects, renderRect, drawingRect, onDrawEnd, handle, barStart, pinchAllowed }: BoardProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => shownNotes(notes, placed), [notes, placed]);
  /** Labels are drawn in id order, so ones that overlap stay the same way round. */
  const shownLabels = useMemo(() => [...labels].sort(byId), [labels]);
  const shownRects = useMemo(() => [...rects].sort(byId), [rects]);
  /** The zoom the board is drawn at, and the same kept where event handlers see it straight away. */
  const [zoom, setZoom] = useState(1);
  const drawnZoom = useRef(1);
  /** The scroll extent the content element is sized to (undefined until the first measurement). */
  const [extent, setExtent] = useState<Box>();
  /** Worked out again when something this can't see changes (the board's size, a picture loading). */
  const [, remeasure] = useReducer((count: number) => count + 1, 0);
  /** Every shown note's size, measured after each render. */
  const sizes = useRef(new Map<number, { width: number; height: number }>());
  /** Every label's size, likewise. */
  const labelSizes = useRef(new Map<string, { width: number; height: number }>());
  /** The board coordinate at the view's top-left, and the zoom: the truth about where we are, kept apart from the DOM. */
  const view = useRef<BoardView | undefined>(undefined);
  /** The view's size (screen pixels) when last measured, for saving the middle of the view as the board goes away. */
  const lastSize = useRef<{ width: number; height: number } | undefined>(undefined);
  /** The scroll position should be set from `view` once the content element has been resized to `extent`. */
  const syncScroll = useRef(false);
  const extentRef = useRef<Box | undefined>(undefined);
  /** The board has been moved on this page: only then is its position this device's to remember. */
  const moved = useRef(false);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const labelsRef = useRef(shownLabels);
  labelsRef.current = shownLabels;
  const rectsRef = useRef(shownRects);
  rectsRef.current = shownRects;

  useImperativeHandle(handle, () => ({
    view: () => {
      const at = view.current;
      if (!at || !scrollRef.current) return undefined;
      return viewBox(at);
    },
    boardPoint: boardPointAt,
    screenArea,
    scrollBy: (dx, dy) => {
      const at = view.current;
      if (at && (dx !== 0 || dy !== 0)) moveView({ x: at.x + dx / at.zoom, y: at.y + dy / at.zoom, zoom: at.zoom }, true);
    },
    zoom: () => view.current?.zoom ?? 1,
  }));

  /** The part of the board a view shows, in board coordinates. */
  function viewBox(at: BoardView): Box {
    const size = viewport();
    return { left: at.x, top: at.y, right: at.x + size.width / at.zoom, bottom: at.y + size.height / at.zoom };
  }

  function screenArea() {
    const element = scrollRef.current;
    if (!element) return undefined;
    const bounds = element.getBoundingClientRect();
    const left = bounds.left + element.clientLeft;
    const top = bounds.top + element.clientTop;
    return { left, top, right: left + element.clientWidth, bottom: top + element.clientHeight };
  }

  /** The shown notes' and the labels' boxes, from their measured sizes, and the rectangles' from their data. */
  function noteBoxes(): Box[] {
    const notes = shownRef.current.map(({ note, x, y }) => {
      const size = sizes.current.get(note.id) ?? { width: WHITEBOARD_NOTE_MAX_WIDTH, height: 0 };
      return { left: x, top: y, right: x + size.width, bottom: y + size.height };
    });
    const labelBoxes = labelsRef.current.map(({ id, x, y }) => {
      const size = labelSizes.current.get(id) ?? { width: 0, height: 0 };
      return { left: x, top: y, right: x + size.width, bottom: y + size.height };
    });
    const rectBoxes = rectsRef.current.map(({ x, y, width, height }) => ({ left: x, top: y, right: x + width, bottom: y + height }));
    return [...notes, ...labelBoxes, ...rectBoxes];
  }

  /** The view's size in screen pixels. */
  function viewport() {
    const element = scrollRef.current!;
    const size = { width: element.clientWidth, height: element.clientHeight };
    lastSize.current = size;
    return size;
  }

  /**
   * Moves the view to `at` (and zoom). The extent for it is worked out; if it, or the zoom, isn't the one drawn,
   * it's drawn and the scroll position follows once it has been. Otherwise `scroll` puts the scroll position there now.
   */
  function moveView(at: BoardView, scroll: boolean) {
    view.current = at;
    moved.current = true;
    remember(at);
    const next = scrollExtent(noteBoxes(), viewBox(at));
    let redraw = false;
    if (!sameBox(next, extentRef.current)) {
      extentRef.current = next;
      setExtent(next);
      redraw = true;
    }
    if (at.zoom !== drawnZoom.current) {
      drawnZoom.current = at.zoom;
      setZoom(at.zoom);
      redraw = true;
    }
    if (redraw) syncScroll.current = true;
    else if (scroll && !syncScroll.current) applyScroll();
  }

  function applyScroll() {
    const element = scrollRef.current;
    const at = view.current;
    const current = extentRef.current;
    if (!element || !at || !current) return;
    element.scrollLeft = (at.x - current.left) * at.zoom;
    element.scrollTop = (at.y - current.top) * at.zoom;
  }

  // Smooth zooming (a wheel, a pinch): only the latest place asked for is shown, once a frame.
  const pending = useRef<BoardView | undefined>(undefined);
  const frame = useRef(0);
  function queueView(at: BoardView) {
    pending.current = at;
    if (frame.current) return;
    frame.current = window.requestAnimationFrame(() => {
      frame.current = 0;
      const next = pending.current;
      pending.current = undefined;
      if (next) moveView(next, true);
    });
  }
  useEffect(() => () => window.cancelAnimationFrame(frame.current), []);

  /** A screen point as an offset from the view's top-left corner. */
  function inView(clientX: number, clientY: number) {
    const area = screenArea()!;
    return { x: clientX - area.left, y: clientY - area.top };
  }

  /** The zoom buttons: zoom to a level keeping the middle of the view where it is. */
  function zoomTo(level: number) {
    const at = pending.current ?? view.current;
    if (!at || !scrollRef.current) return;
    pending.current = undefined;
    const size = viewport();
    moveView(zoomAround(at, { x: size.width / 2, y: size.height / 2 }, level), true);
  }

  /** "Zoom to fit all": every note the board shows, every label and every rectangle, in view, centred, at no more than 100%. */
  function zoomToFit() {
    if (!scrollRef.current) return;
    const fit = fitView(noteBoxes(), viewport());
    if (!fit) return;
    pending.current = undefined;
    moveView(fit, true);
  }

  // Ctrl/Cmd+wheel (and a trackpad pinch, which Chrome, Edge and Firefox send as one) zooms round the pointer;
  // Safari sends a trackpad pinch as gesture events; two fingers on a touch screen pinch. Not passive, so the
  // page itself isn't zoomed (nor scrolled, while pinching).
  const pinchAllowedRef = useRef(pinchAllowed);
  pinchAllowedRef.current = pinchAllowed;
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const latest = () => pending.current ?? view.current;

    function onWheel(event: WheelEvent) {
      const at = latest();
      if (!(event.ctrlKey || event.metaKey) || !at) return;
      event.preventDefault();
      const pixels = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * element!.clientHeight : event.deltaY;
      const delta = Math.max(-WHEEL_MOST, Math.min(WHEEL_MOST, pixels));
      queueView(zoomAround(at, inView(event.clientX, event.clientY), at.zoom * Math.exp(-delta * WHEEL_ZOOM)));
    }

    // Safari's gesture events (not in TypeScript's DOM types): a scale since the gesture started.
    type GestureEvent = Event & { scale: number; clientX: number; clientY: number };
    let gestureZoom: number | undefined;
    function onGestureStart(event: Event) {
      event.preventDefault();
      gestureZoom = latest()?.zoom;
    }
    function onGestureChange(event: Event) {
      event.preventDefault();
      const at = latest();
      const { scale, clientX, clientY } = event as GestureEvent;
      if (!at || gestureZoom === undefined || !Number.isFinite(scale)) return;
      queueView(zoomAround(at, inView(clientX, clientY), gestureZoom * scale));
    }
    function onGestureEnd(event: Event) {
      event.preventDefault();
      gestureZoom = undefined;
    }

    // Two fingers: the zoom follows how far apart they are, and the board point between them stays between them.
    let pinch: { distance: number; zoom: number; board: { x: number; y: number } } | undefined;
    const twoFingers = (touches: TouchList) => {
      const a = touches[0]!;
      const b = touches[1]!;
      return { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), middle: inView((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2) };
    };
    function onTouchStart(event: TouchEvent) {
      const at = latest();
      if (event.touches.length !== 2 || pinch || !at) return;
      if (pinchAllowedRef.current && !pinchAllowedRef.current()) return;
      const { distance, middle } = twoFingers(event.touches);
      if (distance < 1) return;
      pinch = { distance, zoom: at.zoom, board: { x: at.x + middle.x / at.zoom, y: at.y + middle.y / at.zoom } };
      event.preventDefault();
    }
    function onTouchMove(event: TouchEvent) {
      if (!pinch || event.touches.length < 2) return;
      if (event.cancelable) event.preventDefault();
      const { distance, middle } = twoFingers(event.touches);
      const next = clampZoom((pinch.zoom * distance) / pinch.distance);
      queueView({ x: pinch.board.x - middle.x / next, y: pinch.board.y - middle.y / next, zoom: next });
    }
    function onTouchEnd(event: TouchEvent) {
      if (event.touches.length < 2) pinch = undefined;
    }

    element.addEventListener("wheel", onWheel, { passive: false });
    element.addEventListener("gesturestart", onGestureStart);
    element.addEventListener("gesturechange", onGestureChange);
    element.addEventListener("gestureend", onGestureEnd);
    element.addEventListener("touchstart", onTouchStart, { passive: false });
    element.addEventListener("touchmove", onTouchMove, { passive: false });
    element.addEventListener("touchend", onTouchEnd);
    element.addEventListener("touchcancel", onTouchEnd);
    return () => {
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("gesturestart", onGestureStart);
      element.removeEventListener("gesturechange", onGestureChange);
      element.removeEventListener("gestureend", onGestureEnd);
      element.removeEventListener("touchstart", onTouchStart);
      element.removeEventListener("touchmove", onTouchMove);
      element.removeEventListener("touchend", onTouchEnd);
      element.removeEventListener("touchcancel", onTouchEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The handlers only use refs, so attaching them once is enough.
  }, []);

  // Each device's position, written as the board scrolls, a few times a second at most (and once more on leaving).
  const lastWritten = useRef(0);
  const writeTimer = useRef<number | undefined>(undefined);
  function remember(at: BoardView) {
    const wait = lastWritten.current + REMEMBER_MS - Date.now();
    if (wait <= 0) {
      lastWritten.current = Date.now();
      if (lastSize.current) savePosition(tabId, at, lastSize.current);
    } else if (writeTimer.current === undefined) {
      writeTimer.current = window.setTimeout(() => {
        writeTimer.current = undefined;
        lastWritten.current = Date.now();
        if (view.current && lastSize.current) savePosition(tabId, view.current, lastSize.current);
      }, wait);
    }
  }
  useEffect(
    () => () => {
      window.clearTimeout(writeTimer.current);
      if (view.current && moved.current && lastSize.current) savePosition(tabId, view.current, lastSize.current);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The board is a new one for each tab (see the key where it's used).
    [],
  );

  // After every render: measure the notes, find the starting view the first time, and keep the extent right
  // (a note moved, or arrived, or left; the board resized). Then put the scroll position where `view` says.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Meant to run after every render; it only sets state when something differs, so it settles.
  useLayoutEffect(() => {
    const element = scrollRef.current!;
    const measured = new Map<number, { width: number; height: number }>();
    for (const item of element.querySelectorAll<HTMLElement>("[data-note-id]")) {
      measured.set(Number(item.dataset.noteId), { width: item.offsetWidth, height: item.offsetHeight });
    }
    sizes.current = measured;
    const measuredLabels = new Map<string, { width: number; height: number }>();
    for (const item of element.querySelectorAll<HTMLElement>("[data-label-id]")) {
      measuredLabels.set(item.dataset.labelId!, { width: item.offsetWidth, height: item.offsetHeight });
    }
    labelSizes.current = measuredLabels;
    if (!view.current) {
      view.current = loadPosition(tabId, viewport()) ?? { ...startingView(noteBoxes(), viewport()), zoom: 1 };
    }
    const at = view.current;
    const next = scrollExtent(noteBoxes(), viewBox(at));
    let redraw = false;
    if (!sameBox(next, extentRef.current)) {
      extentRef.current = next;
      setExtent(next);
      redraw = true;
    }
    if (at.zoom !== drawnZoom.current) {
      drawnZoom.current = at.zoom;
      setZoom(at.zoom);
      redraw = true;
    }
    if (redraw) {
      syncScroll.current = true;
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
    const was = view.current;
    // Not while the content element is still being resized (the position is put right once it has been).
    if (!current || !was || syncScroll.current) return;
    const at = { x: current.left + element.scrollLeft / was.zoom, y: current.top + element.scrollTop / was.zoom, zoom: was.zoom };
    // Less than a screen pixel out is only the browser rounding the scroll position we set.
    if (Math.abs(at.x - was.x) * was.zoom < 1 && Math.abs(at.y - was.y) * was.zoom < 1) return;
    moveView(at, false);
  }

  /** Panning: a left-button drag starting on empty board (a press on a note doesn't pan). Touch pans by scrolling natively. */
  const pan = useRef<{ pointerId: number; x: number; y: number; from: BoardView } | undefined>(undefined);
  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0 || !view.current) return;
    // A note's menu is drawn in the page's body, but its events still come here through React.
    if (!scrollRef.current?.contains(event.target as Node) || (event.target as Element).closest(NOT_PANNING)) return;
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
    const { from } = start;
    moveView({ x: from.x - (event.clientX - start.x) / from.zoom, y: from.y - (event.clientY - start.y) / from.zoom, zoom: from.zoom }, true);
  }
  function onPointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (pan.current?.pointerId !== event.pointerId) return;
    pan.current = undefined;
    scrollRef.current?.releasePointerCapture(event.pointerId);
  }

  /**
   * Drawing a rectangle (while the page has drawing on): a press anywhere on the board, notes included, starts it,
   * and the pointer is captured. Taken in the capture phase, so nothing on the board sees the press.
   */
  const draw = useRef<{ pointerId: number; from: { x: number; y: number } } | undefined>(undefined);
  /** The rectangle being drawn, in board coordinates. */
  const [draft, setDraft] = useState<{ x: number; y: number; width: number; height: number }>();
  const onDrawEndRef = useRef(onDrawEnd);
  onDrawEndRef.current = onDrawEnd;
  /** The rectangle from where the press started to a point on the screen, in board coordinates. */
  function drawnTo(clientX: number, clientY: number) {
    const start = draw.current;
    const at = boardPointAt(clientX, clientY);
    if (!start || !at) return undefined;
    return { x: Math.min(start.from.x, at.x), y: Math.min(start.from.y, at.y), width: Math.abs(at.x - start.from.x), height: Math.abs(at.y - start.from.y) };
  }
  /** The board coordinate at a point on the screen (as the handle's `boardPoint`). */
  function boardPointAt(clientX: number, clientY: number) {
    const at = view.current;
    const area = screenArea();
    if (!at || !area) return undefined;
    return { x: Math.round(at.x + (clientX - area.left) / at.zoom), y: Math.round(at.y + (clientY - area.top) / at.zoom) };
  }
  function onDrawDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!drawingRect) return;
    // Nothing on the board sees the press, whatever it is.
    event.stopPropagation();
    if (draw.current || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    const element = scrollRef.current!;
    const bounds = element.getBoundingClientRect();
    if (event.clientX >= bounds.left + element.clientLeft + element.clientWidth || event.clientY >= bounds.top + element.clientTop + element.clientHeight) return;
    const from = boardPointAt(event.clientX, event.clientY);
    if (!from) return;
    event.preventDefault();
    element.setPointerCapture(event.pointerId);
    draw.current = { pointerId: event.pointerId, from };
    setDraft({ ...from, width: 0, height: 0 });
  }
  function onDrawMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!draw.current || event.pointerId !== draw.current.pointerId) return;
    event.stopPropagation();
    event.preventDefault();
    setDraft(drawnTo(event.clientX, event.clientY));
  }
  function endDraw(event: ReactPointerEvent<HTMLDivElement>, keep: boolean) {
    if (!draw.current || event.pointerId !== draw.current.pointerId) return;
    event.stopPropagation();
    const box = keep ? drawnTo(event.clientX, event.clientY) : undefined;
    draw.current = undefined;
    if (scrollRef.current?.hasPointerCapture(event.pointerId)) scrollRef.current.releasePointerCapture(event.pointerId);
    setDraft(undefined);
    onDrawEndRef.current?.(box);
  }
  // Escape turns drawing off (ending a rectangle being drawn without adding it), and does nothing else meanwhile.
  useEffect(() => {
    if (!drawingRect) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      const pointerId = draw.current?.pointerId;
      draw.current = undefined;
      if (pointerId !== undefined && scrollRef.current?.hasPointerCapture(pointerId)) scrollRef.current.releasePointerCapture(pointerId);
      setDraft(undefined);
      onDrawEndRef.current?.(undefined);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [drawingRect]);
  // Drawing turned off by the page (its button pressed again) ends a rectangle being drawn.
  useEffect(() => {
    if (drawingRect || !draw.current) return;
    draw.current = undefined;
    setDraft(undefined);
  }, [drawingRect]);

  // The notes are only drawn again when they change, not as the board zooms or scrolls.
  const items = useMemo(
    () =>
      shown.map(({ note, x, y }) => (
        <div key={noteKey(note)} className="whiteboard-item" data-note-id={note.id} style={{ left: x, top: y, maxWidth: WHITEBOARD_NOTE_MAX_WIDTH, minWidth: WHITEBOARD_NOTE_MIN_WIDTH }}>
          {renderNote(note)}
        </div>
      )),
    [shown, renderNote],
  );

  const labelItems = useMemo(
    () =>
      shownLabels.map((label) => (
        <div key={label.id} className="whiteboard-item whiteboard-label-item" data-label-id={label.id} style={{ left: label.x, top: label.y, maxWidth: WHITEBOARD_LABEL_MAX_WIDTH }}>
          {renderLabel(label)}
        </div>
      )),
    [shownLabels, renderLabel],
  );

  const rectItems = useMemo(
    () =>
      shownRects.map((rect) => (
        <div key={rect.id} className="whiteboard-item whiteboard-rect-item" data-rect-id={rect.id} style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}>
          {renderRect(rect)}
        </div>
      )),
    [shownRects, renderRect],
  );

  const left = extent?.left ?? 0;
  const top = extent?.top ?? 0;
  return (
    <>
      <div
        className={drawingRect ? "whiteboard drawing" : "whiteboard"}
        ref={scrollRef}
        data-testid="whiteboard"
        // The notes page's own pinch (the Zoom setting) leaves the board alone: two fingers zoom the board instead.
        data-own-pinch
        onScroll={onScroll}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onPointerDownCapture={onDrawDown}
        onPointerMoveCapture={onDrawMove}
        onPointerUpCapture={(event) => endDraw(event, true)}
        onPointerCancelCapture={(event) => endDraw(event, false)}
        // A handwritten title's picture loading changes its note's size, and so the extent.
        onLoadCapture={remeasure}
      >
        <div className="whiteboard-content" style={{ width: extent ? (extent.right - extent.left) * zoom : 0, height: extent ? (extent.bottom - extent.top) * zoom : 0 }}>
          <div className="whiteboard-layer" style={{ transform: `scale(${zoom}) translate(${-left}px, ${-top}px)`, "--board-zoom": zoom } as CSSProperties}>
            {/* Rectangles first, then labels, so every note is drawn over them (and every label over the rectangles). */}
            <div className="whiteboard-rects">
              {rectItems}
              {draft && <div className="board-rect-draft" style={{ left: draft.x, top: draft.y, width: draft.width, height: draft.height }} />}
            </div>
            {labelItems}
            {items}
          </div>
        </div>
      </div>
      <WhiteboardBar>
        {barStart}
        <ZoomControls
          zoom={zoom}
          onZoomOut={() => zoomTo(zoomStep(view.current?.zoom ?? zoom, -1))}
          onZoomIn={() => zoomTo(zoomStep(view.current?.zoom ?? zoom, 1))}
          onReset={() => zoomTo(1)}
          onFit={zoomToFit}
          canFit={shown.length > 0 || shownLabels.length > 0 || shownRects.length > 0}
        />
      </WhiteboardBar>
    </>
  );
}
