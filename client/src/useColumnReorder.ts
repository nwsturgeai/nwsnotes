/*
 * Side by side: dragging notes within a column or into another (Specs/notes.md), and hiding the notes under one in its
 * column. What a column lists and how far it has scrolled hold still meanwhile.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { NOTE_CHANGED_ELSEWHERE, type Note } from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { afterSaved } from "./offline";
import { useAppStatus } from "./appStatusContext";
import { useNotebook } from "./notebookContext";
import { offerUndo } from "./undo";
import type { SetNotice } from "./useNotice";
import { useColumnDrag } from "./columnDrag";
import type { SideBySideView } from "./NotesPage";
import { describeTabMoveChange } from "./TabMoveDialog";
import { isTemporaryTabId } from "./temporaryTabs";
import { movingWith, treeDropOrder, withParent } from "./treeDrop";
import type { NoteListing } from "./useNoteListing";
import type { NoteOrder } from "./useNoteOrder";
import type { TabMoves } from "./useTabMoves";

export interface ColumnReorderInput extends Pick<NoteListing, "columnNotes" | "columnDepths" | "columnCollapse" | "sortCategoryOf"> {
  order: NoteOrder;
  tabMoves: TabMoves;
  /** Side-by-side tabs, when they're showing. */
  sideBySide: SideBySideView | undefined;
  /** Each tab's collapsed notes, and hiding or showing the notes under one (see useSideCollapsed). */
  sideCollapsed: Record<string, number[]>;
  toggleSideCollapsed: (tabId: number | undefined, noteId: number) => void;
  setBusyNoteId: (noteId: number | undefined) => void;
  setNotice: SetNotice;
}

export type ColumnReorder = ReturnType<typeof useColumnReorder>;

export function useColumnReorder({
  order,
  tabMoves,
  sideBySide,
  columnNotes,
  columnDepths,
  columnCollapse,
  sortCategoryOf,
  sideCollapsed,
  toggleSideCollapsed,
  setBusyNoteId,
  setNotice,
}: ColumnReorderInput) {
  const { notes, noteOrder, categories, onNoteUpdated, onNoteOrderChanged, onNotesChanged } = useNotebook();
  const { onSessionExpired } = useAppStatus();
  const { dragList, withinGroup, treeChoiceAt, saveTreeDrop, orderWith, dropNote } = order;
  const { tabMoveFor, tabMoveParent, describeParentChange } = tabMoves;

  /** Each side-by-side column's scrolling list, by index. */
  const columnLists = useRef<(HTMLElement | null)[]>([]);
  /** Each column's notes as they were when a drag started: live updates don't change what's shown until the drop. */
  const columnsAtDrag = useRef<Note[][]>(undefined);
  /** Set while a dropped note arrives in its new column (see SideColumn's `holdScroll`); cleared once the columns have drawn it. */
  const holdColumnScroll = useRef(false);
  useLayoutEffect(() => {
    holdColumnScroll.current = false;
  });
  /** The tab in side-by-side column `index` (undefined for "All"). */
  const columnTab = (index: number) => sideBySide?.columns[index]?.tab;
  /** Column `index`'s tab as moving a note into or out of it sees it: a temporary tab is "All" (undefined), with no tags to give or take. */
  const columnMoveTab = (index: number) => {
    const tab = columnTab(index);
    return isTemporaryTabId(tab?.id) ? undefined : tab;
  };
  /** The dragged note's level in its column when it was picked up (in a tree column, moving it sideways changes that). */
  const columnDragDepth = useRef(0);

  /** A side-by-side note whose caret was just used: its column, and how far below the column's top it was then. */
  const columnCollapseAnchor = useRef<{ column: number; noteId: number; top: number }>(undefined);
  /**
   * Side by side: hides the notes under this one in column `index` (and every column showing its tab), or
   * shows them again. The note stays where it is in its column, which doesn't jump to the bottom.
   */
  function toggleColumnCollapsed(index: number, noteId: number) {
    const list = columnLists.current[index];
    const row = list?.querySelector(`[data-note-id="${noteId}"]`);
    if (list && row) columnCollapseAnchor.current = { column: index, noteId, top: row.getBoundingClientRect().top - list.getBoundingClientRect().top };
    // Showing notes again isn't notes added: the Active column stays where it is.
    holdColumnScroll.current = true;
    toggleSideCollapsed(columnTab(index)?.id, noteId);
  }
  useLayoutEffect(() => {
    const anchor = columnCollapseAnchor.current;
    columnCollapseAnchor.current = undefined;
    const list = anchor && columnLists.current[anchor.column];
    const row = anchor && list?.querySelector(`[data-note-id="${anchor.noteId}"]`);
    if (anchor && list && row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.top;
  }, [sideCollapsed]);

  /**
   * Why column `to` can't take a note dragged from column `from`, if it can't: the same rules as dropping
   * it onto a tab. Into "All", or a tab already showing it, only its place changes, so anything can go.
   */
  function columnRefusal(noteId: number, from: number, to: number): string | undefined {
    const note = notes.find((n) => n.id === noteId);
    const toTab = columnMoveTab(to);
    if (!note || !toTab) return undefined;
    const move = tabMoveFor(note, toTab, columnMoveTab(from));
    return move.ok ? undefined : move.error;
  }

  /**
   * A note let go in column `to` at `target` (among its notes, the dragged one left out): within its own
   * column it's just a new place. Into another, it also gets the tags that put it in that column's tab
   * (and take it out of the one it came from), with no dialog, in one save with its new place. In a column
   * drawn as a tree, moved `shift` levels sideways, it can get a new parent too, in the same save.
   */
  async function dropIntoColumn(noteId: number, from: number, to: number, target: number, shift: number) {
    const listed = columnsAtDrag.current?.[to] ?? columnNotes?.[to] ?? [];
    columnsAtDrag.current = undefined;
    const note = notes.find((n) => n.id === noteId);
    const toTab = columnMoveTab(to);
    const move = note && toTab && from !== to ? tabMoveFor(note, toTab, columnMoveTab(from)) : undefined;
    const tree = columnCollapse?.[to]?.on === true ? treeChoiceAt(noteId, listed, columnDepths?.[to], target, columnDragDepth.current + shift) : undefined;
    // Not a note added: the notes inside it, left out while dragging, coming back don't jump the column to its bottom.
    holdColumnScroll.current = true;
    // A tab limited to parent notes puts the note inside the first of them, unless the drop puts it under one.
    const tabParent =
      note && toTab && from !== to && !note.shared
        ? tabMoveParent(note, toTab, tree?.choice.chosen ? tree.choice.parentId : note.parentId)
        : undefined;
    if (!note || !toTab || !move?.ok || (move.changes.length === 0 && tabParent === undefined)) {
      dragList.current = undefined;
      if (tree) void saveTreeDrop(tree);
      else void dropNote(noteId, target, listed, sortCategoryOf(columnTab(to)));
      return;
    }
    if (tree && !tree.choice.chosen) {
      setNotice({ text: tree.choice.refused ?? "The note can't go there.", error: true });
      return;
    }
    const newOrder = tree?.choice.chosen
      ? treeDropOrder(note, tree.others, tree.depths, target, tree.choice.chosen.depth, notes, noteOrder)
      : orderWith(noteId, target, listed, sortCategoryOf(columnTab(to)), move.tagIds);
    const newParentId = tabParent ?? (tree ? tree.choice.parentId : note.parentId);
    const parentChanged = newParentId !== note.parentId;
    // Shown at once: the new place, and the new tags (it isn't a note added, so the column doesn't jump to its bottom).
    holdColumnScroll.current = true;
    onNoteOrderChanged(newOrder);
    onNoteUpdated({ ...(parentChanged ? withParent(note, newParentId) : note), tagIds: move.tagIds });
    setBusyNoteId(note.id);
    try {
      // A note just added and still being saved is moved once it's saved (it then has no edit to check against).
      const { ids: [id], waited } = await afterSaved([note.id]);
      const moved = await api.moveNoteToTab(id!, {
        toTabId: toTab.id,
        fromTabId: columnMoveTab(from)?.id,
        baseModifiedDateTime: waited ? undefined : note.lastModifiedDateTime,
        noteOrder: waited ? newOrder.map((other) => (other === note.id ? id! : other)) : newOrder,
        ...(parentChanged && { parentId: newParentId ?? null }),
      });
      offerUndo(moved);
      onNoteUpdated(moved);
      const lines = [
        ...move.changes.map((change) => describeTabMoveChange(change, categories)),
        ...(tabParent === undefined ? [] : [describeParentChange(note.parentId, tabParent)]),
      ];
      setNotice({ text: `Moved to "${toTab.name}": ${lines.join("; ")}` });
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      const reason = error instanceof ApiError && error.isNoteChanged ? NOTE_CHANGED_ELSEWHERE : error instanceof Error ? error.message : String(error);
      setNotice({ text: `The note wasn't moved: ${reason}`, error: true });
      // Back to the saved tags and order.
      onNotesChanged();
    } finally {
      setBusyNoteId(undefined);
    }
  }

  const { drag: columnDrag, gripHandlers: columnGripHandlers } = useColumnDrag(
    columnLists,
    columnRefusal,
    (noteId, from, to, target, shift) => void dropIntoColumn(noteId, from, to, target, shift),
    (reason) => {
      columnsAtDrag.current = undefined;
      setNotice({ text: reason, error: true });
    },
    // A sorted column takes the note only among its group (by the tags it would have there); drawn as a tree, each parent's notes are anyway.
    (noteId, from, to, target) => {
      if (columnCollapse?.[to]?.on) return target;
      const listed = columnsAtDrag.current?.[to] ?? columnNotes?.[to] ?? [];
      const category = sortCategoryOf(columnTab(to));
      const note = notes.find((n) => n.id === noteId);
      const toTab = columnMoveTab(to);
      const move = note && toTab && from !== to ? tabMoveFor(note, toTab, columnMoveTab(from)) : undefined;
      return withinGroup(noteId, target, listed, category, move?.ok ? move.tagIds : undefined);
    },
    (index) => columnCollapse?.[index]?.on === true,
  );
  /** Drawn as a tree, the notes inside the dragged one go with it: they're left out of every tree column meanwhile. */
  const columnDraggedId = columnDrag?.noteId;
  const columnMoving = useMemo(() => (columnDraggedId !== undefined ? movingWith(notes, columnDraggedId) : undefined), [columnDraggedId, notes]);
  // A drag that ends without a drop (Escape, let go outside the columns) leaves the columns showing what's current.
  useEffect(() => {
    if (!columnDrag) columnsAtDrag.current = undefined;
  }, [columnDrag]);

  return { columnLists, columnsAtDrag, columnDragDepth, holdColumnScroll, columnDrag, columnGripHandlers, columnMoving, columnTab, toggleColumnCollapsed };
}
