import { useState } from "react";
import { isLongForm, lifetimeOf, LIFETIME_BIN, type Category, type Note } from "@nwsnotes/shared";
import { LongFormEditor, type TagsPanel } from "./LongFormEditor";
import type { AlongsideChoice } from "./AlongsideDialog";

const NO_TAGS: ReadonlyMap<number, number> = new Map();

interface Props {
  /** The pinned note (a pseudo-tab's `noteId`). */
  noteId: number;
  notes: Note[];
  noteOrder: number[];
  categories: Category[];
  stylusMode: boolean;
  offline: boolean;
  /** While the add area shows this note's tags (see LongFormEditor). */
  tagsPanel?: TagsPanel;
  onReload: () => Promise<void>;
  onNotice: (text: string) => void;
  onNoteUpdated: (note: Note) => void;
  onNoteAdded: (note: Note) => void;
  onSessionExpired: () => void;
  /** One-tab mode, wide enough for side by side: "Open tab alongside" (see LongFormEditor). */
  alongside?: { choices: AlongsideChoice[]; initial: number | undefined; onOpen: (tabId: number | undefined) => void };
  /** Side by side: "Expand this note across all columns" (see LongFormEditor). */
  expand?: { hint?: string; onExpand: () => void };
  /** "View complete hierarchy" (see LongFormEditor). */
  hierarchy?: { hint?: string; onView: () => void; beside?: { label: string; onView: () => void } };
}

/**
 * A pseudo-tab's content: its long note's editor, in the place of the list of notes (see Specs/tabs.md,
 * "Pinned notes"). It has no Finish button: it stays until another tab is chosen or Settings opened, which
 * unmounts it, and the editor saves what's unsaved as it goes.
 */
export function PinnedNote({ noteId, notes, noteOrder, categories, stylusMode, offline, tagsPanel, onReload, onNotice, onNoteUpdated, onNoteAdded, onSessionExpired, alongside, expand, hierarchy }: Props) {
  const note = notes.find((other) => other.id === noteId);
  /** Bumped when the editor closes itself (the other version was kept after a conflict), to open it afresh on the saved note. */
  const [reopened, setReopened] = useState(0);
  if (!note || !isLongForm(note) || lifetimeOf(note) === LIFETIME_BIN) {
    return (
      <p className="pinned-note-missing" role="status">
        This note is no longer available. Remove its tab in Settings.
      </p>
    );
  }
  return (
    <LongFormEditor
      // A fresh editor for each note, and after a conflict is settled.
      key={`${note.id}-${reopened}`}
      pinned
      note={note}
      notes={notes}
      noteOrder={noteOrder}
      initialParentId={note.parentId}
      tabTags={NO_TAGS}
      categories={categories}
      stylusMode={stylusMode}
      bottom={0}
      tagsPanel={tagsPanel}
      onSaved={(saved) => onNoteUpdated(saved)}
      onOtherNoteSaved={(other, created) => (created ? onNoteAdded(other) : onNoteUpdated(other))}
      onFinish={() => setReopened((n) => n + 1)}
      offline={offline}
      onReload={onReload}
      onNotice={onNotice}
      onSessionExpired={onSessionExpired}
      alongside={alongside}
      expand={expand}
      hierarchy={hierarchy}
    />
  );
}
