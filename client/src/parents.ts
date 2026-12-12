import { descendantIds, FILTER_ROW_COLLAPSED_ID, FILTER_ROW_LONG_ID, isLongForm, lifetimeOf, LIFETIME_BIN, orderNotes, withoutMarkers, type Category, type Note } from "@nwsnotes/shared";

/**
 * The filter row's "Long" dropdown: one option per long note in the tab, each child long
 * note indented under its parent. It's shown with the tag dropdowns' own component, as a made-up category
 * whose "tags" are the long notes (their ids as tag ids). Its ticks are kept with the row's other
 * choices under this id, which is never a real category's (user categories start at 1, Lifetime is -1,
 * Properties is -1000).
 */
export const LONG_FORM_FILTER_ID = FILTER_ROW_LONG_ID;

/**
 * With Show in hierarchy: the notes whose children are hidden by their caret in the list (shown with a
 * grey tick in the Long filter). Kept with the row's other choices, under this made-up id.
 */
export const LONG_FORM_COLLAPSED_ID = FILTER_ROW_COLLAPSED_ID;

/** A note's title as pills and lists show it: formatting markers taken out, and cut to `max` characters with "…". */
export function shortTitle(note: Note, max: number): string {
  const title = withoutMarkers(note.titleText ?? "");
  return title.length > max ? `${title.slice(0, max - 1)}…` : title;
}

/** A long note in a tree: how many parents above it are in the same list. */
export interface TreeEntry {
  note: Note;
  depth: number;
}

/**
 * Long notes as a tree, in the notes' shared order: each note followed by the long notes under
 * it (indented one more level). A note whose parent isn't among `longForms` is at the top level.
 */
export function longFormTree(longForms: Note[], noteOrder: number[]): TreeEntry[] {
  const ordered = orderNotes(longForms, noteOrder);
  const ids = new Set(ordered.map((note) => note.id));
  const children = new Map<number, Note[]>();
  for (const note of ordered) {
    if (note.parentId !== undefined && ids.has(note.parentId)) children.set(note.parentId, [...(children.get(note.parentId) ?? []), note]);
  }
  const tree: TreeEntry[] = [];
  const placed = new Set<number>();
  const visit = (note: Note, depth: number) => {
    if (placed.has(note.id)) return;
    placed.add(note.id);
    tree.push({ note, depth });
    for (const child of children.get(note.id) ?? []) visit(child, depth + 1);
  };
  for (const note of ordered) if (note.parentId === undefined || !ids.has(note.parentId)) visit(note, 0);
  // Anything left over would be in a loop (the server never allows one): listed at the top level anyway.
  for (const note of ordered) visit(note, 0);
  return tree;
}

/**
 * A list of notes with the Show in hierarchy setting: each note followed by the notes under it, indented
 * one more level, keeping `listed`'s order otherwise. A note goes under its nearest ancestor in the list
 * (its parent, or failing that its parent's parent, and so on, looked up among `all`); with none listed,
 * it stays where it is at the top level. Off, every note is at the top level in `listed`'s order.
 */
export function hierarchyTree(listed: Note[], all: Note[], on: boolean): TreeEntry[] {
  if (!on) return listed.map((note) => ({ note, depth: 0 }));
  const byId = new Map(all.map((note) => [note.id, note]));
  const shown = new Set(listed.map((note) => note.id));
  const shownAncestor = (note: Note): number | undefined => {
    const seen = new Set<number>([note.id]);
    let parentId = note.parentId;
    while (parentId !== undefined && !seen.has(parentId)) {
      if (shown.has(parentId)) return parentId;
      seen.add(parentId);
      parentId = byId.get(parentId)?.parentId;
    }
    return undefined;
  };
  const above = new Map(listed.map((note) => [note.id, shownAncestor(note)]));
  const children = new Map<number, Note[]>();
  for (const note of listed) {
    const parentId = above.get(note.id);
    if (parentId !== undefined) children.set(parentId, [...(children.get(parentId) ?? []), note]);
  }
  const tree: TreeEntry[] = [];
  const placed = new Set<number>();
  const visit = (note: Note, depth: number) => {
    if (placed.has(note.id)) return;
    placed.add(note.id);
    tree.push({ note, depth });
    for (const child of children.get(note.id) ?? []) visit(child, depth + 1);
  };
  for (const note of listed) if (above.get(note.id) === undefined) visit(note, 0);
  // Anything left over would be in a loop (the server never allows one): listed at the top level anyway.
  for (const note of listed) visit(note, 0);
  return tree;
}

/**
 * A hierarchy list with the notes under each collapsed note left out (all the way down), and which of the
 * listed notes have notes under them in the full list (so a caret, collapsed or not).
 */
export function collapseTree(tree: TreeEntry[], collapsed: ReadonlySet<number>): { tree: TreeEntry[]; parents: Set<number> } {
  const parents = new Set<number>();
  const shown: TreeEntry[] = [];
  /** While set, entries deeper than this are under a collapsed note. */
  let hiddenBelow: number | undefined;
  tree.forEach((entry, index) => {
    const hasChildren = (tree[index + 1]?.depth ?? -1) > entry.depth;
    if (hasChildren) parents.add(entry.note.id);
    if (hiddenBelow !== undefined && entry.depth > hiddenBelow) return;
    hiddenBelow = hasChildren && collapsed.has(entry.note.id) ? entry.depth : undefined;
    shown.push(entry);
  });
  return { tree: shown, parents };
}

/** The made-up category the Long dropdown shows: its "tags" are the tree's notes. Other people's notes say whose. */
export function longFormCategory(tree: TreeEntry[]): Category {
  return {
    id: LONG_FORM_FILTER_ID,
    name: "Long",
    multiSelect: true,
    tags: tree.map(({ note }) => ({
      id: note.id,
      name: shortTitle(note, 40),
      ...(note.shared && { ownerName: note.shared.ownerName }),
    })),
  };
}

/**
 * The Long filter's ticks after one option is ticked or unticked. Ticking a note also ticks every
 * long note under it (shown ticked and locked, not stored), so a note under it is never stored
 * as ticked itself; unticking a note unticks them all.
 */
export function toggleLongFormTick(notes: Note[], ticked: number[], noteId: number, tick: boolean): number[] {
  if (!tick) return ticked.filter((id) => id !== noteId);
  const below = descendantIds(notes, noteId);
  return [...ticked.filter((id) => !below.has(id)), noteId];
}

/** Every note shown while these long notes are ticked: them, and everything under them (all the way down). */
export function treeNoteIds(notes: Note[], ticked: number[]): Set<number> {
  const ids = new Set<number>();
  for (const id of ticked) {
    ids.add(id);
    for (const below of descendantIds(notes, id)) ids.add(below);
  }
  return ids;
}

/** A long note's direct child notes, leaving out those in the Bin. */
export function childNotes(notes: Note[], parentId: number): Note[] {
  return notes.filter((note) => note.parentId === parentId && lifetimeOf(note) !== LIFETIME_BIN);
}

/** Long notes that can be parents: every one not in the Bin. */
export function possibleParents(notes: Note[]): Note[] {
  return notes.filter((note) => isLongForm(note) && lifetimeOf(note) !== LIFETIME_BIN);
}
