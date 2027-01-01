/* What a long editor's "…" menu offers for its note, beyond the editor itself: its hierarchy, its Lifetime, and "Open tab alongside". */
import {
  allows,
  isActiveLifetime,
  lifetimeOf,
  LIFETIME_BIN,
  LIFETIME_NEW,
  LIFETIME_WAITING,
  type LifetimeChange,
  type Note,
  type Tab,
} from "@nwsnotes/shared";
import { initialAlongside, type AlongsideChoice } from "./AlongsideDialog";
import type { AlongsideTabs, SideBySideView } from "./NotesPage";
import { childNotes } from "./parents";
import type { LongFormEditors } from "./useLongFormEditors";

export interface EditorMenusInput extends Pick<LongFormEditors, "carryAlongside" | "finishThenAfterwards" | "finishThen" | "editors"> {
  notes: Note[];
  tabs: Tab[];
  selectedTabId: number | undefined;
  /** One-tab mode, when side by side would fit (see NotesPage's props). */
  alongside: AlongsideTabs | undefined;
  changeLifetime: (note: Note, lifetime: LifetimeChange) => Promise<void>;
  /** Side-by-side tabs, when they're showing. */
  sideBySide: SideBySideView | undefined;
  /** "View complete hierarchy alongside" / "… in adjacent column" (see NotesPage's `onViewHierarchyBeside`). */
  onViewHierarchyBeside: (note: Note, column: number | undefined) => void;
}

export type EditorMenus = ReturnType<typeof editorMenus>;

export function editorMenus({
  notes,
  tabs,
  selectedTabId,
  alongside,
  carryAlongside,
  finishThenAfterwards,
  finishThen,
  editors,
  changeLifetime,
  sideBySide,
  onViewHierarchyBeside,
}: EditorMenusInput) {
  /**
   * The "…" menu's "View complete hierarchy" for long note `noteId` (undefined: a new note before its title is
   * accepted), with `view` doing it. Only for a note with child notes (not counting those in the Bin), so not
   * for a new note; greyed out with a hint for one in the Bin.
   */
  function hierarchyFor(noteId: number | undefined, view: (note: Note) => void, place: number | "one-tab") {
    const note = noteId === undefined ? undefined : notes.find((other) => other.id === noteId);
    if (!note || childNotes(notes, note.id).length === 0) return undefined;
    const hint = lifetimeOf(note) === LIFETIME_BIN ? "Not for a note in the Bin" : undefined;
    const beside = hierarchyBeside(place);
    return {
      hint,
      onView: () => hint === undefined && view(note),
      beside: beside && { label: beside.label, onView: () => hint === undefined && beside.view(note) },
    };
  }

  /**
   * The "…" menu's second "View complete hierarchy" option, for an editor in `place`, where there's room for
   * another column: in one tab, "… alongside" (as "Open tab alongside" does, with the temporary tab as the
   * chosen tab); side by side, "… in adjacent column": the column to the right of the editor's, or to its left
   * for the last column, whose own editor (if it has one) is finished first. The editor stays open.
   */
  function hierarchyBeside(place: number | "one-tab"): { label: string; view: (note: Note) => void } | undefined {
    if (place === "one-tab") {
      if (!alongside || sideBySide) return undefined;
      return {
        label: "View complete hierarchy alongside",
        view: (note) => {
          carryAlongside();
          onViewHierarchyBeside(note, undefined);
        },
      };
    }
    if (!sideBySide) return undefined;
    const target = place + 1 < sideBySide.columns.length ? place + 1 : place - 1;
    if (target < 0) return undefined;
    return {
      label: "View complete hierarchy in adjacent column",
      view: (note) => {
        const other = editors.find((editor) => editor.side && editor.column === target);
        if (other) finishThen(other.key, () => onViewHierarchyBeside(note, target));
        else onViewHierarchyBeside(note, target);
      },
    };
  }

  /**
   * The "…" menu's "Set Waiting and Finish" (a New or Active note) and "Archive and Finish" (New, Active or
   * Waiting) for long note `noteId` (undefined: a new note before its title is accepted, which is New) in
   * editor `key`: it's finished, as Finish does, then its Lifetime is changed as the list's buttons change it.
   * Not for a note shared with me that I can't edit.
   */
  function lifetimeFor(noteId: number | undefined, key: number) {
    const note = noteId === undefined ? undefined : notes.find((other) => other.id === noteId);
    if (noteId !== undefined && !note) return undefined;
    if (note?.shared && !allows(note.shared.permission, "edit")) return undefined;
    const lifetime = note ? lifetimeOf(note) : LIFETIME_NEW;
    const waiting = lifetime === LIFETIME_NEW || isActiveLifetime(lifetime);
    const archive = waiting || lifetime === LIFETIME_WAITING;
    if (!archive) return undefined;
    return {
      waiting,
      archive,
      hint: note ? undefined : "Accept the title first",
      onChoose: (change: "Waiting" | "Archived") => note && finishThenAfterwards(key, () => void changeLifetime(note, change)),
    };
  }

  /**
   * "Open tab alongside" for the one-tab editor of note `noteId` (undefined: a new note before its title is
   * accepted): every tab, the note's own pseudo-tab greyed out, starting on the selected tab.
   */
  function alongsideFor(noteId: number | undefined) {
    if (!alongside) return undefined;
    const choices: AlongsideChoice[] = alongside.tabEntries.map((entry) => ({
      entry,
      disabled: noteId !== undefined && entry.id !== undefined && tabs.find((tab) => tab.id === entry.id)?.noteId === noteId ? "This note is already open" : undefined,
    }));
    return {
      choices,
      initial: initialAlongside(choices, selectedTabId),
      hint: noteId === undefined ? "Accept the title first" : undefined,
      onOpen: (tabId: number | undefined) => {
        carryAlongside();
        alongside.onOpen(tabId);
      },
    };
  }

  return { hierarchyFor, lifetimeFor, alongsideFor };
}
