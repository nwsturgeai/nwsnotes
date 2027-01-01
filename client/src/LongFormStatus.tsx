/* What the long editor's bottom row says about the note: who is editing it, why it can only be read, and its colour. */
import { useEffect, useState } from "react";
import type { Note } from "@nwsnotes/shared";
import { noteColour } from "./colours";
import { useNotebook } from "./notebookContext";
import type { ReadOnly } from "./openLongNote";
import type { WindowLock } from "./useWindowLock";
import "./LongFormStatus.css";

/** Why nothing can be changed: read only here, or another window editing the note. Nothing while it can be. */
export function StatusLine({ lock }: { lock: WindowLock }) {
  if (lock.readOnly) return <ReadOnlyLine readOnly={lock.readOnly} />;
  if (!lock.locked) return null;
  return <UpdatedLine taking={lock.status === "taking"} connected={lock.connected} since={lock.updatedAt} updates={lock.updateCount} holderName={lock.holderName} />;
}

/**
 * Why the note isn't white in the notes list, in that colour ("Waiting", "Archived", "Bin", or the tag that
 * tints it): after the pages (or the scissors), in a slot taking the row's free space. Only shown whole: if it
 * doesn't fit, it wraps onto the slot's hidden second line.
 */
export function NoteColourPane({ noteId, note }: { noteId: number | undefined; note: Note | undefined }) {
  const { notes, userCategories: categories } = useNotebook();
  const current = notes.find((each) => each.id === noteId) ?? note;
  const colour = current && noteColour(current, categories);
  if (!colour) return null;
  return (
    <div className="lf-colour-slot">
      <span className="lf-colour-spacer" aria-hidden />
      <span
        className={["lf-colour", colour.lifetime].filter(Boolean).join(" ")}
        style={colour.background ? { background: colour.background } : undefined}
        title={`Its colour in the notes list: ${colour.reason}`}
        data-testid="long-note-colour"
      >
        {colour.reason}
      </span>
    </div>
  );
}

/** How long ago, as the "updated" line says it: "just now", then steps of 5 seconds, then minutes. */
function agoText(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${Math.floor(seconds / 5) * 5} seconds ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
  return "over an hour ago";
}

/**
 * A sign of life in an editor locked by another window: that it's following that window's saves, and how long
 * ago the last one came. Shorter, then just a dot, as the row gets narrower (see .lf-live in LongFormStatus.css).
 * `holderName`: the window is someone else's (a team's note), who is named.
 */
function UpdatedLine({
  taking,
  connected,
  since,
  updates,
  holderName,
}: {
  taking: boolean;
  connected: boolean;
  since: number;
  updates: number;
  holderName?: string;
}) {
  const [, redraw] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => redraw((n) => n + 1), 5000);
    return () => window.clearInterval(id);
  }, []);
  const ago = agoText(Date.now() - since);
  const full = taking
    ? `Waiting for ${holderName ?? "the other window"} to save…`
    : connected
      ? `${holderName ? `${holderName} is editing this note` : "Editing in another window"} · updated ${ago}`
      : `Not connected · updated ${ago}`;
  const medium = taking ? full : connected ? `Updated ${ago}` : "Not connected";
  return (
    <span className={connected || taking ? "lf-live" : "lf-live offline"} title={full}>
      {!taking && <span key={updates} className={updates > 0 ? "lf-live-dot ring" : "lf-live-dot"} aria-hidden />}
      <span className="lf-live-long">{full}</span>
      <span className="lf-live-medium">{medium}</span>
    </span>
  );
}

/** What a read-only editor says about why it is, in full (its tooltip, and the line when there's room). */
export function readOnlyText(readOnly: ReadOnly): string {
  switch (readOnly.reason) {
    case "offline":
      return "Offline: read only. It can be edited once you're back online.";
    case "waiting":
      return "Read only until its offline changes have been sent.";
    case "error":
      return `Read only: ${readOnly.error}.`;
  }
}

/** A read-only editor's line in the bottom row, in place of the "updated" line of one locked by another window. */
function ReadOnlyLine({ readOnly }: { readOnly: ReadOnly }) {
  const full = readOnlyText(readOnly);
  return (
    <span className="lf-live offline lf-read-only" role="status" title={full}>
      <span className="lf-live-dot" aria-hidden />
      <span className="lf-live-long">{full}</span>
      <span className="lf-live-medium">Read only</span>
    </span>
  );
}
