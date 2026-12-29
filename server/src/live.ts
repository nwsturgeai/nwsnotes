import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { EDITOR_MESSAGE_MAX_BYTES, LIVE_LEFT_TEAM_CLOSE_CODE, LIVE_LOGGED_OUT_CLOSE_CODE, LIVE_UPDATES_PATH, parseEditorMessage, type LiveMessage } from "@nwsnotes/shared";
import { readCookie, SESSION_COOKIE, sessionKey, sessionUser } from "./auth.js";
import type { Users } from "./users.js";

const PING_INTERVAL_MS = 30_000;

/**
 * Live updates: each open website keeps a WebSocket to /ws. When one page changes
 * the notes, every other page of the same user is told to reload them. Each connection belongs to the user
 * whose cookie opened it.
 *
 * The pages also use the connection to say which long notes they have open, and who may edit them
 * (Specs/long-form.md, "One editor per note across windows"). The server only relays those messages, with the
 * sender's connection id, to all the user's pages (the sender too), and says when a page's connection is gone.
 * It keeps no record of what's open.
 *
 * A page showing a team's notes (see Specs/teams.md) says so (`account` in the address), and is checked
 * against `canView`: it's then told of changes to the team's notebook, as well as of its own person's.
 */
export class LiveUpdates {
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: EDITOR_MESSAGE_MAX_BYTES });
  /**
   * Open connections, with the connection id each page sent, the session that opened it (shared by a
   * browser's tabs, and the same as its cookie is refreshed: see sessionKey) and whether it answered the
   * last ping.
   */
  private readonly clients = new Map<WebSocket, { id: string | undefined; userId: number; accountId: number; session: string | undefined; alive: boolean }>();
  /** Whether a person may see a team's notebook (set once the teams are known; until then, only their own). */
  canView?: (userId: number, accountId: number) => Promise<boolean>;

  constructor(
    private readonly users: Users,
    private readonly sessionSecret: string,
  ) {
    // Ping regularly so idle connections aren't silently dropped, and close any that stopped answering.
    setInterval(() => this.ping(), PING_INTERVAL_MS).unref();
  }

  /** "upgrade" listener for the HTTP(S) server: accepts or refuses a WebSocket connection. */
  readonly handleUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
    void this.upgrade(req, socket, head).catch(() => refuse(socket, 500, "Internal Server Error"));
  };

  private async upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== LIVE_UPDATES_PATH) {
      refuse(socket, 404, "Not Found");
      return;
    }
    // Browsers send cookies with WebSocket requests from any website, so check where it came from.
    if (!isSameOrigin(req)) {
      refuse(socket, 403, "Forbidden");
      return;
    }
    const user = this.users.isReady() ? sessionUser(req, this.users, this.sessionSecret) : undefined;
    if (!user) {
      refuse(socket, 401, "Unauthorized");
      return;
    }
    const id = url.searchParams.get("id") || undefined;
    // A team's page: only for someone in the team (as for its notebook's routes).
    const account = url.searchParams.get("account");
    let accountId = user.id;
    if (account && account !== String(user.id)) {
      accountId = /^\d+$/.test(account) ? Number(account) : NaN;
      if (Number.isNaN(accountId) || !(await this.canView?.(user.id, accountId))) {
        refuse(socket, 404, "Not Found");
        return;
      }
    }
    const session = sessionKey(readCookie(req, SESSION_COOKIE), this.sessionSecret);
    this.wss.handleUpgrade(req, socket, head, (ws) => this.add(ws, id, user.id, accountId, session));
  }

  /**
   * Tells every page of this account, except the one that made the change, to reload: every page of a person
   * (whichever account it shows, as their name and teams show on all of them), and every page showing a team.
   */
  notifyChanged(accountId: number, senderId: string | undefined): void {
    const message: LiveMessage = { type: "data-changed" };
    const text = JSON.stringify(message);
    for (const [ws, client] of this.clients) {
      if ((client.userId !== accountId && client.accountId !== accountId) || (senderId && client.id === senderId)) continue;
      if (ws.readyState === ws.OPEN) ws.send(text);
    }
  }

  /** Sends `message` to every page showing the account (a person's own notes, or a team's), in the order the messages came. */
  private broadcast(accountId: number, message: LiveMessage): void {
    const text = JSON.stringify(message);
    for (const [ws, client] of this.clients) {
      if (client.accountId === accountId && ws.readyState === ws.OPEN) ws.send(text);
    }
  }

  /** A page sent a message: if it's one of the editor messages, every page showing the same account (it too) gets it. */
  private onMessage(ws: WebSocket, data: unknown): void {
    const client = this.clients.get(ws);
    if (!client || !client.id) return;
    let raw: unknown;
    try {
      raw = JSON.parse(String(data));
    } catch {
      return;
    }
    const message = parseEditorMessage(raw);
    // With who sent it, so a team's padlock can name them.
    if (message) this.broadcast(client.accountId, { ...message, from: client.id, fromUser: client.userId, fromName: this.users.byId(client.userId)?.displayName });
  }

  /** A connection is gone, however it ended: forgets it, and tells the user's other pages. */
  private drop(ws: WebSocket): void {
    const client = this.clients.get(ws);
    if (!client) return;
    this.clients.delete(ws);
    // A page that reconnected has a newer connection: its old one closing late doesn't mean it's gone.
    const stillThere = [...this.clients.values()].some((other) => other.id === client.id);
    if (client.id && !stillThere) this.broadcast(client.accountId, { type: "page-gone", page: client.id });
  }

  /** Someone was taken out of a team (or left it): closes their pages showing it, which then switch to Personal. */
  leftTeam(userId: number, teamId: number): void {
    for (const [ws, client] of this.clients) {
      if (client.userId !== userId || client.accountId !== teamId) continue;
      ws.close(LIVE_LEFT_TEAM_CLOSE_CODE, "Not in the team");
      this.drop(ws);
    }
  }

  /**
   * The user's logins stopped working (turned off, or the session version raised): closes their
   * connections, apart from `exceptId`'s (the page that changed its own password, which has a fresh
   * cookie). The pages then check their session, and show the login page.
   */
  logOut(userId: number, exceptId?: string): void {
    for (const [ws, client] of this.clients) {
      if (client.userId !== userId || (exceptId && client.id === exceptId)) continue;
      ws.close(LIVE_LOGGED_OUT_CLOSE_CODE, "Logged out");
      this.drop(ws);
    }
  }

  /**
   * A browser's session cookie (`cookie`) stopped being used there (it logged out, or logged in again, maybe as
   * someone else): closes the connections it opened, i.e. that browser's other tabs, apart from
   * `exceptId`'s. Those pages then check their session, and show the login page if it's not theirs.
   * Other devices, with their own cookies, aren't affected.
   */
  sessionEnded(cookie: string | undefined, exceptId?: string): void {
    const session = sessionKey(cookie, this.sessionSecret);
    if (!session) return;
    for (const [ws, client] of this.clients) {
      if (client.session !== session || (exceptId && client.id === exceptId)) continue;
      ws.close(LIVE_LOGGED_OUT_CLOSE_CODE, "Logged out");
      this.drop(ws);
    }
  }

  /** End-to-end tests only: closes every connection (the database was replaced). */
  logOutEveryone(): void {
    for (const ws of this.clients.keys()) ws.close(LIVE_LOGGED_OUT_CLOSE_CODE, "Logged out");
    this.clients.clear();
  }

  private add(ws: WebSocket, id: string | undefined, userId: number, accountId: number, session: string | undefined): void {
    this.clients.set(ws, { id, userId, accountId, session, alive: true });
    ws.on("pong", () => {
      const client = this.clients.get(ws);
      if (client) client.alive = true;
    });
    ws.on("message", (data) => this.onMessage(ws, data));
    ws.on("close", () => this.drop(ws));
    ws.on("error", (error) => console.error("WebSocket error:", error));
  }

  private ping(): void {
    for (const [ws, client] of this.clients) {
      if (!client.alive) {
        ws.terminate();
        continue;
      }
      client.alive = false;
      ws.ping();
    }
  }
}

/** True if the request's Origin header names this same site. */
function isSameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function refuse(socket: Duplex, status: number, text: string): void {
  socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}
