/*
 * Images pasted into typed long details (see "Pasted images" in Specs/long-form.md).
 *
 * An image is stored apart from the note, as a JPEG, under an id made from its bytes. The details hold
 * only a line of its own naming it and its height in lines of text: "[image:0123456789abcdef 6]". In the
 * long editor's text box that line is followed by one filler line for each further line of the image's
 * height, so the image takes up exactly as many lines there as it's drawn over (see detailsForTextBox).
 */

/** How many hex characters of an image's SHA-256 hash make its id. */
export const IMAGE_ID_LENGTH = 16;
/** The most lines of text an image can be high. */
export const IMAGE_MAX_LINES = 20;
/** The widest an image can be, in lines of text (1.5 times the most it can be high). */
export const IMAGE_MAX_WIDTH_LINES = 30;
/** The most distinct images one long note can have. */
export const MAX_IMAGES_PER_NOTE = 10;
/** The largest an image's JPEG can be, in bytes. */
export const IMAGE_MAX_BYTES = 1024 * 1024;
/** Images are stored at this many pixels for each pixel they take at the app's normal size (100% zoom). */
export const IMAGE_PIXEL_SCALE = 2;
/** A line's height at the app's normal size (16px text with a line height of 1.5), in pixels. */
export const NORMAL_LINE_HEIGHT = 24;

/**
 * What each of an image's lines after the first holds in the long editor's text box: the word joiner, which
 * has no width and draws nothing (and isn't typed by anyone), so the line is just one line high.
 */
export const IMAGE_FILLER = "⁠";

const IMAGE_LINE = new RegExp(`^\\[image:([0-9a-f]{${IMAGE_ID_LENGTH}}) ([1-9][0-9]?)\\]$`);

/** An image's line in long details: its id and how many lines high it is. */
export interface ImageLine {
  id: string;
  lines: number;
}

/** Whether `id` is an image id: 16 lowercase hex characters. */
export function isImageId(id: unknown): id is string {
  return typeof id === "string" && new RegExp(`^[0-9a-f]{${IMAGE_ID_LENGTH}}$`).test(id);
}

/** The image a line of long details is, if it's one: "[image:<id> <lines>]" and nothing else, with 1 to 20 lines. */
export function imageLineOf(line: string): ImageLine | undefined {
  const match = IMAGE_LINE.exec(line);
  if (!match) return undefined;
  const lines = Number(match[2]);
  return lines >= 1 && lines <= IMAGE_MAX_LINES ? { id: match[1]!, lines } : undefined;
}

/** The line that stands for an image in long details. */
export function imageLineText(image: ImageLine): string {
  return `[image:${image.id} ${image.lines}]`;
}

/** An image as the text box holds it: its line, then a filler line for each further line it's high. */
export function imageBlockText(image: ImageLine): string {
  return [imageLineText(image), ...Array.from({ length: image.lines - 1 }, () => IMAGE_FILLER)].join("\n");
}

/** The distinct images long details have, in the order they first come. */
export function imageIdsOf(text: string | undefined): string[] {
  if (!text || !text.includes("[image:")) return [];
  const ids = new Set<string>();
  for (const line of text.split("\n")) {
    const image = imageLineOf(line);
    if (image) ids.add(image.id);
  }
  return [...ids];
}

/** Long details without their images' lines (for searching, and anywhere the text is read rather than shown). */
export function withoutImageLines(text: string): string {
  if (!text.includes("[image:")) return text;
  return text
    .split("\n")
    .filter((line) => !imageLineOf(line))
    .join("\n");
}

/**
 * Long details as the text box holds them: after each image's line, a filler line for each further line it's
 * high. (Ticked boxes are changed too: see detailsForTextBox in index.ts.)
 */
export function withImageFillers(text: string): string {
  if (!text.includes("[image:")) return text;
  return text
    .split("\n")
    .flatMap((line) => {
      const image = imageLineOf(line);
      return image ? [line, ...Array.from({ length: image.lines - 1 }, () => IMAGE_FILLER)] : [line];
    })
    .join("\n");
}

/** The text box's text without its images' filler lines: a line of only fillers goes, with its line break. */
export function withoutImageFillers(text: string): string {
  if (!text.includes(IMAGE_FILLER)) return text;
  return text
    .split("\n")
    .filter((line) => !isFillerLine(line))
    .join("\n");
}

function isFillerLine(line: string): boolean {
  return line.length > 0 && [...line].every((char) => char === IMAGE_FILLER);
}

/**
 * An image's place in the text box's text: from the start of its line to the end of its last filler line
 * ([from, to), not counting the line break after it), with its id and height.
 */
export interface ImageBlock extends ImageLine {
  from: number;
  to: number;
}

/**
 * The images in the text box's text, each with exactly as many filler lines after its line as it's high
 * (less one). An image's line without them (just typed, say) isn't one: it's shown as typed.
 */
export function imageBlocksOf(text: string): ImageBlock[] {
  if (!text.includes("[image:")) return [];
  const blocks: ImageBlock[] = [];
  const lines = text.split("\n");
  let at = 0;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const image = imageLineOf(line);
    if (image && lines.slice(index + 1, index + image.lines).filter((next) => next === IMAGE_FILLER).length === image.lines - 1) {
      let to = at + line.length;
      for (let more = 1; more < image.lines; more++) to += 1 + lines[index + more]!.length;
      blocks.push({ ...image, from: at, to });
      for (let more = 1; more < image.lines; more++) at += lines[index + more]!.length + 1;
      index += image.lines - 1;
    }
    at += line.length + 1;
  }
  return blocks;
}

/**
 * Where a place in the text box's text is in the details as saved (which have no filler lines). A place
 * inside an image's filler lines counts as the end of its line.
 */
export function savedOffsetOf(boxText: string, offset: number): number {
  if (!boxText.includes(IMAGE_FILLER)) return offset;
  let removed = 0;
  let at = 0;
  for (const line of boxText.split("\n")) {
    const end = at + line.length;
    if (isFillerLine(line)) {
      // The line break before it, and the line itself, aren't in the saved text.
      if (offset <= at - 1) break;
      if (offset <= end) return at - 1 - removed;
      removed += line.length + 1;
    } else if (offset <= end) {
      break;
    }
    at = end + 1;
  }
  return offset - removed;
}

/**
 * How many lines high a pasted image is: its own height (in CSS pixels) to the nearest whole line, but at most
 * IMAGE_MAX_LINES, and no wider than IMAGE_MAX_WIDTH_LINES lines or `roomWidth` (the text box's width for text,
 * in CSS pixels): then as many whole lines as fit. At least 1 line.
 */
export function imageLinesFor(size: { width: number; height: number }, lineHeight: number, roomWidth: number): number {
  const own = Math.round(size.height / lineHeight);
  return Math.max(1, Math.min(own, imageMaxLinesFor(size, lineHeight, roomWidth)));
}

/**
 * The most lines high an image of this shape can be: IMAGE_MAX_LINES, and no wider than IMAGE_MAX_WIDTH_LINES
 * lines or `roomWidth` (CSS pixels). At least 1. (The size chosen in the paste and resize pop-up goes up to this.)
 */
export function imageMaxLinesFor(size: { width: number; height: number }, lineHeight: number, roomWidth: number): number {
  const aspect = size.width / Math.max(1, size.height);
  const widest = Math.min(IMAGE_MAX_WIDTH_LINES * lineHeight, roomWidth);
  return Math.max(1, Math.min(IMAGE_MAX_LINES, Math.floor(widest / (lineHeight * aspect))));
}

/**
 * The size (in pixels) an image is stored at: IMAGE_PIXEL_SCALE times its size at the app's normal size for
 * `lines` lines high, but never wider than that allows for IMAGE_MAX_WIDTH_LINES lines, and never bigger than the
 * image itself (`size`, in its own pixels).
 */
export function imageStoredSize(size: { width: number; height: number }, lines: number): { width: number; height: number } {
  const aspect = size.width / Math.max(1, size.height);
  let height = lines * NORMAL_LINE_HEIGHT * IMAGE_PIXEL_SCALE;
  let width = height * aspect;
  const widest = IMAGE_MAX_WIDTH_LINES * NORMAL_LINE_HEIGHT * IMAGE_PIXEL_SCALE;
  if (width > widest) {
    width = widest;
    height = width / aspect;
  }
  const scale = Math.min(1, size.height / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Whether bytes are a JPEG (they start FF D8 FF). */
export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/** The response to a note save refused because its details name images the server doesn't have. */
export interface MissingImagesBody {
  error: string;
  missingImages: string[];
}

/** A change to the text box's text: [from, to) replaced with `insert` (as TextEdit in index.ts). */
interface Edit {
  from: number;
  to: number;
  insert: string;
}

/**
 * A change to the text box's text made safe for its images, so each stays whole, on lines of its own:
 * - a change reaching into an image takes in all of it (it's deleted or replaced whole);
 * - typing or pasting against an image goes on a line of its own, above or below it;
 * - a change that would join a line onto an image's first or last line keeps the line break between them.
 * Returns `edit` itself when it can't harm an image.
 */
export function imageSafeEdit(text: string, edit: Edit): Edit {
  const blocks = imageBlocksOf(text);
  if (blocks.length === 0) return edit;
  let { from, to, insert } = edit;
  for (const block of blocks) {
    if (from === to) {
      // A place inside an image (not at either end) counts as just after it.
      if (from > block.from && from < block.to) from = to = block.to;
    } else if (from < block.to && to > block.from) {
      from = Math.min(from, block.from);
      to = Math.max(to, block.to);
    }
  }
  for (const block of blocks) {
    // An image left starting where the change ends: there must be a line break (or the start) before it.
    if (to === block.from && from <= block.from) {
      const breakBefore = insert !== "" ? insert.endsWith("\n") : from === 0 || text[from - 1] === "\n";
      if (!breakBefore) insert += "\n";
    }
    // An image left ending where the change starts: there must be a line break (or the end) after it.
    if (from === block.to && to >= block.to) {
      const breakAfter = insert !== "" ? insert.startsWith("\n") : to === text.length || text[to] === "\n";
      if (!breakAfter) insert = `\n${insert}`;
    }
  }
  return from === edit.from && to === edit.to && insert === edit.insert ? edit : { from, to, insert };
}

/**
 * Backspace (`backward`) or Delete with nothing selected, at `caret` in the text box's text, next to an
 * image: the change to make instead of the usual one, or undefined to make the usual one.
 * - Backspace at the start of a line just after an image deletes the image (unless the line is empty: then
 *   the empty line goes, except when it's the last line, which stays so there's somewhere to type below it).
 * - Delete at the end of a line just before an image deletes the image (unless the line is empty: then it goes).
 * - Backspace or Delete with the cursor at an image's edge deletes it.
 * `null`: nothing should change.
 */
export function imageDeleteEdit(text: string, caret: number, backward: boolean): Edit | null | undefined {
  for (const block of imageBlocksOf(text)) {
    const whole = (): Edit =>
      text[block.to] === "\n" ? { from: block.from, to: block.to + 1, insert: "" } : { from: Math.max(0, block.from - 1), to: block.to, insert: "" };
    if (backward) {
      if (caret === block.to + 1 && text[block.to] === "\n") {
        const lineEmpty = caret === text.length || text[caret] === "\n";
        if (!lineEmpty) return whole();
        return caret === text.length ? null : undefined;
      }
      if (caret === block.to) return whole();
      if (caret === block.from && block.from > 0) {
        // The line break before it: only an empty line before it goes.
        return block.from >= 2 && text[block.from - 2] !== "\n" ? null : undefined;
      }
    } else {
      if (caret === block.from - 1 && text[caret] === "\n") {
        const lineEmpty = caret === 0 || text[caret - 1] === "\n";
        return lineEmpty ? undefined : whole();
      }
      if (caret === block.from) return whole();
      if (caret === block.to && block.to < text.length) {
        // The line break after it: only an empty line after it goes.
        return text[block.to + 1] === undefined || text[block.to + 1] === "\n" ? undefined : null;
      }
    }
  }
  return undefined;
}

/**
 * Where the cursor should be when it's put at `caret` in the text box's text: never inside an image, nor at the
 * start of its first line or end of its last one when there's a line before or after (where typing would go
 * onto its lines). It goes to the end of the line before the image, or the start of the line after it: before
 * when it came from after the image (`previous`, where it was), otherwise after.
 */
export function caretOutsideImages(text: string, caret: number, previous: number | undefined): number {
  const blocks = imageBlocksOf(text);
  // Images one straight after another: moving past one can land on the next.
  for (let tries = 0; tries <= blocks.length; tries++) {
    const block = blocks.find(
      (b) => (caret > b.from && caret < b.to) || (caret === b.from && b.from > 0) || (caret === b.to && b.to < text.length),
    );
    if (!block) return caret;
    const backwards = previous !== undefined && previous > block.to;
    caret = backwards ? Math.max(0, block.from - 1) : block.to < text.length ? block.to + 1 : block.to;
  }
  return caret;
}

/**
 * The text box's text with any image left broken by a change made without imageSafeEdit (e.g. a word deleted
 * with Ctrl+Backspace, or text dragged) taken out whole: filler lines that aren't an image's, and an image's
 * line followed by some but not all of its filler lines. The change to make, or undefined if nothing's broken.
 */
export function imageRepairEdit(text: string): Edit | undefined {
  if (!text.includes(IMAGE_FILLER)) return undefined;
  const blocks = imageBlocksOf(text);
  const lines = text.split("\n");
  const kept: string[] = [];
  let at = 0;
  let changed = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const block = blocks.find((b) => b.from === at);
    if (block) {
      for (let more = 0; more < block.lines; more++) kept.push(lines[index + more]!);
      for (let more = 0; more < block.lines; more++) at += lines[index + more]!.length + 1;
      index += block.lines - 1;
      continue;
    }
    at += line.length + 1;
    const image = imageLineOf(line);
    if (isFillerLine(line) || (image && image.lines > 1 && lines[index + 1] === IMAGE_FILLER)) {
      changed = true;
      continue;
    }
    kept.push(line);
  }
  if (!changed) return undefined;
  const next = kept.join("\n");
  // The smallest change that turns the text into `next`.
  let start = 0;
  while (start < next.length && start < text.length && next[start] === text[start]) start++;
  let end = 0;
  while (end < next.length - start && end < text.length - start && next[next.length - 1 - end] === text[text.length - 1 - end]) end++;
  return { from: start, to: text.length - end, insert: next.slice(start, next.length - end) };
}
