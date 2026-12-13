import { SHARE_TARGET_PATH, sharedNote, type SharedNote } from "@nwsnotes/shared";

/**
 * Sharing text to the installed Android app (see "Sharing to nwsnotes" in Specs/offline-and-updates.md).
 * The manifest's share target opens /share?title=…&text=…&url=…. That's kept in session storage (so it
 * survives logging in first) and the address becomes "/", then the app makes the note once it's loaded.
 */
const STORAGE_KEY = "nwsnotes.shared";

/** Called once at startup, before the app reads its address. */
export function captureShare() {
  if (window.location.pathname !== SHARE_TARGET_PATH) return;
  const params = new URLSearchParams(window.location.search);
  const note = sharedNote({ title: params.get("title"), text: params.get("text"), url: params.get("url") });
  try {
    if (note) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(note));
  } catch {
    // Storage unavailable: nothing can be kept, so nothing is made.
  }
  window.history.replaceState(window.history.state, "", "/");
}

/** The shared note waiting to be made, if any; taken, so it's made only once. */
export function takeShare(): SharedNote | undefined {
  try {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    if (saved === null) return undefined;
    sessionStorage.removeItem(STORAGE_KEY);
    return JSON.parse(saved) as SharedNote;
  } catch {
    return undefined;
  }
}
