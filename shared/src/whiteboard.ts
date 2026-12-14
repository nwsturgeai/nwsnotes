/*
 * Whiteboard tabs' board maths (Specs/whiteboard.md): the scrolling extent, the starting view, placing notes and
 * zooming. Boxes and views are in the board's own coordinates (CSS pixels at 100%; the origin is arbitrary).
 */

/** A rectangle in board coordinates: `right` and `bottom` are the far edges. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The widest a note on the board is, and the narrowest it's drawn. */
export const WHITEBOARD_NOTE_MAX_WIDTH = 200;

/** How wide a text label can be (board pixels): longer text wraps. */
export const WHITEBOARD_LABEL_MAX_WIDTH = 400;
export const WHITEBOARD_NOTE_MIN_WIDTH = 80;

/** The smallest box holding every box given, or undefined for none. */
export function boundingBox(boxes: readonly Box[]): Box | undefined {
  if (boxes.length === 0) return undefined;
  return {
    left: Math.min(...boxes.map((box) => box.left)),
    top: Math.min(...boxes.map((box) => box.top)),
    right: Math.max(...boxes.map((box) => box.right)),
    bottom: Math.max(...boxes.map((box) => box.bottom)),
  };
}

/**
 * How far the board scrolls: the bounding box of the shown notes together with the current view, plus a
 * margin of half the view's width and height on each side, so you can always scroll from where you are to
 * the furthest note in any direction. Whole pixels, rounded outwards.
 */
export function scrollExtent(notes: readonly Box[], view: Box): Box {
  const all = boundingBox([...notes, view])!;
  const marginX = (view.right - view.left) / 2;
  const marginY = (view.bottom - view.top) / 2;
  return {
    left: Math.floor(all.left - marginX),
    top: Math.floor(all.top - marginY),
    right: Math.ceil(all.right + marginX),
    bottom: Math.ceil(all.bottom + marginY),
  };
}

/**
 * Where a board first opens when this device has no saved position: the view's top-left corner, with the
 * view centred on the notes (their bounding box), or on the origin when there are none.
 */
export function startingView(notes: readonly Box[], size: { width: number; height: number }): { x: number; y: number } {
  const around = boundingBox(notes);
  const centreX = around ? (around.left + around.right) / 2 : 0;
  const centreY = around ? (around.top + around.bottom) / 2 : 0;
  return { x: Math.round(centreX - size.width / 2), y: Math.round(centreY - size.height / 2) };
}

/** Whether two boxes are the same (or both missing). */
export function sameBox(a: Box | undefined, b: Box | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;
}

/** How far a new note is nudged down and right for each note already at the spot it would take. */
export const WHITEBOARD_NUDGE = 16;

/**
 * Where a new note goes: its centre at the centre of the current view (so its top-left is half its size
 * up and left of that), nudged down and right by `WHITEBOARD_NUDGE` for each note already at exactly that
 * spot, so notes added one after another fan out instead of hiding each other. `taken`: the places
 * (top-left corners) of the notes already on the board. Whole pixels.
 */
export function newNotePlace(view: Box, size: { width: number; height: number }, taken: readonly { x: number; y: number }[]): { x: number; y: number } {
  let x = Math.round((view.left + view.right) / 2 - size.width / 2);
  let y = Math.round((view.top + view.bottom) / 2 - size.height / 2);
  while (taken.some((other) => other.x === x && other.y === y)) {
    x += WHITEBOARD_NUDGE;
    y += WHITEBOARD_NUDGE;
  }
  return { x, y };
}

/** The z that puts a note on top of the ones given (1 when there are none). */
export function topZ(placed: readonly { z: number }[]): number {
  return placed.length === 0 ? 1 : Math.max(...placed.map((place) => place.z)) + 1;
}

/**
 * The z that brings a note to the front of the others on its board (`placed`, which may include it): one above
 * the highest of the others, or its own z when it's already above them all (so it isn't raised for nothing).
 */
export function frontZ(placed: readonly { noteId: number; z: number }[], noteId: number, current?: number): number {
  const others = placed.filter((place) => place.noteId !== noteId).map((place) => place.z);
  if (others.length === 0) return current ?? 1;
  const top = Math.max(...others);
  return current !== undefined && current > top ? current : top + 1;
}

/** The z that sends a note to the back of the others on its board: one below the lowest of them, or its own z when it's already below them all. */
export function backZ(placed: readonly { noteId: number; z: number }[], noteId: number, current?: number): number {
  const others = placed.filter((place) => place.noteId !== noteId).map((place) => place.z);
  if (others.length === 0) return current ?? 1;
  const bottom = Math.min(...others);
  return current !== undefined && current < bottom ? current : bottom - 1;
}

/** The least and most a board can be zoomed (1 is 100%). */
export const WHITEBOARD_ZOOM_MIN = 0.25;
export const WHITEBOARD_ZOOM_MAX = 2;

/** The levels the Zoom in and Zoom out buttons step through. */
export const WHITEBOARD_ZOOM_STEPS: readonly number[] = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

/** A zoom kept within the limits (100% for anything that isn't a number). */
export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(WHITEBOARD_ZOOM_MAX, Math.max(WHITEBOARD_ZOOM_MIN, zoom));
}

/**
 * The next step from `zoom` in a direction (1 in, -1 out): from a step, the one beyond it; from a level between
 * two steps, the next step that way. At the end of the steps, it stays there.
 */
export function zoomStep(zoom: number, direction: 1 | -1): number {
  // Levels within a hair of a step count as that step (a smooth zoom rarely lands exactly on one).
  const near = (step: number) => Math.abs(step - zoom) < 0.005;
  if (direction > 0) return WHITEBOARD_ZOOM_STEPS.find((step) => step > zoom && !near(step)) ?? WHITEBOARD_ZOOM_MAX;
  return [...WHITEBOARD_ZOOM_STEPS].reverse().find((step) => step < zoom && !near(step)) ?? WHITEBOARD_ZOOM_MIN;
}

/** Where a board is looking: the board coordinate at the view's top-left, and its zoom. */
export interface BoardView {
  x: number;
  y: number;
  zoom: number;
}

/**
 * The view after zooming to `zoom` while keeping still the board point under `point` (screen pixels from the
 * view's top-left corner): that board point is under the same screen point afterwards.
 */
export function zoomAround(view: BoardView, point: { x: number; y: number }, zoom: number): BoardView {
  const next = clampZoom(zoom);
  const boardX = view.x + point.x / view.zoom;
  const boardY = view.y + point.y / view.zoom;
  return { x: boardX - point.x / next, y: boardY - point.y / next, zoom: next };
}

/** The space (screen pixels) "Zoom to fit all" leaves round the notes. */
export const WHITEBOARD_FIT_MARGIN = 24;

/**
 * "Zoom to fit all": the view that shows every one of the notes, centred on them, with `WHITEBOARD_FIT_MARGIN`
 * screen pixels round them. It never zooms in past 100%, and not out past the least zoom (where the notes may
 * then not all fit, but are still centred). Undefined when there are no notes. `size`: the view in screen pixels.
 */
export function fitView(notes: readonly Box[], size: { width: number; height: number }): BoardView | undefined {
  const around = boundingBox(notes);
  if (!around) return undefined;
  const width = Math.max(1, around.right - around.left);
  const height = Math.max(1, around.bottom - around.top);
  const room = (screen: number) => Math.max(1, screen - 2 * WHITEBOARD_FIT_MARGIN);
  const zoom = clampZoom(Math.min(1, room(size.width) / width, room(size.height) / height));
  const centreX = (around.left + around.right) / 2;
  const centreY = (around.top + around.bottom) / 2;
  return { x: centreX - size.width / zoom / 2, y: centreY - size.height / zoom / 2, zoom };
}
