/* Notes: their shape, order and changes, parents and children, and checking titles, details and due dates. */

import { imageIdsOf, MAX_IMAGES_PER_NOTE } from "./images";
import type { NoteShare } from "./sharing";
import type { Tab, TabPlacement } from "./tabs";
import type { Category } from "./tags";
import type { Template } from "./templates";
import type { Check } from "./validation";
import type { WhiteboardLabel, WhiteboardNote, WhiteboardRect } from "./whiteboardItems";

/** A single note, as stored on the server and sent to the website. */
export interface Note {
  /** Unique id assigned by the server, starting at 1. */
  id: number;
  /** Set on typed notes. Exactly one of titleText and titleImage is set. */
  titleText?: string;
  /** Set on handwritten notes: a PNG data URL, at 2× pixel density. */
  titleImage?: string;
  /** ISO 8601, UTC, set by the server. */
  createdDateTime: string;
  /** ISO 8601, UTC, set by the server. */
  lastModifiedDateTime: string;
  /**
   * ISO 8601, UTC: when the note's tags (Lifetime included) were last set or really changed. Set by
   * the server, or the time of a change made offline.
   */
  tagsChangedDateTime: string;
  /** Ids of the note's tags. Tag ids are unique across all categories. */
  tagIds: number[];
  /**
   * Long notes have exactly one of detailsText (at most 10,000 characters) or detailsImage
   * (a PNG data URL); having one is what makes a note long. Both start empty ("").
   */
  detailsText?: string;
  /** Handwritten details: the first page. Any further pages are in detailsMorePages. */
  detailsImage?: string;
  /**
   * Handwritten details' pages after the first, in order, each a PNG data URL or "" (a blank page).
   * Only with detailsImage, and left out when there's just the one page; at most MAX_DETAILS_PAGES - 1.
   */
  detailsMorePages?: string[];
  /**
   * For a child note: its parent's id, a long note in the same notebook. Any note can have one,
   * long notes included, so long notes can form a tree (never a loop).
   */
  parentId?: number;
  /**
   * The id of the user who added the note: its owner, or someone a tag is shared with who added it in
   * the owner's notebook. Set by the server; missing on notes added before it was recorded.
   */
  createdByUserId?: number;
  /** ISO 8601, UTC: when the note is due. Regular and long notes. */
  dueDateTime?: string;
  /** The note has a due date but no reminder ("Remind me?" unticked): no push reminder, and no alert on its Google Calendar event. */
  noReminder?: true;
  /** A Waiting note goes back to Active when its due date is reached ("Note returns from 'Waiting' when due?" ticked). */
  returnWhenDue?: true;
  /** The due date `returnWhenDue` has been dealt with for (or that was already past when set), so it happens once. Set by the server. */
  returnedFor?: string;
  /**
   * From an all-day event in Google Calendar (see Specs/google-calendar.md): its event stays all-day
   * while the note is due at 20:00 (UK time). Set by the server, and dropped when the time changes.
   */
  allDay?: true;
  /** The due date a reminder has been sent for (or that was already past when set), so it's sent once. Set by the server. */
  reminderSentFor?: string;
  /**
   * ISO 8601, UTC: when the note was moved to the Bin. Set by the server on every Bin note (and only on
   * them); the note is deleted once it has been in the Bin for the owner's `binDays` (see Me).
   */
  binnedDateTime?: string;
  /**
   * The random id the page sent when adding the note. An add sent again with the same one (e.g. an
   * offline add retried after its reply was lost) returns this note instead of making a second.
   */
  clientId?: string;
  /**
   * Only on another user's note in a recipient's view (GET /api/notes): whose it is, and what the
   * recipient may do with it. Never stored. Such a note's `tagIds` hold only the tags shared with the
   * recipient (and its Lifetime).
   */
  shared?: NoteShare;
  /**
   * Only in its owner's view (GET /api/notes) of a note away from its creator's notebook (see Specs/sharing.md, "Moving your
   * own notes into a shared tag"): who created it, and which of its tags are shared with them (only the creator can take
   * off the last of those). Never stored.
   */
  creator?: NoteCreator;
}

/** Who created a note that's away from their notebook, as its owner sees it. */
export interface NoteCreator {
  userId: number;
  name: string;
  /** The note's tags that are shared with its creator. */
  tagIds: number[];
}

/** Longest `clientId` the server accepts. */
export const CLIENT_ID_MAX_LENGTH = 64;

export function isLongForm(note: Note): boolean {
  return note.detailsText !== undefined || note.detailsImage !== undefined;
}

/**
 * Whether `ancestorId` is `noteId`'s parent, its parent's parent, and so on up the chain (among `notes`).
 * A note can't be given a parent that is itself or one of its own descendants, which would make a loop.
 */
export function isAncestor(notes: readonly Note[], ancestorId: number, noteId: number): boolean {
  const byId = new Map(notes.map((note) => [note.id, note]));
  const seen = new Set<number>();
  let parentId = byId.get(noteId)?.parentId;
  while (parentId !== undefined && !seen.has(parentId)) {
    if (parentId === ancestorId) return true;
    seen.add(parentId);
    parentId = byId.get(parentId)?.parentId;
  }
  return false;
}

/** The ids of every note below `noteId` (its children, their children, and so on), among `notes`. */
export function descendantIds(notes: readonly Note[], noteId: number): Set<number> {
  const children = new Map<number, number[]>();
  for (const note of notes) {
    if (note.parentId !== undefined) children.set(note.parentId, [...(children.get(note.parentId) ?? []), note.id]);
  }
  const found = new Set<number>();
  const queue = [...(children.get(noteId) ?? [])];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (found.has(id) || id === noteId) continue;
    found.add(id);
    queue.push(...(children.get(id) ?? []));
  }
  return found;
}

/** Body of PUT /api/notes/order: the shared order of the notes, for every tab. */
export interface NoteOrderRequest {
  noteOrder: number[];
  /**
   * Edit-order mode with Show in hierarchy: the note dragged, and its new parent (a long note's id,
   * or null for the top level), saved in the same change as the order.
   */
  parent?: { noteId: number; parentId: number | null };
}

/** Reply to PUT /api/notes/order: the order saved, and the note given a new parent, if one was. */
export interface NoteOrderResponse {
  noteOrder: number[];
  note?: Note;
}

/** Notes in the shared order: those in `noteOrder` first (in that order), then the rest as given (creation order). */
export function orderNotes<T extends { id: number }>(notes: T[], noteOrder: number[]): T[] {
  const position = new Map(noteOrder.map((id, index) => [id, index]));
  const listed = notes.filter((note) => position.has(note.id));
  listed.sort((a, b) => position.get(a.id)! - position.get(b.id)!);
  return [...listed, ...notes.filter((note) => !position.has(note.id))];
}

/** Response of GET /api/notes. */
export interface NotesData {
  notes: Note[];
  categories: Category[];
  tabs: Tab[];
  /** Where the built-in "All" tab shows. */
  allTabPlacement: TabPlacement;
  /** Whether the built-in "All" tab shows child notes under their parents (Show in hierarchy). */
  allTabHierarchy: boolean;
  /** The shared order of the notes, used by every tab ("All" included); notes not in it follow, oldest first. */
  noteOrder: number[];
  /** The notes placed on whiteboard tabs (only notes in `notes`); each tab's other notes are on its bench. */
  whiteboards: WhiteboardNote[];
  /** The text labels on whiteboard tabs, sorted by tab, then id. */
  whiteboardLabels: WhiteboardLabel[];
  /** The rectangles on whiteboard tabs, sorted by tab, then id (so older first). */
  whiteboardRects: WhiteboardRect[];
  /** The notebook's templates (see Specs/templates.md). Missing from data saved on a device before templates existed. */
  templates?: Template[];
}

/**
 * Header of GET /api/notes: where its data is up to, for asking for only what changed since (GET /api/notes/changes,
 * see Specs/offline-and-updates.md, "Only what changed").
 */
export const NOTES_CURSOR_HEADER = "X-Notes-Cursor";

/**
 * Response of GET /api/notes/changes?since=<cursor>: the notes added or changed since the cursor (as GET /api/notes
 * has them), the ids of those gone (deleted, or no longer shared with the user), and each other part of
 * GET /api/notes that changed, whole. `full`: that can't be told (the server restarted, the cursor is too old, or who
 * sees what changed), so everything must be loaded again.
 */
export type NotesChanges =
  | { full: true }
  | ({ full?: undefined; cursor: string; notes: Note[]; removedNoteIds: number[] } & Partial<Omit<NotesData, "notes">>);

/** When a note was created, in milliseconds (0 if it can't be read), for keeping notes in the order they were made. */
function createdMs(note: { createdDateTime: string }): number {
  const ms = Date.parse(note.createdDateTime);
  return Number.isNaN(ms) ? 0 : ms;
}

/** Notes oldest first by creation time, as GET /api/notes sends them, so unordered notes show newest last. Ties keep their order. */
export function byCreation<T extends { createdDateTime: string }>(notes: T[]): T[] {
  return notes
    .map((note, index) => ({ note, index, ms: createdMs(note) }))
    .sort((a, b) => a.ms - b.ms || a.index - b.index)
    .map((entry) => entry.note);
}

/**
 * `data` with `changes` applied (not `full`): changed notes replace theirs where they are, notes gone are taken out,
 * and new ones go in by creation time (after any made at the same time), so the notes stay in GET /api/notes's order.
 */
export function withNotesChanges(data: NotesData, changes: Extract<NotesChanges, { cursor: string }>): NotesData {
  const { full: _full, cursor: _cursor, notes: changed, removedNoteIds, ...parts } = changes;
  const gone = new Set(removedNoteIds);
  const byId = new Map(changed.map((note) => [note.id, note]));
  const notes = data.notes.filter((note) => !gone.has(note.id)).map((note) => {
    const next = byId.get(note.id);
    if (next) byId.delete(note.id);
    return next ?? note;
  });
  for (const note of byCreation([...byId.values()])) {
    const ms = createdMs(note);
    let at = notes.length;
    while (at > 0 && createdMs(notes[at - 1]!) > ms) at--;
    notes.splice(at, 0, note);
  }
  return { ...data, ...parts, notes };
}

/**
 * Makes one shared note order from tabs' own orders (as they were kept before the order was shared),
 * taking the tabs in their order: each tab's order is kept wherever it doesn't conflict with a tab above.
 * Each note not yet placed goes straight after the nearest note before it in that tab's order that is
 * already placed, or, if none is, straight before the first one after it that is (else at the end).
 */
export function mergeNoteOrders(orders: number[][]): number[] {
  const merged: number[] = [];
  const placed = new Set<number>();
  for (const order of orders) {
    const ids = [...new Set(order)];
    ids.forEach((id, index) => {
      if (placed.has(id)) return;
      const before = ids.slice(0, index).findLast((other) => placed.has(other));
      const after = ids.slice(index + 1).find((other) => placed.has(other));
      if (before !== undefined) merged.splice(merged.indexOf(before) + 1, 0, id);
      else if (after !== undefined) merged.splice(merged.indexOf(after), 0, id);
      else merged.push(id);
      placed.add(id);
    });
  }
  return merged;
}

/** A new note's title: typed text or a handwritten image. */
export type NoteTitle = { titleText: string; titleImage?: never } | { titleImage: string; titleText?: never };

/** A long note's details: typed text or a drawing (either may be empty). */
export type NoteDetails =
  | { detailsText: string; detailsImage?: never; detailsMorePages?: never }
  | { detailsImage: string; detailsMorePages?: string[]; detailsText?: never };

/**
 * Body of POST /api/notes and PUT /api/notes/:id. Details make it a long note;
 * parentId makes it a child of a long note (in the same notebook). On a PUT, null takes it out of
 * its parent and leaving it out keeps the parent it has. Also POST only: clientId (see
 * Note), and createdDateTime for a note created offline (used if it's valid and not in the future).
 * Both: tagsChangedDateTime, when the tags were changed offline (used the same way), and
 * dueDateTime (leaving it out of a PUT clears it), with noReminder: true for a due date without a reminder
 * (leaving it out of a PUT turns the reminder on) and returnWhenDue: true for a Waiting note to go back to
 * Active when it's due (leaving it out of a PUT turns that off). waitNow: true, with returnWhenDue, also makes
 * the note Waiting in the same change (the due-date pop-up's "Wait now"); it's only sent once, by that save.
 */
export type NewNoteRequest = NoteTitle & {
  tagIds: number[];
  parentId?: number | null;
  dueDateTime?: string;
  noReminder?: boolean;
  returnWhenDue?: boolean;
  waitNow?: boolean;
  clientId?: string;
  createdDateTime?: string;
  tagsChangedDateTime?: string;
  /**
   * PUT only: the note's lastModifiedDateTime when the edit started. If the note has changed since, the
   * edit is refused (412) rather than replacing that change. Left out (offline changes, or "keep mine"
   * after a refusal), the edit replaces whatever is there.
   */
  baseModifiedDateTime?: string;
  /**
   * PUT only, for the notebook's own note that is New, Active or in a custom Active state: Active, or one of the
   * notebook's custom Active states (the editor's Lifetime dropdown). Left out, the note keeps its Lifetime.
   */
  lifetime?: number;
} & (NoteDetails | { detailsText?: never; detailsImage?: never; detailsMorePages?: never });

/** A stylus note: a handwritten title, or a long note with handwritten details (even while they're still empty). */
export function isStylusNote(note: Pick<Note, "titleImage" | "detailsImage">): boolean {
  return note.titleImage !== undefined || note.detailsImage !== undefined;
}

/** Handwritten details' pages, in order (each a PNG data URL, or "" for a blank page); empty for other notes. */
export function detailsPagesOf(note: Pick<Note, "detailsImage" | "detailsMorePages">): string[] {
  return note.detailsImage === undefined ? [] : [note.detailsImage, ...(note.detailsMorePages ?? [])];
}

/**
 * How long a long note is, for its "Long" pill: handwritten details' pages (blank ones included), or
 * typed details' lines as typed (split at each line break, ignoring blank lines at the end; 0 when
 * empty). Undefined for a regular note.
 */
export function longNoteSize(note: Pick<Note, "detailsText" | "detailsImage" | "detailsMorePages">): { count: number; unit: "pages" | "lines" } | undefined {
  if (note.detailsImage !== undefined) return { count: detailsPagesOf(note).length, unit: "pages" };
  if (note.detailsText === undefined) return undefined;
  const lines = note.detailsText.split("\n");
  while (lines.length > 0 && (lines[lines.length - 1] ?? "").trim() === "") lines.pop();
  return { count: lines.length, unit: "lines" };
}

export const TITLE_MAX_LENGTH = 500;

/**
 * The title a new long note starts with in stylus mode (see Specs/long-form.md): the tab's name, then the
 * local date and time, as "<tab> YYYYMMDD HH:mm".
 */
export function suggestedLongNoteTitle(tabName: string, at: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const date = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}`;
  return `${tabName} ${date} ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/**
 * Trims and checks a note title.
 * Returns the cleaned title, or an error message if it isn't allowed.
 */
export function validateTitle(raw: unknown): { ok: true; title: string } | { ok: false; error: string } {
  if (typeof raw !== "string") {
    return { ok: false, error: "The note title must be text." };
  }
  const title = raw.trim();
  if (title.length === 0) {
    return { ok: false, error: "The note title can't be empty." };
  }
  if (title.length > TITLE_MAX_LENGTH) {
    return {
      ok: false,
      error: `The note title is ${title.length} characters long; the maximum is ${TITLE_MAX_LENGTH}.`,
    };
  }
  return { ok: true, title };
}

const PNG_DATA_URL_PREFIX = "data:image/png;base64,";
/** Every PNG starts with the same 8 bytes, which are "iVBORw0KGgo" in base64. */
const PNG_BASE64_START = "iVBORw0KGgo";
/** Maximum length of a handwritten title's data URL, in characters. */
export const TITLE_IMAGE_MAX_LENGTH = 200 * 1024;

/** Maximum length of a long note's details drawing (data URL), in characters. */
export const DETAILS_IMAGE_MAX_LENGTH = 2 * 1024 * 1024;
/** The most pages handwritten details can have. Each page is one image, of up to DETAILS_IMAGE_MAX_LENGTH. */
export const MAX_DETAILS_PAGES = 10;
export const DETAILS_TEXT_MAX_LENGTH = 10_000;

/** Checks a handwritten image: a PNG data URL within the size limit. `what` is e.g. "The handwritten note". */
export function validateTitleImage(raw: unknown, maxLength = TITLE_IMAGE_MAX_LENGTH, what = "The handwritten note"): Check<string> {
  if (typeof raw !== "string" || !raw.startsWith(PNG_DATA_URL_PREFIX)) {
    return { ok: false, error: `${what} must be a PNG image.` };
  }
  const base64 = raw.slice(PNG_DATA_URL_PREFIX.length);
  if (!base64.startsWith(PNG_BASE64_START) || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    return { ok: false, error: `${what} must be a PNG image.` };
  }
  if (raw.length > maxLength) {
    const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);
    return { ok: false, error: `${what} is too large (${kb(raw.length)}); the maximum is ${kb(maxLength)}.` };
  }
  return { ok: true, value: raw };
}

/**
 * Checks a long note's details, if any: exactly one of detailsText or detailsImage, either of
 * which may be empty. Handwritten details may also have detailsMorePages (more pages, each an image or
 * empty). Returns undefined details for a regular note.
 */
export function validateNoteDetails(body: unknown): { ok: true; details?: NoteDetails } | { ok: false; error: string } {
  const { detailsText, detailsImage, detailsMorePages } = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if (detailsText !== undefined && detailsImage !== undefined) {
    return { ok: false, error: "A long note has typed or handwritten details, not both." };
  }
  if (detailsMorePages !== undefined && detailsImage === undefined) {
    return { ok: false, error: "Only handwritten details can have more than one page." };
  }
  if (detailsText !== undefined) {
    if (typeof detailsText !== "string") return { ok: false, error: "The details must be text." };
    if (detailsText.length > DETAILS_TEXT_MAX_LENGTH) {
      return {
        ok: false,
        error: `The details are ${detailsText.length} characters long; the maximum is ${DETAILS_TEXT_MAX_LENGTH}.`,
      };
    }
    const images = imageIdsOf(detailsText).length;
    if (images > MAX_IMAGES_PER_NOTE) {
      return { ok: false, error: `The details have ${images} images; the most a note can have is ${MAX_IMAGES_PER_NOTE}.` };
    }
    return { ok: true, details: { detailsText } };
  }
  if (detailsImage !== undefined) {
    const first = checkDetailsPage(detailsImage, "The handwritten details");
    if (!first.ok) return first;
    if (detailsMorePages === undefined) return { ok: true, details: { detailsImage: first.value } };
    if (!Array.isArray(detailsMorePages)) return { ok: false, error: "The handwritten details' pages must be a list." };
    if (detailsMorePages.length > MAX_DETAILS_PAGES - 1) {
      return { ok: false, error: `The handwritten details have ${detailsMorePages.length + 1} pages; the most is ${MAX_DETAILS_PAGES}.` };
    }
    const more: string[] = [];
    for (const [index, page] of detailsMorePages.entries()) {
      const check = checkDetailsPage(page, `Page ${index + 2} of the handwritten details`);
      if (!check.ok) return check;
      more.push(check.value);
    }
    return { ok: true, details: more.length > 0 ? { detailsImage: first.value, detailsMorePages: more } : { detailsImage: first.value } };
  }
  return { ok: true };
}

/** One page of handwritten details: empty, or a PNG data URL within the size limit. */
function checkDetailsPage(raw: unknown, what: string): Check<string> {
  return raw === "" ? { ok: true, value: "" } : validateTitleImage(raw, DETAILS_IMAGE_MAX_LENGTH, what);
}

/**
 * Checks a note's due date, if any: a valid date-time, returned as ISO 8601 UTC, whether it has no
 * reminder (`noReminder: true`) and whether a Waiting note goes back to Active when it's due
 * (`returnWhenDue: true`). Both only with a due date.
 */
export function validateDueDate(
  body: unknown,
): { ok: true; dueDateTime?: string; noReminder?: true; returnWhenDue?: true; waitNow?: true } | { ok: false; error: string } {
  const { dueDateTime, noReminder, returnWhenDue, waitNow } = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  for (const [name, value] of [["noReminder", noReminder], ["returnWhenDue", returnWhenDue], ["waitNow", waitNow]] as const) {
    if (value !== undefined && value !== null && typeof value !== "boolean") return { ok: false, error: `"${name}" must be true or false.` };
  }
  if (dueDateTime === undefined || dueDateTime === null) return { ok: true };
  const ms = typeof dueDateTime === "string" ? Date.parse(dueDateTime) : NaN;
  if (Number.isNaN(ms)) return { ok: false, error: "The due date must be a valid date and time." };
  return {
    ok: true,
    dueDateTime: new Date(ms).toISOString(),
    ...(noReminder === true && { noReminder: true as const }),
    ...(returnWhenDue === true && { returnWhenDue: true as const }),
    // "Wait now" only comes with a due date that returns the note from Waiting.
    ...(waitNow === true && returnWhenDue === true && { waitNow: true as const }),
  };
}

/** Checks a new note's title: exactly one of typed text or a handwritten image. */
export function validateNoteTitle(body: unknown): { ok: true; title: NoteTitle } | { ok: false; error: string } {
  const { titleText, titleImage } = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if (titleText !== undefined && titleImage !== undefined) {
    return { ok: false, error: "A note can have typed text or a handwritten image, not both." };
  }
  if (titleImage !== undefined) {
    const image = validateTitleImage(titleImage);
    return image.ok ? { ok: true, title: { titleImage: image.value } } : image;
  }
  if (titleText === undefined) {
    return { ok: false, error: "A note needs typed text or a handwritten image." };
  }
  const text = validateTitle(titleText);
  return text.ok ? { ok: true, title: { titleText: text.title } } : text;
}
