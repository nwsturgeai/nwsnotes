/*
 * Helpers for the notes page (NotesPage.tsx) that need no React: what a tab's notes show, search,
 * due-date styling, and the rules for notes added with tags shared with you.
 */
import { allows, tagLabel, withoutMarkers, type Category, type Note, type Tab } from "@nwsnotes/shared";
import type { Due } from "./DueDateDialog";
import type { TreeEntry } from "./parents";
import type { TagSelection } from "./TagPickers";

/** Why a button is greyed out while there's no connection. */
export const OFFLINE_HINT = "Not available offline";

/** Why adding notes waits while a new long note has no title yet. */
export const LONG_FORM_TITLE_FIRST = "Set the long note's title first";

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

/** Search: in shared, as the voice commands use it too. */
export { matchesSearch } from "@nwsnotes/shared";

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
 * owner's notebook, so its shared tags must all be that one person's, all ones you may edit, and it can't
 * have a due date (only the owner sets those). Your own tags can go on it too (they stay yours). The server
 * checks the same.
 */
export function sharedNoteProblem(tagIds: number[], categories: Category[], dueDate: Due | undefined): string | undefined {
  const shared = categories.find((category) => category.shared)?.tags.filter((tag) => tagIds.includes(tag.id)) ?? [];
  if (shared.length === 0) return undefined;
  if (new Set(shared.map((tag) => tag.ownerId)).size > 1) return "A note can only have tags shared with you by one person.";
  const readOnly = shared.find((tag) => tag.permission === undefined || !allows(tag.permission, "edit"));
  if (readOnly) return `"${tagLabel(readOnly)}" is shared with you to read only, so you can't add notes to it.`;
  if (dueDate) return `Only ${shared[0]!.ownerName ?? "its owner"} can set due dates on their notes.`;
  return undefined;
}

/**
 * What saving a note with these tags does to where it lives (see Specs/sharing.md, "Moving your own notes into a shared
 * tag"): your own note given tags shared with you moves to their owner's notebook ("move"); a note of yours in someone
 * else's notebook left with none of their tags comes back ("takeBack"). Undefined when it stays where it is. `tagNames`
 * are the shared tags concerned (those it's given, or those it loses).
 */
export function noteMoveOf(
  note: Note,
  tagIds: number[],
  categories: Category[],
): { kind: "move" | "takeBack"; ownerName: string; tagNames: string[] } | undefined {
  const sharedTags = categories.find((category) => category.shared)?.tags ?? [];
  if (!note.shared) {
    const chosen = sharedTags.filter((tag) => tagIds.includes(tag.id));
    if (chosen.length === 0) return undefined;
    return { kind: "move", ownerName: chosen[0]!.ownerName ?? "its owner", tagNames: chosen.map((tag) => tag.name) };
  }
  if (!note.shared.yours || sharedTags.some((tag) => tagIds.includes(tag.id))) return undefined;
  const losing = sharedTags.filter((tag) => note.tagIds.includes(tag.id));
  return { kind: "takeBack", ownerName: note.shared.ownerName, tagNames: losing.map((tag) => tag.name) };
}

/** "Shopping", "Shopping and Reading", "Shopping, Reading and Home". */
function namesList(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The question and explanation asked before a note moves to someone else's notebook, or comes back. */
export function noteMoveQuestion(note: Note, move: { kind: "move" | "takeBack"; ownerName: string; tagNames: string[] }): { message: string; details: string } {
  const title = note.titleText !== undefined ? `"${withoutMarkers(note.titleText)}"` : "this note";
  const owner = move.ownerName;
  const tags = namesList(move.tagNames);
  return move.kind === "move"
    ? {
        message: `Move ${title} to ${owner}'s notebook?`,
        details: `${owner}, and everyone ${owner} shares ${tags} with, will see it. Only you can take it back, by removing ${tags}.`,
      }
    : { message: `Take ${title} back from ${owner}?`, details: `${owner} and the people ${owner} shares ${tags} with will no longer see it.` };
}

/** For the owner editing a note away from its creator's notebook: its last tag shared with the creator, which only they can take off. */
export function creatorTagLock(note: Note | undefined): { ids: ReadonlySet<number>; hint: string } | undefined {
  if (!note?.creator || note.creator.tagIds.length !== 1) return undefined;
  const name = note.creator.name;
  return { ids: new Set(note.creator.tagIds), hint: `Only ${name} can remove this tag, as it's ${name}'s note.` };
}

/** Whether you may edit (or delete) a note: always your own; one shared with you, if its owner lets you. */
export function mayChange(note: Note, needed: "edit" | "delete"): boolean {
  return !note.shared || allows(note.shared.permission, needed);
}
