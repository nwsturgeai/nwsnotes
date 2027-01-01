/*
 * The lock between windows (Specs/long-form.md, "One editor per note across windows"): one window edits a long note,
 * and the others follow its saves until they take it over.
 */
import { useEffect, useRef, useState } from "react";
import { lifetimeOf, LIFETIME_BIN, type Note } from "@nwsnotes/shared";
import { useEditorLock } from "./editorLock";
import { useNotebook } from "./notebookContext";
import type { ReadOnly } from "./openLongNote";
import type { NoteSaving } from "./useNoteSaving";

export interface WindowLockInput {
  noteId: number | undefined;
  /** Why the note was opened to be read only, if it was. */
  readOnly: ReadOnly | undefined;
  /** A page of its handwriting couldn't be loaded. */
  loadFailed: boolean;
  saving: NoteSaving;
  /** Shows a newer saved version of the note in place of what's shown. The view stays where it is. */
  showVersion: (saved: Note) => void;
  /** The note is this window's, after the padlock was tapped to take it. */
  onTaken: () => void;
  onNotice: (text: string) => void;
  /** The editor closes. */
  onFinish: () => void;
}

export type WindowLock = ReturnType<typeof useWindowLock>;

export function useWindowLock({ noteId, readOnly, loadFailed, saving, showVersion, onTaken, onNotice, onFinish }: WindowLockInput) {
  const { notes, reloadNotes } = useNotebook();
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;
  /** When the editor last showed a new version from the window editing, and how many it has, for the "updated" line. */
  const [updatedAt, setUpdatedAt] = useState(() => Date.now());
  const [updateCount, setUpdateCount] = useState(0);
  /** The padlock was tapped to take the note: once it's ours, typed details in stylus mode are unlocked too. */
  const tappedPadlock = useRef(false);

  /** Shows a newer saved version of the note, if it is newer. */
  function applyVersion(saved: Note) {
    if (!saving.takeIn(saved)) return;
    showVersion(saved);
    setUpdatedAt(Date.now());
    setUpdateCount((count) => count + 1);
  }

  /** Taking the note over: reloads the notes until the note is at `version` or newer (a few tries), and shows it. */
  async function catchUp(version: string | undefined): Promise<void> {
    const current = () => notesRef.current.find((other) => other.id === noteIdRef.current);
    for (let attempt = 0; attempt < 4; attempt++) {
      await reloadNotes();
      // Let the notes reach this editor's props.
      await new Promise((resolve) => window.setTimeout(resolve, 50));
      const found = current();
      if (found && (version === undefined || Date.parse(found.lastModifiedDateTime) >= Date.parse(version))) break;
      if (version === undefined) break;
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
    }
    const found = current();
    if (found) applyVersion(found);
  }

  /** Another window is taking the note: saves what's unsaved (the editor is already locked), without closing. */
  async function handOver() {
    saving.handingOver.current = true;
    try {
      saving.savedOffline.current = false;
      if (!(await saving.finish(false))) return { ok: false as const, reason: saving.conflictRef.current ? ("question" as const) : ("not-saved" as const) };
      // A save that only reached the outbox hasn't reached the server, so the other window can't have it.
      if (saving.savedOffline.current) return { ok: false as const, reason: "not-saved" as const };
      return { ok: true as const, lastModifiedDateTime: saving.shownVersion.current };
    } finally {
      saving.handingOver.current = false;
    }
  }

  // A read-only editor doesn't claim the note: it isn't editing it.
  const lock = useEditorLock(readOnly ? undefined : noteId, { handOver, catchUp, version: () => saving.shownVersion.current, notice: onNotice });
  /** Why the note can only be read here (not another window: that's `lock`). */
  const readOnlyNow: ReadOnly | undefined = readOnly ?? (loadFailed ? { reason: "error", error: "Part of this note's handwriting couldn't be loaded" } : undefined);
  /** Another window has the note (or this one is waiting to take it), or it can only be read here: nothing can be changed. */
  const locked = readOnlyNow !== undefined || lock.status !== "holding";
  saving.lockedRef.current = locked;

  // Locked by another window: it keeps up with that window's saves (each one reloads the notes), and closes if the note is gone.
  useEffect(() => {
    if (!locked || saving.handingOver.current || noteId === undefined) return;
    const found = notes.find((other) => other.id === noteId);
    if (!found || lifetimeOf(found) === LIFETIME_BIN) {
      onNotice("That note has been deleted.");
      onFinish();
      return;
    }
    applyVersion(found);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only when the notes reload or the lock changes; the functions are fresh ones each render.
  }, [notes, locked]);

  // Locked just now: the "updated" line counts from here. And once the padlock's tap has taken the note, typed details in stylus mode are unlocked too.
  const wasLocked = useRef(locked);
  useEffect(() => {
    if (locked && !wasLocked.current) setUpdatedAt(Date.now());
    if (!locked && wasLocked.current && tappedPadlock.current) {
      tappedPadlock.current = false;
      onTaken();
    }
    wasLocked.current = locked;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only as the lock changes, not as what it then does.
  }, [locked]);

  return {
    ...lock,
    /** Why the note can only be read here, if that's why it's locked. */
    readOnly: readOnlyNow,
    locked,
    updatedAt,
    updateCount,
    /** The padlock was tapped: this window takes the note. */
    take: () => {
      tappedPadlock.current = true;
      lock.claim();
    },
  };
}
