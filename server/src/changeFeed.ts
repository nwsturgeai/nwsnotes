import { randomUUID } from "node:crypto";
import type { Snapshot } from "./persist.js";

/** The parts of a notebook, apart from its notes, that a change can touch. */
export type NotebookPart = Exclude<keyof Snapshot, "notes">;

/** One change saved to one notebook. */
interface FeedEntry {
  seq: number;
  notebook: number;
  /** The ids of the notes added, changed or removed, and of those whose own tags on a shared note changed (`sharedNoteTags`). */
  noteIds: number[];
  /** The other parts that changed. */
  parts: NotebookPart[];
  /** The notebook was put back from the database or replaced wholesale (the tests' reset): anything may have changed. */
  reset?: true;
}

/** What changed in some notebooks since a cursor, or "full" when that can't be told and everything must be loaded again. */
export type FeedChanges = "full" | { noteIds: Set<number>; parts: Map<number, Set<NotebookPart>> };

/** How many changes are kept, across all notebooks: a page further behind than that loads everything again. */
const KEPT = 5000;

/**
 * Changes since a cursor (see Specs/offline-and-updates.md, "Only what changed"): every change saved to a notebook is
 * numbered, in the order they're saved, and the recent ones are kept here in memory, so a page that's up to date to
 * some number can be sent only the notes that changed since. A cursor is the server's own id (made when it starts, so
 * a cursor from before a restart is never trusted) and a number.
 *
 * Changes made elsewhere than in a notebook that still change what someone sees (who a tag is shared with, a
 * person's or team's name) are a barrier: every cursor from before it needs everything again. They're rare.
 */
export class ChangeFeed {
  private readonly serverId = randomUUID();
  private seq = 0;
  private entries: FeedEntry[] = [];
  /** Cursors up to this number can't be answered: older changes have been forgotten, or a barrier was passed. */
  private floor = 0;

  /** Where the data is up to now, for a page about to be sent it. */
  cursor(): string {
    return `${this.serverId}.${this.seq}`;
  }

  /** Records a change saved to a notebook, from how it was before to how it is after. */
  recordChange(notebook: number, before: Snapshot, after: Snapshot): void {
    const noteIds = changedIds(before.notes, after.notes, (note) => note.id);
    for (const id of changedIds(before.sharedNoteTags, after.sharedNoteTags, (row) => row.noteId)) if (!noteIds.includes(id)) noteIds.push(id);
    const parts = (Object.keys(after) as (keyof Snapshot)[]).filter(
      (key): key is NotebookPart => key !== "notes" && key !== "sharedNoteTags" && !same(before[key], after[key]),
    );
    if (noteIds.length === 0 && parts.length === 0) return;
    this.add({ seq: ++this.seq, notebook, noteIds, parts });
  }

  /** A notebook was loaded again or replaced wholesale: pages showing it load everything again. */
  recordReset(notebook: number): void {
    this.add({ seq: ++this.seq, notebook, noteIds: [], parts: [], reset: true });
  }

  /** Something outside the notebooks that changes what people see changed: every page loads everything again. */
  barrier(): void {
    this.floor = ++this.seq;
    this.entries = [];
  }

  /**
   * What changed in these notebooks after `cursor`, up to where the data is now (`cursor()`, read first: a change
   * saved meanwhile may be sent twice, which does no harm, but is never missed).
   */
  changesSince(cursor: string, notebooks: ReadonlySet<number>): FeedChanges {
    const seq = this.seqOf(cursor);
    if (seq === undefined || seq < this.floor) return "full";
    const noteIds = new Set<number>();
    const parts = new Map<number, Set<NotebookPart>>();
    for (let i = this.entries.length - 1; i >= 0 && this.entries[i]!.seq > seq; i--) {
      const entry = this.entries[i]!;
      if (!notebooks.has(entry.notebook)) continue;
      if (entry.reset) return "full";
      for (const id of entry.noteIds) noteIds.add(id);
      if (entry.parts.length === 0) continue;
      const set = parts.get(entry.notebook) ?? new Set<NotebookPart>();
      for (const part of entry.parts) set.add(part);
      parts.set(entry.notebook, set);
    }
    return { noteIds, parts };
  }

  /** The number in a cursor this server made, or undefined (another server's, from before a restart, or not one). */
  private seqOf(cursor: string): number | undefined {
    const dot = cursor.lastIndexOf(".");
    if (dot < 0 || cursor.slice(0, dot) !== this.serverId) return undefined;
    const seq = Number(cursor.slice(dot + 1));
    return Number.isInteger(seq) && seq >= 0 && seq <= this.seq ? seq : undefined;
  }

  private add(entry: FeedEntry): void {
    this.entries.push(entry);
    if (this.entries.length > KEPT) {
      const dropped = this.entries.splice(0, this.entries.length - KEPT);
      this.floor = Math.max(this.floor, dropped[dropped.length - 1]!.seq);
    }
  }
}

/**
 * The ids of items added, removed or changed between two lists. A save replaces only the items it changes, keeping
 * the others as the same objects, so an item that's a different object is taken as changed.
 */
function changedIds<T>(before: readonly T[], after: readonly T[], idOf: (item: T) => number): number[] {
  if (before === after) return [];
  const old = new Map(before.map((item) => [idOf(item), item]));
  const ids: number[] = [];
  for (const item of after) {
    const id = idOf(item);
    if (old.get(id) !== item) ids.push(id);
    old.delete(id);
  }
  ids.push(...old.keys());
  return ids;
}

/**
 * Whether a part is unchanged. Lists are compared item by item, as some are made afresh on every save (the whiteboard
 * rows are filtered and sorted again whenever the notes change) while keeping the same items.
 */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((item, index) => item === b[index]);
}
