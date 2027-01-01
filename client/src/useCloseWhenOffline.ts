/* Closing a long editor left alone offline (Specs/long-form.md, "Offline for 5 minutes"). */
import { useEffect, useRef } from "react";
import { withoutMarkers, type Note } from "@nwsnotes/shared";
import { isLiveConnected } from "./live";
import { checkServer, isOffline, isWaiting, lastOnlineAt, onWoken } from "./offline";
import type { NoteSaving } from "./useNoteSaving";

/**
 * An editor of a note already on the server closes by itself after this long offline, if nothing has been
 * written in it since the connection went (see Specs/long-form.md, "Offline for 5 minutes").
 */
const OFFLINE_CLOSE_MS = 5 * 60_000;
/** How often an open editor checks whether it has been offline for that long. */
const OFFLINE_CHECK_MS = 15_000;
/** How often an open editor asks the server whether it's there, while the app thinks it's online. */
const SERVER_CHECK_MS = 60_000;

export interface CloseWhenOfflineInput {
  noteId: number | undefined;
  /** It can only be read here. */
  readOnly: boolean;
  saving: NoteSaving;
  /** In the middle of something: a save, a stroke, the title, a question or a menu. */
  inUse: () => boolean;
  /** Given while the editor should open again read only, on the version it showed, rather than closing. */
  openReadOnly: ((shown: Note) => void) | undefined;
  onNotice: (text: string) => void;
}

export function useCloseWhenOffline({ noteId, readOnly, saving, inUse, openReadOnly, onNotice }: CloseWhenOfflineInput) {
  /** When this editor last asked the server whether it's there (see "Offline for 5 minutes"). */
  const lastServerCheck = useRef(Date.now());

  /**
   * An editor of a note that's on the server closes by itself once the app has been offline for 5 minutes,
   * counted from when it was last known to be online (before the device slept, if it did) or from the last
   * change here, whichever is later, and only if nothing was changed here since the connection went and
   * everything is on the server. Anything else keeps it open: what's written offline waits in the outbox.
   * Not in the middle of a stroke, the title, a question or a menu: it's checked again shortly. With typed details
   * locked in stylus mode it doesn't close: it opens again read only, as if it had been opened offline.
   */
  function closeIfOfflineTooLong() {
    if (readOnly || noteId === undefined || noteId <= 0) return;
    if (!isOffline()) {
      // Online again with everything sent: earlier offline changes no longer keep it open next time.
      if (!isWaiting(noteId)) saving.editedOffline.current = false;
      // The app only notices it's offline when something fails to reach the server, and an editor left alone
      // sends nothing; a dropped connection can also look open for minutes. So it asks: at once with the
      // live-updates connection gone, otherwise every minute.
      if (!isLiveConnected() || Date.now() - lastServerCheck.current >= SERVER_CHECK_MS) {
        lastServerCheck.current = Date.now();
        void checkServer().then(() => {
          if (isOffline()) closeCheck.current();
        });
      }
      return;
    }
    const online = lastOnlineAt();
    if (saving.editedOffline.current || !saving.allSaved() || isWaiting(noteId)) return;
    if (Date.now() - Math.max(saving.lastEdit.current, online) < OFFLINE_CLOSE_MS) return;
    if (inUse()) return;
    // Typed details locked in stylus mode: it stays open, but read only, until it's back online and fetched again.
    if (openReadOnly && saving.shownNote.current) {
      openReadOnly(saving.shownNote.current);
      return;
    }
    onNotice(`"${withoutMarkers(saving.savedTitle.current)}" was closed after 5 minutes offline. It can be read while offline, and edited once you're back online.`);
    void saving.finish();
  }
  const closeCheck = useRef(closeIfOfflineTooLong);
  closeCheck.current = closeIfOfflineTooLong;
  useEffect(() => {
    const id = window.setInterval(() => closeCheck.current(), OFFLINE_CHECK_MS);
    // Woken up: checked as soon as the app knows whether it's online.
    const stop = onWoken(() => closeCheck.current());
    return () => {
      window.clearInterval(id);
      stop();
    };
  }, []);
}
