/* What's kept on a whiteboard tab: places of notes, labels and rectangles (see Specs/whiteboard.md). The board's maths is in whiteboard.ts. */

/**
 * A note placed on a whiteboard tab (Specs/whiteboard.md). A note the tab shows that has none is on the
 * tab's bench. Not in the History.
 */
export interface WhiteboardNote {
  tabId: number;
  noteId: number;
  /** The note's top-left corner, in whole CSS pixels in the board's own space (can be negative). */
  x: number;
  y: number;
  /** Notes are drawn in z order, the highest on top. */
  z: number;
}

/** Body of PUT /api/tabs/:id/whiteboard/:noteId: where the note goes on the board. */
export interface WhiteboardPlaceRequest {
  x: number;
  y: number;
  z: number;
}

/** How far from the origin a whiteboard note's x and y can be, and its z. */
export const WHITEBOARD_COORDINATE_MAX = 1_000_000;
export const WHITEBOARD_Z_MAX = 1_000_000_000;

/** Checks the body of PUT /api/tabs/:id/whiteboard/:noteId. */
export function validateWhiteboardPlace(raw: unknown): { ok: true; place: WhiteboardPlaceRequest } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "Where the note goes on the board is missing." };
  const input = raw as Partial<Record<keyof WhiteboardPlaceRequest, unknown>>;
  for (const [key, max] of [["x", WHITEBOARD_COORDINATE_MAX], ["y", WHITEBOARD_COORDINATE_MAX], ["z", WHITEBOARD_Z_MAX]] as const) {
    const value = input[key];
    if (typeof value !== "number" || !Number.isInteger(value) || Math.abs(value) > max) {
      return { ok: false, error: `"${key}" must be a whole number from -${max} to ${max}.` };
    }
  }
  return { ok: true, place: { x: input.x as number, y: input.y as number, z: input.z as number } };
}

/** How big a whiteboard label's text is: a title (largest and bold), a heading (larger and bold), the list's size, or smaller. */
export type WhiteboardLabelSize = "title" | "heading" | "normal" | "small";

export const WHITEBOARD_LABEL_SIZES: readonly WhiteboardLabelSize[] = ["title", "heading", "normal", "small"];

/**
 * A text label on a whiteboard tab (Specs/whiteboard.md): plain text that belongs to the board, not to any note,
 * drawn under the notes. Not in the History, and only the user's own (like the notes' places).
 */
export interface WhiteboardLabel {
  tabId: number;
  /** Made by the app (a UUID), so a label added offline needs no temporary id. */
  id: string;
  /** The label's top-left corner, in whole board pixels (can be negative). */
  x: number;
  y: number;
  /** Plain text on one line (it wraps when drawn), 1 to `WHITEBOARD_LABEL_MAX` characters. */
  text: string;
  size: WhiteboardLabelSize;
}

/** Body of PUT /api/tabs/:id/whiteboard-labels/:labelId: the whole label. */
export interface WhiteboardLabelRequest {
  x: number;
  y: number;
  text: string;
  size: WhiteboardLabelSize;
}

/** The most characters a whiteboard label's text can have. */
export const WHITEBOARD_LABEL_MAX = 500;

const LABEL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether this is a whiteboard label's id: a UUID. */
export function isWhiteboardLabelId(id: unknown): id is string {
  return typeof id === "string" && LABEL_ID.test(id);
}

/** A label's text as it's saved: line breaks (from pasting, say) become spaces, and it's trimmed. */
export function labelText(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ").trim();
}

/** Checks the body of PUT /api/tabs/:id/whiteboard-labels/:labelId, with its text as it's saved (see `labelText`). */
export function validateWhiteboardLabel(raw: unknown): { ok: true; label: WhiteboardLabelRequest } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "The label is missing." };
  const input = raw as Partial<Record<keyof WhiteboardLabelRequest, unknown>>;
  for (const key of ["x", "y"] as const) {
    const value = input[key];
    if (typeof value !== "number" || !Number.isInteger(value) || Math.abs(value) > WHITEBOARD_COORDINATE_MAX) {
      return { ok: false, error: `"${key}" must be a whole number from -${WHITEBOARD_COORDINATE_MAX} to ${WHITEBOARD_COORDINATE_MAX}.` };
    }
  }
  if (typeof input.text !== "string") return { ok: false, error: '"text" must be text.' };
  const text = labelText(input.text);
  if (text.length === 0) return { ok: false, error: "A label needs some text." };
  if (text.length > WHITEBOARD_LABEL_MAX) return { ok: false, error: `A label can have at most ${WHITEBOARD_LABEL_MAX} characters.` };
  if (!WHITEBOARD_LABEL_SIZES.includes(input.size as WhiteboardLabelSize)) return { ok: false, error: '"size" must be "title", "heading", "normal" or "small".' };
  return { ok: true, label: { x: input.x as number, y: input.y as number, text, size: input.size as WhiteboardLabelSize } };
}

/**
 * A rectangle on a whiteboard tab (Specs/whiteboard.md): a plain outline that belongs to the board, not to any note,
 * drawn under the labels and the notes. Not in the History, and only the user's own (like the labels).
 */
export interface WhiteboardRect {
  tabId: number;
  /** Made by the app (`newWhiteboardItemId`, a version 7 UUID), so sorting by id puts newer rectangles last. */
  id: string;
  /** The top-left corner of the outline's outside edge, in whole board pixels (can be negative). */
  x: number;
  y: number;
  /** Its size, in whole board pixels: at least `WHITEBOARD_RECT_MIN_WIDTH` by `WHITEBOARD_RECT_MIN_HEIGHT`. */
  width: number;
  height: number;
  /** Its fill colour, by name; missing for no fill. */
  fill?: WhiteboardRectFill;
}

/** The fill colours a whiteboard rectangle can have, by name (the app decides how each is drawn). */
export const WHITEBOARD_RECT_FILLS = ["yellow", "green", "blue", "pink", "orange", "purple", "grey", "teal"] as const;
export type WhiteboardRectFill = (typeof WHITEBOARD_RECT_FILLS)[number];

/** Body of PUT /api/tabs/:id/whiteboard-rects/:rectId: the whole rectangle. */
export interface WhiteboardRectRequest {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Missing (or null) for no fill. */
  fill?: WhiteboardRectFill;
}

/** The smallest a whiteboard rectangle can be (board pixels), so there's room for its handles and ellipsis button. */
export const WHITEBOARD_RECT_MIN_WIDTH = 60;
export const WHITEBOARD_RECT_MIN_HEIGHT = 40;

/** Whether this is a whiteboard rectangle's id: a UUID (any version, though the app makes version 7 ones). */
export function isWhiteboardRectId(id: unknown): id is string {
  return typeof id === "string" && LABEL_ID.test(id);
}

/** Checks the body of PUT /api/tabs/:id/whiteboard-rects/:rectId. */
export function validateWhiteboardRect(raw: unknown): { ok: true; rect: WhiteboardRectRequest } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "The rectangle is missing." };
  const input = raw as Partial<Record<keyof WhiteboardRectRequest, unknown>>;
  for (const [key, min] of [["x", -WHITEBOARD_COORDINATE_MAX], ["y", -WHITEBOARD_COORDINATE_MAX], ["width", WHITEBOARD_RECT_MIN_WIDTH], ["height", WHITEBOARD_RECT_MIN_HEIGHT]] as const) {
    const value = input[key];
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > WHITEBOARD_COORDINATE_MAX) {
      return { ok: false, error: `"${key}" must be a whole number from ${min} to ${WHITEBOARD_COORDINATE_MAX}.` };
    }
  }
  const fill = input.fill;
  if (fill !== undefined && fill !== null && !WHITEBOARD_RECT_FILLS.includes(fill as WhiteboardRectFill)) {
    return { ok: false, error: `"fill" must be one of ${WHITEBOARD_RECT_FILLS.map((name) => `"${name}"`).join(", ")}, or missing for no fill.` };
  }
  return {
    ok: true,
    rect: {
      x: input.x as number,
      y: input.y as number,
      width: input.width as number,
      height: input.height as number,
      ...(typeof fill === "string" && { fill: fill as WhiteboardRectFill }),
    },
  };
}

/**
 * A new id for something on a whiteboard: a version 7 UUID (RFC 9562), which starts with the time in milliseconds, so
 * ids sort in the order they were made (to the millisecond; ones made in the same millisecond sort by chance).
 * `random` fills its bytes with random ones (`crypto.getRandomValues` in the app); `now` is for tests.
 */
export function newWhiteboardItemId(random: (bytes: Uint8Array) => void, now = Date.now()): string {
  const bytes = new Uint8Array(16);
  random(bytes);
  let time = Math.max(0, Math.floor(now));
  for (let index = 5; index >= 0; index--) {
    bytes[index] = time % 256;
    time = Math.floor(time / 256);
  }
  bytes[6] = 0x70 | (bytes[6]! & 0x0f);
  bytes[8] = 0x80 | (bytes[8]! & 0x3f);
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
