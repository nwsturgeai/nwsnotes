/* Getting an existing long note ready to open in its editor (Specs/long-form.md, "Opening a long note"). */
import { lifetimeOf, LIFETIME_BIN, type Note } from "@nwsnotes/shared";
import { api, ApiError } from "./api";
import { flush as sendOutbox, goOffline, isOffline, isWaiting } from "./offline";

/** Why an editor can only be read: see LongFormEditor's `readOnly` prop. */
export type ReadOnly = { reason: "offline" } | { reason: "waiting" } | { reason: "error"; error: string };

/** What opening an existing long note found: the version to show, and whether it can only be read. */
type Opened = { note: Note; readOnly?: ReadOnly } | "deleted" | "expired";

/**
 * Gets an existing long note ready to open (Specs/long-form.md, "Opening a long note"): the server's latest
 * version, fetched now, never this device's copy, which may be out of date. Offline, or while its offline
 * changes are still waiting to be sent, or if it can't be fetched, it's this device's copy, read only.
 */
export async function openFresh(note: Note): Promise<Opened> {
  if (isOffline()) return { note, readOnly: { reason: "offline" } };
  if (isWaiting(note.id)) {
    // Its changes are sent first, so the server's version has them.
    await sendOutbox();
    if (isWaiting(note.id)) return { note, readOnly: { reason: isOffline() ? "offline" : "waiting" } };
  }
  try {
    const fresh = await api.getNote(note.id);
    return lifetimeOf(fresh) === LIFETIME_BIN ? "deleted" : { note: fresh };
  } catch (err) {
    if (err instanceof ApiError && err.isUnauthorized) return "expired";
    if (err instanceof ApiError && err.status === 404) return "deleted";
    if (err instanceof ApiError && err.isNetworkError) {
      goOffline();
      return { note, readOnly: { reason: "offline" } };
    }
    return { note, readOnly: { reason: "error", error: `it couldn't be fetched from the server (${err instanceof Error ? err.message : String(err)})` } };
  }
}
