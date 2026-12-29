import { useEffect, useRef } from "react";
import { LIVE_LEFT_TEAM_CLOSE_CODE, LIVE_LOGGED_OUT_CLOSE_CODE, LIVE_UPDATES_PATH, type EditorMessage, type LiveMessage } from "@nwsnotes/shared";

/** Identifies this page to the server, so it isn't told about its own changes. */
export const connectionId = crypto.randomUUID();

/** The open connection, if any: editor messages (Specs/long-form.md, "One editor per note across windows") go up it. */
let openSocket: WebSocket | undefined;
const messageListeners = new Set<(message: LiveMessage) => void>();
const connectionListeners = new Set<(connected: boolean) => void>();

/** Whether the live-updates connection is open just now. */
export function isLiveConnected(): boolean {
  return openSocket !== undefined;
}

/** Sends an editor message to the server, which relays it to all of this user's pages; false if there's no connection. */
export function sendEditorMessage(message: EditorMessage): boolean {
  if (!openSocket) return false;
  openSocket.send(JSON.stringify(message));
  return true;
}

/** Calls `onMessage` with each message from the server that isn't a plain "data-changed", and `onConnection` when the connection opens or closes. */
export function subscribeLive(onMessage: (message: LiveMessage) => void, onConnection: (connected: boolean) => void): () => void {
  messageListeners.add(onMessage);
  connectionListeners.add(onConnection);
  return () => {
    messageListeners.delete(onMessage);
    connectionListeners.delete(onConnection);
  };
}

function setOpenSocket(ws: WebSocket | undefined) {
  const was = openSocket !== undefined;
  openSocket = ws;
  if (was !== (ws !== undefined)) for (const listener of [...connectionListeners]) listener(ws !== undefined);
}

const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;

/**
 * While `enabled`, keeps a WebSocket open to the server and calls `onChanged` whenever
 * the notes may have changed elsewhere: when the server says so, after reconnecting
 * (a message may have been missed) and when the app comes back on screen. Showing another `team` (or the
 * person's own notes again) opens a new connection for it.
 */
export function useLiveUpdates(enabled: boolean, onChanged: () => void, team?: number) {
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  });

  useEffect(() => {
    if (!enabled) return;

    let socket: WebSocket | undefined;
    let retryTimer: number | undefined;
    let retryMs = FIRST_RETRY_MS;
    let attempts = 0;
    let stopped = false;

    function connect() {
      retryTimer = undefined;
      attempts += 1;
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      // A team's page says so, to hear of changes to the team's notes (see Specs/teams.md).
      const url = `${protocol}//${window.location.host}${LIVE_UPDATES_PATH}?id=${encodeURIComponent(connectionId)}${team === undefined ? "" : `&account=${team}`}`;
      const ws = new WebSocket(url);
      socket = ws;

      ws.onopen = () => {
        retryMs = FIRST_RETRY_MS;
        setOpenSocket(ws);
        // The notes were loaded just before the first attempt; after that, something may have been missed.
        if (attempts > 1) onChangedRef.current();
      };
      ws.onmessage = (event) => {
        let message: Partial<LiveMessage>;
        try {
          message = JSON.parse(String(event.data)) as Partial<LiveMessage>;
        } catch {
          return;
        }
        if (message.type === "data-changed") onChangedRef.current();
        else if (typeof message.type === "string") for (const listener of [...messageListeners]) listener(message as LiveMessage);
      };
      ws.onclose = (event) => {
        if (socket !== ws) return;
        socket = undefined;
        setOpenSocket(undefined);
        // This user's logins were stopped (e.g. their password changed elsewhere): reloading finds out
        // whether this page was logged out too, and shows the login page if so.
        if (event.code === LIVE_LOGGED_OUT_CLOSE_CODE) onChangedRef.current();
        // Taken out of the team this page shows: reloading finds that out, and switches to Personal.
        if (event.code === LIVE_LEFT_TEAM_CLOSE_CODE) {
          onChangedRef.current();
          return;
        }
        if (!stopped) scheduleReconnect();
      };
    }

    function scheduleReconnect() {
      if (retryTimer !== undefined) return;
      retryTimer = window.setTimeout(connect, retryMs);
      retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
    }

    function onVisibilityChange() {
      if (document.visibilityState !== "visible") return;
      if (socket) {
        onChangedRef.current();
      } else {
        // Reconnect now rather than waiting; reconnecting reloads the notes.
        window.clearTimeout(retryTimer);
        retryMs = FIRST_RETRY_MS;
        connect();
      }
    }

    connect();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      socket?.close();
      setOpenSocket(undefined);
    };
  }, [enabled, team]);
}
