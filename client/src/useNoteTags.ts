/* The long note's tags and parent: choosing them, and asking first when its tags would move it to another notebook. */
import { useEffect, useLayoutEffect, useState } from "react";
import type { Category, Note } from "@nwsnotes/shared";
import type { TagsPanel } from "./LongFormEditor";
import { useNotebook } from "./notebookContext";
import { noteMoveOf, noteMoveQuestion } from "./notesPageHelpers";
import { selectedTagIds, type TagSelection } from "./TagPickers";
import type { NoteFields } from "./useNoteFields";
import type { NoteSaving } from "./useNoteSaving";

export interface NoteTagsInput {
  fields: NoteFields;
  saving: NoteSaving;
  /** The note as the app has it now. */
  liveNote: Note | undefined;
  tagsPanel: TagsPanel | undefined;
  /** Side by side. */
  inColumn: boolean | undefined;
  /** Whether changes are saved now: the title has been accepted, and the note can be changed here. */
  editable: () => boolean;
}

export type NoteTags = ReturnType<typeof useNoteTags>;

export function useNoteTags({ fields, saving, liveNote, tagsPanel, inColumn, editable }: NoteTagsInput) {
  const { notes, userCategories: categories } = useNotebook();
  const { selection, setSelection, parentId, setParentId, latest } = fields;
  /** Tags chosen that would move the note to someone else's notebook, or take it back, waiting for the user to confirm. */
  const [confirmingMove, setConfirmingMove] = useState<{ next: TagSelection; message: string; details: string }>();
  const [choosingParent, setChoosingParent] = useState(false);

  /** While the add area shows this note's tags, it can read them as they are now (for a regular note added from there). */
  const tagsReader = tagsPanel?.current;
  useLayoutEffect(() => {
    if (!tagsReader) return;
    const read = () => latest.current.selection;
    tagsReader.current = read;
    return () => {
      if (tagsReader.current === read) tagsReader.current = undefined;
    };
  }, [tagsReader, latest]);

  function changeTags(next: TagSelection) {
    // Tags that would move the note to someone else's notebook (or take it back) are asked about first, then saved straight away.
    const current = liveNote;
    if (current) {
      const move = noteMoveOf(current, selectedTagIds(categories, next), categories);
      if (move && !noteMoveOf(current, selectedTagIds(categories, selection), categories)) {
        setConfirmingMove({ next, ...noteMoveQuestion(current, move) });
        return;
      }
    }
    applyTags(next);
  }

  function applyTags(next: TagSelection, atOnce = false) {
    setSelection(next);
    if (!editable()) return;
    saving.schedule();
    if (atOnce) void saving.flush();
  }

  /**
   * A parent chosen in the Parent pop-up (undefined for none): saved like a tag change (with the 30-second
   * autosave), or straight away side by side, where other open editors' Parent pills need to know it at once
   * (so one can't be put inside a note that's inside it).
   */
  function changeParent(next: number | undefined) {
    setChoosingParent(false);
    setParentId(next);
    if (!editable()) return;
    saving.schedule();
    if (inColumn) void saving.flush();
  }

  // A parent that's gone (a new note deleted by Cancel in another editor, or deleted on another device) is
  // cleared with no notice, as the server clears its saved note's parent.
  useEffect(() => {
    if (parentId === undefined || notes.some((other) => other.id === parentId)) return;
    setParentId(undefined);
  }, [notes, parentId, setParentId]);

  /** The move to another notebook was confirmed: the tags asked about are chosen, and saved straight away. */
  function confirmMove() {
    if (!confirmingMove) return;
    setConfirmingMove(undefined);
    applyTags(confirmingMove.next, true);
  }

  return {
    changeTags,
    confirmingMove,
    confirmMove,
    cancelMove: () => setConfirmingMove(undefined),
    choosingParent,
    setChoosingParent,
    changeParent,
  };
}

/** Whose notebook a note with these tags is in: the owner of a tag shared with you, if it has one; otherwise yours (undefined). */
export function sharedTagsOwner(categories: Category[], selection: TagSelection): { id: number; name: string } | undefined {
  return sharedOwnerOfTags(categories, selectedTagIds(categories, selection));
}

/** Whose notebook a note with these tag ids is in (see sharedTagsOwner). */
export function sharedOwnerOfTags(categories: Category[], tagIds: number[]): { id: number; name: string } | undefined {
  const tag = categories.find((category) => category.shared)?.tags.find((t) => tagIds.includes(t.id));
  return tag?.ownerId !== undefined ? { id: tag.ownerId, name: tag.ownerName ?? "its owner" } : undefined;
}
