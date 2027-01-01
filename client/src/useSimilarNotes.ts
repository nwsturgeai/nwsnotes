/* Similar notes while typing a new note's title (see Specs/similar-notes.md), on a tab that has it turned on. */
import { useEffect, useMemo, useState } from "react";
import {
  findSimilarNotes,
  isFilterTab,
  isLongForm,
  lifetimeOf,
  LIFETIME_ACTIVE,
  LIFETIME_BIN,
  LIFETIME_CATEGORY_ID,
  LIFETIME_NEW,
  noteMatchesTab,
  parentForTabMove,
  tagsForTabMove,
  wholeWordsTyped,
  type Note,
  type Tab,
} from "@nwsnotes/shared";
import { useNotebook } from "./notebookContext";
import { useSimilarNotesChoices, type SimilarNoteRow } from "./SimilarNotesPanel";
import { isTemporaryTabId } from "./temporaryTabs";
import type { NoteListing } from "./useNoteListing";

export interface SimilarNotesInput extends Pick<NoteListing, "propertyContext"> {
  selectedTab: Tab | undefined;
  /** What's in the add area's title box. */
  title: string;
  /** No new note is being typed: the add area is being used for something else, or shows the canvas. */
  blocked: boolean;
}

export function useSimilarNotes({ selectedTab, title, blocked, propertyContext }: SimilarNotesInput) {
  const { notes, tabs, categories } = useNotebook();
  const similarTab = selectedTab && !isTemporaryTabId(selectedTab.id) && selectedTab.similarNotes ? selectedTab : undefined;
  const [similarChoices, setSimilarChoices] = useSimilarNotesChoices();
  /** Hidden with its X: until the next note (the title box is emptied, by adding the note or clearing it). */
  const [similarHidden, setSimilarHidden] = useState(false);
  const noTitleTyped = title.trim() === "";
  useEffect(() => {
    if (noTitleTyped) setSimilarHidden(false);
  }, [noTitleTyped]);
  const similarOn = similarTab !== undefined && !similarHidden && !blocked;
  // Only the whole words typed are checked, so nothing changes while a word is still being typed.
  const similarTyped = similarOn ? wholeWordsTyped(title) : undefined;
  const similarRows = useMemo((): SimilarNoteRow[] => {
    if (!similarTab || similarTyped === undefined) return [];
    /** Whether the tab shows the note (going by the tab itself, not the filter row). Bin notes only if it ticks Bin. */
    const shownOn = (note: Note, tab: Tab) =>
      noteMatchesTab(note, tab, propertyContext) &&
      (lifetimeOf(note) !== LIFETIME_BIN || tab.categories.some((filter) => filter.categoryId === LIFETIME_CATEGORY_ID && filter.tagIds.includes(LIFETIME_BIN)));
    // The user's own typed regular notes: not handwritten, long or shared with them.
    const ownNotes = notes.filter((note) => !note.shared);
    const candidates = ownNotes.filter(
      (note) =>
        note.titleText !== undefined &&
        !isLongForm(note) &&
        (similarChoices.archived || lifetimeOf(note) === LIFETIME_NEW || lifetimeOf(note) === LIFETIME_ACTIVE) &&
        (similarChoices.allTabs || shownOn(note, similarTab)),
    );
    return findSimilarNotes(similarTyped, candidates, (note) => shownOn(note, similarTab)).map((found) => {
      const { note } = found;
      const otherTabs = tabs.filter((tab) => isFilterTab(tab) && tab.id !== similarTab.id && shownOn(note, tab)).map((tab) => tab.name);
      return { ...found, otherTabs, intoTab: intoTabOf(note, found.inCurrentTab) };
    });

    /** "Edit into this tab": the tags a drag onto the tab would give the note, and the tab's parent note if it needs one. */
    function intoTabOf(note: Note, inCurrentTab: boolean): SimilarNoteRow["intoTab"] {
      const tab = similarTab!;
      if (inCurrentTab) return { ok: false, reason: `It's on ${tab.name} already` };
      if (lifetimeOf(note) === LIFETIME_BIN) return { ok: false, reason: "It's in the Bin, which tabs don't show" };
      const move = tagsForTabMove(note, categories, tab, undefined);
      if (!move.ok) return { ok: false, reason: move.error };
      const moved = { ...note, tagIds: move.tagIds };
      const edited = { ...moved, parentId: parentForTabMove(moved, tab, ownNotes) ?? moved.parentId };
      // Editing a note keeps its Lifetime.
      if (lifetimeOf(edited) !== lifetimeOf(note)) return { ok: false, reason: `${tab.name} needs a different Lifetime, which editing can't change` };
      if (!shownOn(edited, tab)) return { ok: false, reason: `Editing its tags can't put it in ${tab.name}` };
      return { ok: true, note: edited };
    }
  }, [similarTab, similarTyped, similarChoices, notes, tabs, categories, propertyContext]);

  return { tab: similarTab, rows: similarRows, choices: similarChoices, setChoices: setSimilarChoices, hide: () => setSimilarHidden(true) };
}
