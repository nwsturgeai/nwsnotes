/* Edit-order mode in one tab (Specs/notes.md): dragging notes within the list or onto another tab, and the list as it's drawn meanwhile. */
import { useMemo, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import type { Category, Note } from "@nwsnotes/shared";
import { useNotebook } from "./notebookContext";
import { useNoteDrag } from "./noteDrag";
import { movingWith } from "./treeDrop";
import type { NoteOrder } from "./useNoteOrder";
import type { TabMoves } from "./useTabMoves";

export interface ListReorderInput {
  listRef: RefObject<HTMLDivElement | null>;
  order: NoteOrder;
  tabMoves: TabMoves;
  /** What the list shows (see useNoteListing). */
  visibleNotes: Note[];
  visibleDepths: ReadonlyMap<number, number>;
  sortCategory: Category | undefined;
  hierarchyOn: boolean;
}

export function useListReorder({ listRef, order, tabMoves, visibleNotes, visibleDepths, sortCategory, hierarchyOn }: ListReorderInput) {
  const { notes } = useNotebook();
  const { dragList, withinGroup, treeChoiceAt, saveTreeDrop, dropNote } = order;
  const { dropNoteOnTab } = tabMoves;
  /** The dragged note's level when it was picked up (with Show in hierarchy, moving it sideways changes that). */
  const dragDepth = useRef(0);
  const { drag, gripHandlers } = useNoteDrag(
    listRef,
    (noteId, target, shift) => void (hierarchyOn ? dropInOneTabTree(noteId, target, shift) : dropNote(noteId, target)),
    {
      // Any tab but "All" (which has no data-drop-tab) and the one showing.
      selector: '[data-drop-tab]:not([aria-selected="true"])',
      onDrop: (noteId, zone) => dropNoteOnTab(noteId, Number(zone.dataset.dropTab)),
    },
    // On a sorted tab, a note can only be dragged among its own group (drawn as a tree, each parent's notes are anyway).
    (noteId, target) => (hierarchyOn ? target : withinGroup(noteId, target, dragList.current ?? visibleNotes, sortCategory)),
    hierarchyOn,
  );
  /** Drawn as a tree, the notes inside the dragged one go with it: they're left out of the list meanwhile. */
  const draggedId = drag?.noteId;
  const oneTabMoving = useMemo(() => (draggedId !== undefined && hierarchyOn ? movingWith(notes, draggedId) : undefined), [draggedId, hierarchyOn, notes]);
  const listedAtDrag = drag && dragList.current ? dragList.current : visibleNotes;
  const listedNotes = drag && oneTabMoving ? listedAtDrag.filter((note) => note.id === drag.noteId || !oneTabMoving.has(note.id)) : listedAtDrag;
  /** Drawn as a tree: where the dragged note would land (shown in the gap). */
  const oneTabChoice = drag && hierarchyOn ? treeChoiceAt(drag.noteId, listedNotes, visibleDepths, drag.target, dragDepth.current + drag.shift)?.choice : undefined;

  /** The one-tab list drawn as a tree: a note let go at `target`, moved `shift` levels sideways. */
  async function dropInOneTabTree(noteId: number, target: number, shift: number) {
    const found = treeChoiceAt(noteId, dragList.current ?? visibleNotes, visibleDepths, target, dragDepth.current + shift);
    if (found) await saveTreeDrop(found);
  }

  /** What a note's grip does. */
  const grip = (noteId: number) => ({
    ...gripHandlers(noteId),
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      // What's shown stays as it is until the drop, whatever live updates arrive.
      if (!drag) {
        dragList.current = visibleNotes;
        dragDepth.current = visibleDepths.get(noteId) ?? 0;
      }
      gripHandlers(noteId).onPointerDown(event);
    },
  });

  /**
   * The list's items: the notes, and while dragging a gap where the dragged note would go. The dragged
   * note itself stays among its original neighbours (so it isn't re-created mid-drag), drawn following
   * the pointer and taking no room.
   */
  const rows: ({ note: Note } | { gap: number })[] = listedNotes.map((note) => ({ note }));
  if (drag) {
    const start = listedNotes.findIndex((note) => note.id === drag.noteId);
    const dragged = rows[start];
    if (dragged) {
      rows.splice(start, 1);
      rows.splice(drag.target, 0, { gap: drag.height });
      rows.splice(drag.target <= start ? start + 1 : start, 0, dragged);
    }
  }

  return { drag, grip, listedNotes, rows, oneTabChoice };
}
