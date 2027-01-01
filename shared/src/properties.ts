import { isLongForm, type Note } from "./notes";
import type { Category } from "./tags";

/**
 * The "Properties" rules: about a note itself rather than its tags. A tab can use them in its own filter
 * (`Tab.properties`), and the filter row has them as a dropdown. Both are shown with the tag dropdowns'
 * own component, as a made-up category whose "tags" are the rules. Its id is never a real category's
 * (user categories start at 1, Lifetime is -1).
 */
export const PROPERTIES_CATEGORY_ID = -1000;

export const PROPERTY_LONG_FORM = 1;
export const PROPERTY_DUE_SET = 2;
export const PROPERTY_DUE_TODAY = 3;
export const PROPERTY_OVERDUE = 4;
export const PROPERTY_HAS_PARENT = 5;
export const PROPERTY_HAS_CHILDREN = 6;
export const PROPERTY_CREATED_RECENTLY = 7;
export const PROPERTY_MODIFIED_RECENTLY = 8;

/**
 * How many hours back "Created recently" and "Modified recently" look: each user's setting, from 1 to
 * 720 (30 days), 24 until they change it.
 */
export const RECENT_HOURS_DEFAULT = 24;
export const RECENT_HOURS_MIN = 1;
export const RECENT_HOURS_MAX = 720;

/** A number of hours for "recently", if `raw` is valid (a whole number from RECENT_HOURS_MIN to RECENT_HOURS_MAX). */
export function validRecentHours(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= RECENT_HOURS_MIN && raw <= RECENT_HOURS_MAX ? raw : undefined;
}

export const RECENT_HOURS_RULE = `The number of hours must be a whole number from ${RECENT_HOURS_MIN} to ${RECENT_HOURS_MAX}.`;

export const PROPERTIES_CATEGORY: Category = {
  id: PROPERTIES_CATEGORY_ID,
  name: "Properties",
  multiSelect: true,
  tags: [
    { id: PROPERTY_LONG_FORM, name: "Long" },
    { id: PROPERTY_HAS_PARENT, name: "Has a parent note" },
    { id: PROPERTY_HAS_CHILDREN, name: "Has any child notes" },
    { id: PROPERTY_DUE_SET, name: "Due date set" },
    { id: PROPERTY_DUE_TODAY, name: "Due today" },
    { id: PROPERTY_OVERDUE, name: "Overdue" },
    { id: PROPERTY_CREATED_RECENTLY, name: "Created recently" },
    { id: PROPERTY_MODIFIED_RECENTLY, name: "Modified recently" },
  ],
};

/** The next local midnight after `now` (ms). */
function nextMidnight(now: number): number {
  const date = new Date(now);
  date.setHours(24, 0, 0, 0);
  return date.getTime();
}

/**
 * What the rules are checked against: the time (ms), the ids of the notes that have child notes, every
 * note's parent (undefined for none), by its id, so a tab's parent notes can be followed down, and how
 * many hours back "recently" goes (RECENT_HOURS_DEFAULT when missing).
 */
export type PropertyContext = {
  now: number;
  parentIds: ReadonlySet<number>;
  parentOf: ReadonlyMap<number, number | undefined>;
  recentHours?: number;
};

/** Whether an ISO time is within the last `hours` hours of `now` (a time ahead of `now`, from a clock a little fast, counts). */
function isRecent(dateTime: string, now: number, hours: number): boolean {
  const time = Date.parse(dateTime);
  return !Number.isNaN(time) && time >= now - hours * 3_600_000;
}

/** The ids of the notes some other note in `notes` sits inside (for "Has any child notes"). */
export function parentNoteIds(notes: readonly Note[]): Set<number> {
  return new Set(notes.flatMap((note) => (note.parentId === undefined ? [] : [note.parentId])));
}

/** Whether a note passes one property rule. */
export function noteHasProperty(note: Note, property: number, { now, parentIds, recentHours = RECENT_HOURS_DEFAULT }: PropertyContext): boolean {
  const due = note.dueDateTime === undefined ? undefined : Date.parse(note.dueDateTime);
  switch (property) {
    case PROPERTY_LONG_FORM:
      return isLongForm(note);
    case PROPERTY_HAS_PARENT:
      return note.parentId !== undefined;
    case PROPERTY_HAS_CHILDREN:
      return parentIds.has(note.id);
    case PROPERTY_DUE_SET:
      return due !== undefined;
    case PROPERTY_DUE_TODAY:
      return due !== undefined && due < nextMidnight(now);
    case PROPERTY_OVERDUE:
      return due !== undefined && due < now;
    case PROPERTY_CREATED_RECENTLY:
      return isRecent(note.createdDateTime, now, recentHours);
    case PROPERTY_MODIFIED_RECENTLY:
      return isRecent(note.lastModifiedDateTime, now, recentHours);
    default:
      return false;
  }
}

/**
 * Each rule's box goes empty, ticked, crossed, then empty again. A ticked rule's id is stored as it is,
 * a crossed one's as its negative (-1 for "not long").
 *
 * With nothing ticked every note passes; otherwise any ticked rule will do, like the tag dropdowns. A
 * crossed rule then leaves out every note it matches.
 */
export function noteMatchesProperties(note: Note, properties: number[], context: PropertyContext): boolean {
  const ticked = properties.filter((id) => id > 0);
  return (
    (ticked.length === 0 || ticked.some((property) => noteHasProperty(note, property, context))) &&
    !properties.some((id) => id < 0 && noteHasProperty(note, -id, context))
  );
}

/**
 * What the rules are checked against, for `notes` (all of them, so it's known which have child notes),
 * with the user's hours for "recently".
 */
export function propertyContextOf(notes: readonly Note[], now = Date.now(), recentHours = RECENT_HOURS_DEFAULT): PropertyContext {
  return { now, parentIds: parentNoteIds(notes), parentOf: new Map(notes.map((note) => [note.id, note.parentId])), recentHours };
}

/**
 * Whether a note is one of a tab's parent notes (`Tab.parents`), or under one at any depth. Parents that
 * no longer exist (deleted, or not shared any more) are ignored; with none left, every note passes.
 */
export function noteUnderParents(note: Pick<Note, "id">, parents: readonly number[] | undefined, { parentOf }: PropertyContext): boolean {
  const existing = (parents ?? []).filter((id) => parentOf.has(id));
  if (existing.length === 0) return true;
  const seen = new Set<number>();
  for (let id: number | undefined = note.id; id !== undefined && !seen.has(id); id = parentOf.get(id)) {
    if (existing.includes(id)) return true;
    seen.add(id);
  }
  return false;
}

/** The ticked and crossed rules that still exist, in the dropdown's order (a rule is never both). */
export function validProperties(chosen: number[] | undefined): number[] {
  return PROPERTIES_CATEGORY.tags.flatMap((tag) => (chosen?.includes(tag.id) ? [tag.id] : chosen?.includes(-tag.id) ? [-tag.id] : []));
}
