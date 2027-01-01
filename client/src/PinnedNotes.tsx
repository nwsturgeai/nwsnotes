/*
 * Pinned notes (pseudo-tabs, see Specs/long-form.md): each one's editor is drawn in one place and moved into wherever
 * it shows, the page in one tab or a column side by side, so it keeps its state when it goes from one to the other.
 */
import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { Note, Tab } from "@nwsnotes/shared";
import type { EditorMenus } from "./editorMenus";
import type { SideBySideView } from "./NotesPage";
import { PinnedNote } from "./PinnedNote";
import type { LongFormEditors } from "./useLongFormEditors";
import type { LongNoteTags } from "./useLongNoteTags";
import type { SetNotice } from "./useNotice";
import "./PinnedNotes.css";

export type PinnedPlaces = ReturnType<typeof usePinnedPlaces>;

/** Which pinned notes show, and where. */
export function usePinnedPlaces({ sideBySide, selectedTab }: { sideBySide: SideBySideView | undefined; selectedTab: Tab | undefined }) {
  /** The long note pinned as the selected tab (a pseudo-tab), one-tab mode; its editor is open while the tab is selected. */
  const pinnedNoteId = sideBySide ? undefined : selectedTab?.noteId;
  /** Where each pinned note's editor shows: one-tab mode's place, or the first column showing its tab (another column showing it has its own). */
  const pinnedPlaces = new Map<number, number | "one-tab">();
  if (sideBySide) {
    sideBySide.columns.forEach((column, index) => {
      const noteId = column.tab?.noteId;
      if (noteId !== undefined && !pinnedPlaces.has(noteId)) pinnedPlaces.set(noteId, index);
    });
  } else if (pinnedNoteId !== undefined) {
    pinnedPlaces.set(pinnedNoteId, "one-tab");
  }
  /** Each pinned note's editor's own element, moved into wherever it shows (see PinnedSlot). */
  const pinnedHosts = useRef(new Map<number, HTMLDivElement>());
  function pinnedHost(noteId: number): HTMLDivElement {
    let host = pinnedHosts.current.get(noteId);
    if (!host) {
      host = document.createElement("div");
      host.className = "pinned-host";
      pinnedHosts.current.set(noteId, host);
    }
    return host;
  }
  /** A pinned note's editor is open: one-tab mode's, or in any side-by-side column. */
  const pinnedOpen = sideBySide ? sideBySide.columns.some((column) => column.tab?.noteId !== undefined) : pinnedNoteId !== undefined;

  return { pinnedNoteId, pinnedPlaces, pinnedHost, pinnedOpen };
}

/** Where a pinned note's editor (drawn by PinnedNotes) is shown: `host` is moved into this slot. */
export function PinnedSlot({ host }: { host: HTMLDivElement }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slot = ref.current;
    if (!slot) return;
    slot.appendChild(host);
    return () => {
      if (host.parentNode === slot) slot.removeChild(host);
    };
  }, [host]);
  return <div className="pinned-slot" ref={ref} />;
}

interface Props {
  pinned: PinnedPlaces;
  sideBySide: SideBySideView | undefined;
  menus: EditorMenus;
  longTags: LongNoteTags;
  finishAllThen: LongFormEditors["finishAllThen"];
  onViewHierarchy: (note: Note, column: number | undefined) => void;
  setNotice: SetNotice;
}

/** The editors, moved into their slots. Drawn after the slots, so a slot holds its editor before the editor measures itself. */
export function PinnedNotes({ pinned, sideBySide, menus, longTags, finishAllThen, onViewHierarchy, setNotice }: Props) {
  const { pinnedPlaces, pinnedHost } = pinned;
  const { hierarchyFor, alongsideFor } = menus;
  const { tagsPinned, tagsPanel } = longTags;
  return [...pinnedPlaces].map(([noteId, place]) =>
    createPortal(
      <PinnedNote
        noteId={noteId}
        tagsPanel={tagsPinned === noteId && (place === "one-tab" ? !sideBySide : place === sideBySide?.active) ? tagsPanel : undefined}
        onNotice={(text) => setNotice({ text })}
        alongside={place === "one-tab" ? alongsideFor(noteId) : undefined}
        // In a column: Expand that column (its tab is this pinned note's, so the editor goes to one tab as it is).
        expand={place === "one-tab" || !sideBySide ? undefined : { onExpand: () => void finishAllThen(() => sideBySide.onExpand(place)) }}
        // Its editor saves as it goes, and leaving its tab closes it: the temporary tab just takes its place.
        hierarchy={hierarchyFor(noteId, (note) => onViewHierarchy(note, place === "one-tab" ? undefined : place), place)}
      />,
      pinnedHost(noteId),
      String(noteId),
    ),
  );
}
