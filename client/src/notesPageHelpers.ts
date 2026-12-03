/*
 * Helpers for the notes page (NotesPage.tsx) that need no React: what a tab's notes show, search,
 * due-date styling, and the rules for notes added with tags shared with you.
 */
import { allows, isLifetimeTag, tagLabel, type Category, type Note, type Tab } from "@nwsnotes/shared";
import type { Due } from "./DueDateDialog";
import type { TreeEntry } from "./parents";
import type { TagSelection } from "./TagPickers";

/** The tags a tab filters on alone in their category (left off its notes' pills, as every note there has them). */
export function aloneTagIds(filters: Tab["categories"]): number[] {
  return filters.filter((filter) => filter.tagIds.length === 1).map((filter) => filter.tagIds[0]!);
}

/** How far each level of Show in hierarchy indents a child note's title and pills (rem). */
export const HIERARCHY_INDENT = 1.5;

/** Each note's indent in a hierarchy list, by id (only those indented at all). */
export function treeDepths(tree: TreeEntry[]): Map<number, number> {
  return new Map(tree.filter(({ depth }) => depth > 0).map(({ note, depth }) => [note.id, depth]));
}

/** A note's tags as dropdown selections: category id -> tag ids. */
export function selectionFor(note: Note, categories: Category[]): TagSelection {
  return Object.fromEntries(
    categories.map((category) => [
      category.id,
      category.tags.filter((tag) => note.tagIds.includes(tag.id)).map((tag) => tag.id),
    ]),
  );
}

/**
 * Search: whether every word appears (ignoring case) in the note's typed title or typed long-form
 * details. With words to find, a handwritten title never matches. No words: every note matches.
 */
export function matchesSearch(note: Note, words: string[]): boolean {
  if (words.length === 0) return true;
  if (note.titleText === undefined) return false;
  const text = `${note.titleText}\n${note.detailsText ?? ""}`.toLowerCase();
  return words.every((word) => text.includes(word));
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** How a due date stands out: red and bold once past; still to come, black (not grey), and bold within the next week. */
export function dueClass(iso: string, now: number): string {
  const due = Date.parse(iso);
  return due < now ? "overdue" : due - now < WEEK_MS ? "due-soon" : "due-later";
}

/** Whose notebook a note is in, for choosing its parent: its owner's if it's shared with you, otherwise yours (undefined). */
export function noteOwner(note: Note): { id: number; name: string } | undefined {
  return note.shared ? { id: note.shared.ownerId, name: note.shared.ownerName } : undefined;
}

/** Whose notebook a new note with these tags goes in: the owner of a tag shared with you, if it has one, otherwise yours. */
export function tagsOwner(tagIds: number[], categories: Category[]): { id: number; name: string } | undefined {
  const shared = categories.find((category) => category.shared)?.tags.find((tag) => tagIds.includes(tag.id));
  return shared?.ownerId !== undefined ? { id: shared.ownerId, name: shared.ownerName ?? "its owner" } : undefined;
}

/**
 * Why a new note with these tags can't be added, if it has tags shared with you: it goes in their
 * owner's notebook, so it can only have tags shared by that one person, all ones you may edit, and no
 * due date (only the owner sets those). The server checks the same.
 */
export function sharedNoteProblem(tagIds: number[], categories: Category[], dueDate: Due | undefined): string | undefined {
  const shared = categories.find((category) => category.shared)?.tags.filter((tag) => tagIds.includes(tag.id)) ?? [];
  if (shared.length === 0) return undefined;
  if (shared.length !== tagIds.filter((id) => !isLifetimeTag(id)).length) {
    return "A note with a tag shared with you can't also have your own tags.";
  }
  if (new Set(shared.map((tag) => tag.ownerId)).size > 1) return "A note can only have tags shared with you by one person.";
  const readOnly = shared.find((tag) => tag.permission === undefined || !allows(tag.permission, "edit"));
  if (readOnly) return `"${tagLabel(readOnly)}" is shared with you to read only, so you can't add notes to it.`;
  if (dueDate) return `Only ${shared[0]!.ownerName ?? "its owner"} can set due dates on their notes.`;
  return undefined;
}
