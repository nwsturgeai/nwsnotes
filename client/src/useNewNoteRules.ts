/*
 * What the notes page's new notes start with and must have: the tags the tab and its filters need, and the parent
 * they go inside (chosen in the Parent pop-up, or from the Long filter or the tab's parent notes).
 */
import { useEffect, useMemo, useState } from "react";
import { isLongForm, type TabFilter } from "@nwsnotes/shared";
import { useNotebook } from "./notebookContext";
import { tagsOwner } from "./notesPageHelpers";
import { possibleParents, treeNoteIds } from "./parents";
import { constraintsFor, selectedTagIds, type TagSelection } from "./TagPickers";
import type { OpenEditor } from "./useLongFormEditors";

export interface NewNoteRulesInput {
  selectedTabId: number | undefined;
  /** The dropdowns' selections for new notes. */
  tagSelection: TagSelection;
  /** What the tab and its filter row list (see useNoteListing). */
  allFilters: TabFilter[];
  excludedTagIds: Set<number>;
  longFormTicks: number[];
  tabParents: number[];
  /** The long note new notes go inside, if one is open. */
  parentEditor: OpenEditor | undefined;
}

export function useNewNoteRules({ selectedTabId, tagSelection, allFilters, excludedTagIds, longFormTicks, tabParents, parentEditor }: NewNoteRulesInput) {
  const { notes, userCategories } = useNotebook();
  /** What the filters require of new notes, so they always match and stay visible. */
  const constraints = useMemo(() => constraintsFor(allFilters), [allFilters]);
  /** While a long note is open, its child notes can have any tags, so nothing is locked. */
  const newNoteConstraints = useMemo(() => (parentEditor ? new Map<number, number[]>() : constraints), [parentEditor, constraints]);
  /** The tab's crossed tags: new notes can't have them (except, like the tab's other rules, a long note's child notes). */
  const newNoteExcluded = parentEditor ? undefined : excludedTagIds;
  /** The tags the filters fix to one value (category id -> tag id), which a new long note starts with. */
  const tabTags = useMemo(
    () =>
      new Map(
        [...constraints].flatMap(([categoryId, tagIds]) => (tagIds.length === 1 && tagIds[0] !== undefined ? [[categoryId, tagIds[0]] as const] : [])),
      ),
    [constraints],
  );

  /**
   * The parent chosen for new notes in the Parent pop-up: a long note's id, null for none, or undefined
   * when none has been chosen on this tab. Then, while exactly one long note is ticked in the
   * Long filter, new notes go inside it, so they stay in the list. Kept for the next note, like the tags.
   */
  const [newParentChoice, setNewParentChoice] = useState<number | null>();
  /**
   * The tab's parent notes that new notes can go inside (long notes that still exist), and the long notes
   * a new note's parent must be among: them and those under them. Undefined when the tab has none.
   */
  const tabParentNotes = useMemo(() => tabParents.filter((id) => notes.some((note) => note.id === id && isLongForm(note))), [tabParents, notes]);
  const tabParentTree = useMemo(() => (tabParentNotes.length > 0 ? treeNoteIds(notes, tabParentNotes) : undefined), [notes, tabParentNotes]);
  /** Whose notebook the new note's tags put it in (undefined: yours). */
  const newNoteOwner = tagsOwner(selectedTagIds(userCategories, tagSelection, newNoteConstraints, newNoteExcluded), userCategories);
  /**
   * The parent new notes start with: the one long note ticked in the Long filter, or else the tab's first
   * parent note (the first in the notebook the new note's tags put it in, if any is: a parent must be in
   * the same notebook).
   */
  const defaultNewParent =
    longFormTicks.length === 1
      ? longFormTicks[0]
      : (tabParentNotes.find((id) => notes.find((note) => note.id === id)?.shared?.ownerId === newNoteOwner?.id) ?? tabParentNotes[0]);
  /** On a tab with parent notes, a choice outside them (or none) isn't kept: new notes must show in the tab. */
  const newParentAllowed =
    newParentChoice === undefined || tabParentTree === undefined || (newParentChoice !== null && tabParentTree.has(newParentChoice));
  const newParent = !newParentAllowed ? defaultNewParent : newParentChoice === null ? undefined : (newParentChoice ?? defaultNewParent);
  // Changing tab goes back to following the filter, as the tags go back to the tab's.
  useEffect(() => setNewParentChoice(undefined), [selectedTabId]);
  /** Whether there are long notes a note could go inside: the Parent line is only shown then. */
  const hasPossibleParents = useMemo(() => possibleParents(notes).length > 0, [notes]);

  return {
    constraints,
    newNoteConstraints,
    newNoteExcluded,
    tabTags,
    tabParentTree,
    newParent,
    setNewParentChoice,
    hasPossibleParents,
    newNoteOwner,
  };
}
