/**
 * Show in hierarchy: a tab's notes as a tree (see Specs/tabs.md). Used by the notes page and by the
 * Conversation's voice commands.
 */
import type { Note } from "./index";

/** A note in a tree: how many parents above it are in the same list. */
export interface TreeEntry {
  note: Note;
  depth: number;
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
