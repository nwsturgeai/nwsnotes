/*
 * Moving a note to another tab by dragging it there (Specs/notes.md): the tags and parent it gets, the question asked
 * first, and saving it.
 */
import { useState } from "react";
import {
  NOTE_CHANGED_ELSEWHERE,
  parentForTabMove,
  tagsForSharedNoteTabMove,
  tagsForTabMove,
  type Note,
  type Tab,
  type TabMove,
  type TabMoveChange,
} from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { afterSaved } from "./offline";
import { useAppStatus } from "./appStatusContext";
import { useNotebook } from "./notebookContext";
import { offerUndo } from "./undo";
import type { SetNotice } from "./useNotice";
import { shortTitle } from "./parents";
import { autoAcceptingTabMoves, describeTabMoveChange, TabMoveDialog } from "./TabMoveDialog";

export interface TabMovesInput {
  /** The tab a dragged note is moved out of (see NotesPage). */
  moveFromTab: Tab | undefined;
  setBusyNoteId: (noteId: number | undefined) => void;
  setNotice: SetNotice;
}

export type TabMoves = ReturnType<typeof useTabMoves>;

export function useTabMoves({ moveFromTab, setBusyNoteId, setNotice }: TabMovesInput) {
  const { notes, tabs, categories, onNoteUpdated } = useNotebook();
  const { onSessionExpired } = useAppStatus();
  /** A note dragged onto another tab, waiting for OK in the dialog: the tag changes it would get. */
  const [tabMove, setTabMove] = useState<{ note: Note; to: Tab; changes: TabMoveChange[]; parentId: number | undefined }>();

  /**
   * The parent a note of your own moved to tab `to` must get, to show there (see `parentForTabMove`):
   * the tab's first parent note in your notebook, unless it's already under one. `parentId`: the parent
   * the drop itself gives it (with Show in hierarchy), if not its own.
   */
  function tabMoveParent(note: Note, to: Tab, parentId = note.parentId): number | undefined {
    return parentForTabMove({ ...note, parentId }, to, notes.filter((other) => !other.shared));
  }

  /**
   * The tags a note dragged onto tab `to` from `from` gets (see `tagsForTabMove`). A note shared with me gets my
   * own tags only: its owner's tags and its Lifetime can't change (see `tagsForSharedNoteTabMove`).
   */
  function tabMoveFor(note: Note, to: Tab, from: Tab | undefined): TabMove {
    return note.shared ? tagsForSharedNoteTabMove(note, categories, to, from) : tagsForTabMove(note, categories, to, from);
  }

  /** A line saying a moved note's parent changes, e.g. 'Parent: (none) → Holiday plans'. */
  function describeParentChange(from: number | undefined, to: number): string {
    const title = (id: number | undefined) => {
      const parent = id === undefined ? undefined : notes.find((other) => other.id === id);
      return parent ? shortTitle(parent, 40) : "(none)";
    };
    return `Parent: ${title(from)} → ${title(to)}`;
  }

  /**
   * Edit-order mode: a note let go over another tab gets the tags that put it in that tab (and take it
   * out of this one), after the dialog's OK, or straight away while auto-accepting.
   */
  function dropNoteOnTab(noteId: number, tabId: number) {
    const note = notes.find((n) => n.id === noteId);
    const to = tabs.find((tab) => tab.id === tabId);
    if (!note || !to) return;
    if (to.noteId !== undefined) {
      setNotice({ text: `"${to.name}" is a pinned note, not a set of tags, so notes can't be moved into it.`, error: true });
      return;
    }
    const move = tabMoveFor(note, to, moveFromTab);
    if (!move.ok) {
      setNotice({ text: move.error, error: true });
      return;
    }
    // A note shared with me keeps its parent: only its owner moves it into or out of long notes.
    const parentId = note.shared ? undefined : tabMoveParent(note, to);
    if (move.changes.length === 0 && parentId === undefined) {
      setNotice({ text: "Already in that tab." });
      return;
    }
    if (autoAcceptingTabMoves()) void moveNoteToTab(note, to, move.changes, parentId, true);
    else setTabMove({ note, to, changes: move.changes, parentId });
  }

  /** `parentId`: the tab's parent note it goes inside, if it needs one (the server works it out again). */
  async function moveNoteToTab(note: Note, to: Tab, changes: TabMoveChange[], parentId: number | undefined, auto: boolean) {
    setBusyNoteId(note.id);
    try {
      // A note just added and still being saved is moved once it's saved (it then has no edit to check against).
      const { ids: [id], waited } = await afterSaved([note.id]);
      const moved = await api.moveNoteToTab(id!, { toTabId: to.id, fromTabId: moveFromTab?.id, baseModifiedDateTime: waited ? undefined : note.lastModifiedDateTime });
      offerUndo(moved);
      onNoteUpdated(moved);
      // Without the dialog, a notice says what changed.
      if (auto) {
        const lines = [
          ...changes.map((change) => describeTabMoveChange(change, categories)),
          ...(parentId === undefined ? [] : [describeParentChange(note.parentId, parentId)]),
        ];
        setNotice({ text: `Moved to "${to.name}": ${lines.join("; ")}` });
      }
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      const reason = error instanceof ApiError && error.isNoteChanged ? NOTE_CHANGED_ELSEWHERE : error instanceof Error ? error.message : String(error);
      setNotice({ text: `The note wasn't moved: ${reason}`, error: true });
    } finally {
      setBusyNoteId(undefined);
    }
  }

  return { tabMove, setTabMove, tabMoveFor, tabMoveParent, describeParentChange, dropNoteOnTab, moveNoteToTab };
}

/** The question before a note moves to the tab it was dropped on, while one is waiting for an answer. */
export function TabMoveQuestion({ tabMoves }: { tabMoves: TabMoves }) {
  const { categories } = useNotebook();
  const { tabMove, setTabMove, describeParentChange, moveNoteToTab } = tabMoves;
  if (!tabMove) return null;
  return (
    <TabMoveDialog
      tabName={tabMove.to.name}
      changes={tabMove.changes}
      {...(tabMove.parentId !== undefined && { parentChange: describeParentChange(tabMove.note.parentId, tabMove.parentId) })}
      categories={categories}
      onConfirm={() => {
        setTabMove(undefined);
        void moveNoteToTab(tabMove.note, tabMove.to, tabMove.changes, tabMove.parentId, false);
      }}
      onCancel={() => setTabMove(undefined)}
    />
  );
}
