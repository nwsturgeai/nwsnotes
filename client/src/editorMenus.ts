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
import type { AlongsideTabs } from "./NotesPage";
import { childNotes } from "./parents";
import type { LongFormEditors } from "./useLongFormEditors";

export interface EditorMenusInput extends Pick<LongFormEditors, "carryAlongside" | "finishThenAfterwards"> {
  notes: Note[];
  tabs: Tab[];
  selectedTabId: number | undefined;
  /** One-tab mode, when side by side would fit (see NotesPage's props). */
  alongside: AlongsideTabs | undefined;
  changeLifetime: (note: Note, lifetime: LifetimeChange) => Promise<void>;
}

export type EditorMenus = ReturnType<typeof editorMenus>;

export function editorMenus({ notes, tabs, selectedTabId, alongside, carryAlongside, finishThenAfterwards, changeLifetime }: EditorMenusInput) {
  /**
   * The "…" menu's "View complete hierarchy" for long note `noteId` (undefined: a new note before its title is
   * accepted), with `view` doing it. Only for a note with child notes (not counting those in the Bin), so not
   * for a new note; greyed out with a hint for one in the Bin.
   */
  function hierarchyFor(noteId: number | undefined, view: (note: Note) => void) {
    const note = noteId === undefined ? undefined : notes.find((other) => other.id === noteId);
    if (!note || childNotes(notes, note.id).length === 0) return undefined;
    const hint = lifetimeOf(note) === LIFETIME_BIN ? "Not for a note in the Bin" : undefined;
    return { hint, onView: () => hint === undefined && view(note) };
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
