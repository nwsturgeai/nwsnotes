/* What's in the long note being edited, as it is now: its title, tags, parent, due date and typed details. */
import { useCallback, useRef, useState } from "react";
import { detailsForTextBox, suggestedLongNoteTitle, type Category, type Note } from "@nwsnotes/shared";
import { useAppStatus } from "./appStatusContext";
import { dueOf, sameDue, type Due } from "./DueDateDialog";
import { useNotebook } from "./notebookContext";
import { selectedTagIds, type TagSelection } from "./TagPickers";

/**
 * The note's tags as dropdown selections. A new note starts with the tags the selected tab fixes
 * (`tabTags`), as if they'd been chosen by hand.
 */
function selectionFor(note: Note | undefined, categories: Category[], tabTags: ReadonlyMap<number, number>): TagSelection {
  if (!note) {
    return Object.fromEntries(
      categories.flatMap((category) => {
        const tagId = tabTags.get(category.id);
        return tagId !== undefined && category.tags.some((tag) => tag.id === tagId) ? [[category.id, [tagId]]] : [];
      }),
    );
  }
  return Object.fromEntries(
    categories.map((category) => [category.id, category.tags.filter((tag) => note.tagIds.includes(tag.id)).map((tag) => tag.id)]),
  );
}

export interface NoteFieldsInput {
  /** The note as the editor opened on it. */
  note: Note | undefined;
  /** See LongFormEditor's props of the same names. */
  initialParentId: number | undefined;
  tabTags: ReadonlyMap<number, number>;
  tabName: string | undefined;
}

export type NoteFields = ReturnType<typeof useNoteFields>;

export function useNoteFields({ note, initialParentId, tabTags, tabName }: NoteFieldsInput) {
  // The editor's categories are the user's own (no Lifetime dropdown).
  const { userCategories: categories } = useNotebook();
  const { stylusMode } = useAppStatus();
  /** A new note in stylus mode starts with a suggested title (selected once shown, so typing replaces it). */
  const [suggestTitle] = useState(note === undefined && stylusMode && tabName !== undefined);
  const [title, setTitle] = useState(() =>
    note ? (note.titleText ?? "") : suggestTitle ? suggestedLongNoteTitle(tabName ?? "", new Date()) : "",
  );
  const [selection, setSelectionState] = useState<TagSelection>(() => selectionFor(note, categories, tabTags));
  /** The note's parent, saved with the tags (a new note is created with it). */
  const [parentId, setParentIdState] = useState(initialParentId);
  /** The note's due date, sent with every save (leaving it out would clear it). Only the owner can change it. */
  const [dueDate, setDueDateState] = useState<Due | undefined>(() => dueOf(note));
  /**
   * The typed details as the text box holds them: a ticked box has a no-break space for its "x", the
   * width of the space in "[ ]", so ticking doesn't move the text after it (see detailsForTextBox).
   * Saved with "[x]". Every position is the same in both.
   */
  const [detailsText, setDetailsTextState] = useState(() => detailsForTextBox(note?.detailsText ?? ""));
  /**
   * The note as it was when the editor opened, so Finish can show whether anything has changed since: it's
   * an outline button until something has, then solid (see `differs`).
   */
  const [opened] = useState(() => ({
    title,
    tagIds: selectedTagIds(categories, selection).sort().join(),
    parentId,
    dueDate,
    detailsText,
  }));

  // The latest values, for saves that run from a timer. Each setter changes both.
  const latest = useRef({ selection, detailsText, parentId, dueDate });
  latest.current = { selection, detailsText, parentId, dueDate };
  const setSelection = useCallback((next: TagSelection) => {
    setSelectionState(next);
    latest.current.selection = next;
  }, []);
  const setParentId = useCallback((next: number | undefined) => {
    setParentIdState(next);
    latest.current.parentId = next;
  }, []);
  const setDueDate = useCallback((next: Due | undefined) => {
    setDueDateState(next);
    latest.current.dueDate = next;
  }, []);
  const setDetailsText = useCallback((next: string) => {
    setDetailsTextState(next);
    latest.current.detailsText = next;
  }, []);

  /** Shows a newer saved version's title, tags, parent and due date. Its details are shown by what draws them. */
  function showVersion(saved: Note) {
    setTitle(saved.titleText ?? "");
    setSelection(selectionFor(saved, categories, tabTags));
    setParentId(saved.parentId);
    setDueDate(dueOf(saved));
  }

  /** Whether the title as typed (accepted or not), the typed details, tags, parent or due date differ from when the editor opened. */
  function differs(): boolean {
    return (
      title !== opened.title ||
      detailsText !== opened.detailsText ||
      selectedTagIds(categories, selection).sort().join() !== opened.tagIds ||
      parentId !== opened.parentId ||
      !sameDue(dueDate, opened.dueDate)
    );
  }

  return {
    suggestTitle,
    title,
    setTitle,
    selection,
    setSelection,
    parentId,
    setParentId,
    dueDate,
    setDueDate,
    detailsText,
    setDetailsText,
    latest,
    showVersion,
    differs,
  };
}
