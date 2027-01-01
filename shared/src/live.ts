/* Live updates: the WebSocket, and the messages sent over it. */

/** Address of the live-updates WebSocket. The website adds `?id=<connection id>`. */
export const LIVE_UPDATES_PATH = "/ws";

/** The close code the server ends a live-updates connection with when its user's logins stop working. */
export const LIVE_LOGGED_OUT_CLOSE_CODE = 4001;

/** The close code for a page showing a team when its person is taken out of the team: the page then finds that out and switches to Personal. */
export const LIVE_LEFT_TEAM_CLOSE_CODE = 4002;

/**
 * What a page says about the long note editors it has open, sent up the live-updates WebSocket and
 * relayed by the server to all of that user's pages, the sender too (see Specs/long-form.md, "One editor
 * per note across windows"). `claim` is the page id of the page that made the claim being answered.
 */
export type EditorMessage =
  /** Sent each time a connection opens; every other page answers with `open` for each note it has open. */
  | { type: "hello" }
  /** This page has the note open, and is (or isn't) the one that may change it. */
  | { type: "open"; noteId: number; holding: boolean }
  /** This page wants to edit the note. */
  | { type: "claim"; noteId: number }
  /** The holder's first answer to a claim: it's alive, and is saving. */
  | { type: "saving"; noteId: number; claim: string }
  /** The holder's save reached the server (`lastModifiedDateTime` is the saved version): the claimant may edit. */
  | { type: "released"; noteId: number; claim: string; lastModifiedDateTime: string }
  /** The holder can't hand over. */
  | { type: "not-released"; noteId: number; claim: string; reason: "question" | "not-saved" }
  /** This page closed its editor for the note. */
  | { type: "closed"; noteId: number };

/** Messages the server sends over the live-updates WebSocket. */
export type LiveMessage =
  /** Notes or categories were changed by another page; reload them. */
  | { type: "data-changed" }
  /** The page with this connection id disconnected. */
  | { type: "page-gone"; page: string }
  /**
   * An editor message from the page `from` (possibly this one), with the person whose page it is (their id and
   * display name), so a team's padlock can say who holds the note (see Specs/teams.md).
   */
  | (EditorMessage & { from: string; fromUser?: number; fromName?: string });

/** The most a page's message can be, in bytes: the server drops longer ones. */
export const EDITOR_MESSAGE_MAX_BYTES = 1024;

const EDITOR_REASONS: readonly string[] = ["question", "not-saved"];

function isNoteId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isShortString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64;
}

/**
 * Checks a message a page sent: returns it with only its known fields, or undefined if it isn't one of
 * the editor messages or has anything wrong with it.
 */
export function parseEditorMessage(raw: unknown): EditorMessage | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const m = raw as Record<string, unknown>;
  switch (m.type) {
    case "hello":
      return { type: "hello" };
    case "open":
      return isNoteId(m.noteId) && typeof m.holding === "boolean" ? { type: "open", noteId: m.noteId, holding: m.holding } : undefined;
    case "claim":
      return isNoteId(m.noteId) ? { type: "claim", noteId: m.noteId } : undefined;
    case "closed":
      return isNoteId(m.noteId) ? { type: "closed", noteId: m.noteId } : undefined;
    case "saving":
      return isNoteId(m.noteId) && isShortString(m.claim) ? { type: "saving", noteId: m.noteId, claim: m.claim } : undefined;
    case "released":
      return isNoteId(m.noteId) && isShortString(m.claim) && isShortString(m.lastModifiedDateTime)
        ? { type: "released", noteId: m.noteId, claim: m.claim, lastModifiedDateTime: m.lastModifiedDateTime }
        : undefined;
    case "not-released":
      return isNoteId(m.noteId) && isShortString(m.claim) && typeof m.reason === "string" && EDITOR_REASONS.includes(m.reason)
        ? { type: "not-released", noteId: m.noteId, claim: m.claim, reason: m.reason as "question" | "not-saved" }
        : undefined;
    default:
      return undefined;
  }
}
