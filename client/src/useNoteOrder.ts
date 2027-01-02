/*
 * The notes' shared order (Specs/notes.md): where a note may go in a list that's sorted or drawn as a tree, and saving
 * its new place. The drags themselves are in useListReorder.ts (one tab) and useColumnReorder.ts (side by side).
 */
import { useRef } from "react";
import { orderNotes, sortGroupOf, type Category, type Note } from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { useAppStatus } from "./appStatusContext";
import { useNotebook } from "./notebookContext";
import { extendUndo, offerUndo } from "./undo";
import type { SetNotice } from "./useNotice";
import type { NoteListView } from "./NoteItem";
import { movingWith, treeDropChoice, treeDropOrder, withParent, type TreeDropChoice } from "./treeDrop";

export interface NoteOrderInput {
  /** The one-tab list's notes, and the category it's sorted by, if it is. */
  visibleNotes: Note[];
  sortCategory: Category | undefined;
  setNotice: SetNotice;
}

export type NoteOrder = ReturnType<typeof useNoteOrder>;

export function useNoteOrder({ visibleNotes, sortCategory, setNotice }: NoteOrderInput) {
  const { notes, noteOrder, onNoteUpdated, onNoteOrderChanged, onNotesChanged } = useNotebook();
  const { onSessionExpired } = useAppStatus();
  /** The list as it was when a drag started: live updates don't change what's shown until the drop. */
  const dragList = useRef<Note[]>(undefined);

  /**
   * On a tab sorted by `category`: the nearest place to `target` (an index among the `listed` notes other
   * than this one) that keeps the note among the notes of its own group. `tagIds`: the tags it will
   * have there, if not its own (dragged into another column). Not sorted: `target` as it is.
   */
  function withinGroup(noteId: number, target: number, listed: Note[], category: Category | undefined, tagIds?: number[]): number {
    const note = notes.find((n) => n.id === noteId) ?? listed.find((n) => n.id === noteId);
    if (!category || !note) return target;
    const group = sortGroupOf(note, category, tagIds);
    const groups = listed.filter((n) => n.id !== noteId).map((n) => sortGroupOf(n, category));
    const first = groups.findIndex((g) => g >= group);
    const after = groups.findIndex((g) => g > group);
    const low = first < 0 ? groups.length : first;
    const high = after < 0 ? groups.length : after;
    return Math.min(Math.max(target, low), high);
  }

  /**
   * Whether a note is already at the top (or bottom) of the list, or of its group in a sorted list. Drawn as
   * a tree, of the notes inside the same note (its siblings), which is where the move buttons take it.
   */
  function atEndOfGroup(note: Note, end: "top" | "bottom", list: NoteListView): boolean {
    const index = list.listed.findIndex((n) => n.id === note.id);
    const depth = list.depths?.get(note.id) ?? 0;
    const step = end === "top" ? -1 : 1;
    let next: Note | undefined;
    for (let i = index + step; i >= 0 && i < list.listed.length; i += step) {
      const other = list.listed[i]!;
      const otherDepth = list.depths?.get(other.id) ?? 0;
      if (otherDepth < depth) break;
      if (otherDepth === depth) {
        next = other;
        break;
      }
    }
    if (!next) return true;
    return list.sortCategory !== undefined && sortGroupOf(next, list.sortCategory) !== sortGroupOf(note, list.sortCategory);
  }

  /**
   * In a list drawn as a tree: where note `noteId`, dragged to `target` among `listed` (the notes as listed
   * when the drag started, without the notes inside it), would land at the level nearest `wanted`.
   */
  function treeChoiceAt(noteId: number, listed: Note[], depths: ReadonlyMap<number, number> | undefined, target: number, wanted: number) {
    const note = notes.find((n) => n.id === noteId);
    if (!note) return undefined;
    const moving = movingWith(notes, noteId);
    const others = listed.filter((other) => !moving.has(other.id));
    return { note, others, depths, target, choice: treeDropChoice(note, others, depths, target, wanted, notes) };
  }

  /**
   * Saves a note dropped in a list drawn as a tree: its new place in the shared order and, if it changes,
   * its new parent, in one change. Shown at once; reverted if it fails. Nothing if neither changes.
   */
  async function saveTreeDrop({ note, others, depths, target, choice }: { note: Note; others: Note[]; depths: ReadonlyMap<number, number> | undefined; target: number; choice: TreeDropChoice }) {
    if (!choice.chosen) {
      setNotice({ text: choice.refused ?? "The note can't go there.", error: true });
      return;
    }
    const next = treeDropOrder(note, others, depths, target, choice.chosen.depth, notes, noteOrder);
    const parentChanged = choice.parentId !== note.parentId;
    if (!parentChanged && next.join() === orderNotes(notes, noteOrder).map((n) => n.id).join()) return;
    onNoteOrderChanged(next);
    if (parentChanged) onNoteUpdated(withParent(note, choice.parentId));
    try {
      const saved = await api.setNoteOrder({
        noteOrder: next,
        ...(parentChanged && { parent: { noteId: note.id, parentId: choice.parentId ?? null } }),
      });
      if (saved.note) onNoteUpdated(saved.note);
      offerUndo(saved);
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The note wasn't moved: ${error instanceof Error ? error.message : String(error)}`, error: true });
      onNotesChanged();
    }
  }

  /** Every note's id in the shared order (unordered notes after, oldest first), without `leaving`. */
  function fullOrderWithout(leaving: number): number[] {
    return orderNotes(notes, noteOrder)
      .map((note) => note.id)
      .filter((id) => id !== leaving);
  }

  /**
   * The shared order with the note moved to `target` among the other notes `listed`: straight after the
   * listed note above it (or before the first one). Notes not listed keep their places. On a list sorted
   * by `category`, where the note above is in another group (the note is going to the top of its own),
   * it goes straight before the note below instead, so it comes first among its group. `tagIds`: the
   * tags it will have, if not its own.
   */
  function orderWith(noteId: number, target: number, listed: Note[], category?: Category, tagIds?: number[]): number[] {
    const others = listed.filter((note) => note.id !== noteId);
    const order = fullOrderWithout(noteId);
    const above = others[target - 1];
    const below = others[target];
    const note = notes.find((n) => n.id === noteId);
    const sameGroup = (other: Note) => !category || !note || sortGroupOf(other, category) === sortGroupOf(note, category, tagIds);
    const anchor = above && (!below || sameGroup(above)) ? order.indexOf(above.id) + 1 : below ? order.indexOf(below.id) : 0;
    const at = anchor < 0 ? order.length : anchor;
    return [...order.slice(0, at), noteId, ...order.slice(at)];
  }

  /**
   * Saves the shared order with the note moved to `target` among the other listed notes: straight after
   * the listed note above it (or before the first one). Notes this tab or its filters don't show keep
   * their places, and every note is in the saved order. Shown at once; reverted if it fails.
   */
  async function dropNote(noteId: number, target: number, listed: Note[] = dragList.current ?? visibleNotes, category = sortCategory) {
    const next = orderWith(noteId, target, listed, category);
    onNoteOrderChanged(next);
    try {
      offerUndo(await api.setNoteOrder({ noteOrder: next }));
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The new order wasn't saved: ${error instanceof Error ? error.message : String(error)}`, error: true });
      onNotesChanged();
    }
  }

  /**
   * Edit-order mode's buttons: moves a note to the top or the bottom of the listed notes (of its group, on
   * a sorted tab), and saves the order. `category`: what the list is sorted by, if it is.
   */
  function moveToEnd(noteId: number, end: "top" | "bottom", listed: Note[], category: Category | undefined) {
    // Not a drag, so the order is worked out from the list as it is now.
    dragList.current = undefined;
    void dropNote(noteId, withinGroup(noteId, end === "top" ? 0 : listed.length - 1, listed, category), listed, category);
  }

  /**
   * Puts a just-added note at the top of the tab: straight before the first note the tab lists (or at the
   * very front if it lists none), shown at once, then the shared order is saved in the background.
   * `save` false: a note still being saved in the background (a temporary id) is only shown there, until
   * `saveAddedAtTop` saves the order once it has its real id.
   */
  function addToTopOfTab(note: Note, save = true) {
    const order = fullOrderWithout(note.id);
    const listed = visibleNotes.filter((other) => other.id !== note.id);
    const first = listed[0];
    // On a sorted tab, before the earliest listed note in the shared order, so it's first in its group.
    const at = sortCategory && listed.length > 0
      ? Math.min(order.length, ...listed.map((other) => order.indexOf(other.id)).filter((index) => index >= 0))
      : first
        ? Math.max(0, order.indexOf(first.id))
        : 0;
    const next = [...order.slice(0, at), note.id, ...order.slice(at)];
    onNoteOrderChanged(next);
    if (save) saveOrderAfterAdd(next, note);
  }

  /**
   * A note added at the top while it was saved in the background (`tempId`) now is (`saved`): the order shown,
   * with its real id, is saved. If a reload has taken its place away meanwhile, it's put at the top again.
   * Works whether or not what's shown has taken the real id yet.
   */
  function saveAddedAtTop(tempId: number, saved: Note) {
    if (!noteOrder.includes(tempId) && !noteOrder.includes(saved.id)) {
      addToTopOfTab(saved);
      return;
    }
    const next = orderNotes(notes, noteOrder)
      .map((note) => (note.id === tempId ? saved.id : note.id))
      .filter((id, index, order) => order.indexOf(id) === index);
    onNoteOrderChanged(next);
    saveOrderAfterAdd(next, saved);
  }

  /** Saves the order with a just-added note at the top, as part of the Undo offered for adding it. */
  function saveOrderAfterAdd(next: number[], note: Note) {
    api.setNoteOrder({ noteOrder: next }).then((saved) => extendUndo(note, saved), (error: unknown) => {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The note was added at the bottom: ${error instanceof Error ? error.message : String(error)}`, error: true });
      onNotesChanged();
    });
  }

  return { dragList, withinGroup, atEndOfGroup, treeChoiceAt, saveTreeDrop, orderWith, dropNote, moveToEnd, addToTopOfTab, saveAddedAtTop };
}
