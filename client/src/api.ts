import {
  ACCOUNT_HEADER,
  CHANGES_HEADER,
  NOTES_CURSOR_HEADER,
  CHANGE_SOURCE_HEADER,
  CONNECTION_ID_HEADER,
  NOTE_CHANGED_STATUS,
  USER_ID_HEADER,
  type AccountRequest,
  type AccountRequestBody,
  type AllTabRequest,
  type ApiErrorBody,
  type BulkTagsRequest,
  type Category,
  type CategoryRequest,
  type LifetimeStatesRequest,
  type HistoryPage,
  type MadeChange,
  type UndoReply,
  type LifetimeChange,
  type LifetimeRequest,
  type TabMoveRequest,
  type LoginRequest,
  type Me,
  type TeamRole,
  type TeamSummary,
  type GuestInviteLink,
  type GuestJoinResult,
  type BinDaysRequest,
  type NewDaysRequest,
  type RecentHoursRequest,
  type NewUserRequest,
  type PasswordChangeRequest,
  type EmailChangeLink,
  type ShareInviteLink,
  type EmailChangeRequest,
  type AccountChangeRequest,
  type PasswordResetConfirmRequest,
  type PasswordResetRequest,
  type LoginLinkRequest,
  type ServerLogEntry,
  type UserSummary,
  type UserUpdateRequest,
  type NewNoteRequest,
  type Note,
  type NotesChanges,
  type NotesData,
  type Tab,
  type NoteOrderRequest,
  type NoteOrderResponse,
  type NoteStats,
  type GoogleStatus,
  type AlexaLinkCode,
  type AlexaStatus,
  type ApiTokenSummary,
  type CreatedApiToken,
  type SmsLinkCode,
  type SmsStatus,
  type TabRequest,
  type Template,
  type TemplateRequest,
  type WhiteboardLabel,
  type WhiteboardLabelRequest,
  type WhiteboardRect,
  type WhiteboardRectRequest,
  type WhiteboardNote,
  type WhiteboardPlaceRequest,
  type SharedTagsRequest,
  type SharePerson,
  type TagShare,
  type TagSharesRequest,
} from "@nwsnotes/shared";
import { withImagesUploaded } from "./images";
import { connectionId } from "./live";

/** An API call that failed, with everything needed to show the error in full. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly method: string,
    readonly url: string,
    /** HTTP status, or undefined if the server couldn't be reached at all. */
    readonly status?: number,
    readonly statusText?: string,
    readonly responseBody?: string,
    readonly underlying?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** A note edit refused because the note changed elsewhere since the edit started (see baseModifiedDateTime). */
  get isNoteChanged(): boolean {
    return this.status === NOTE_CHANGED_STATUS;
  }

  /** 401: not logged in (the session expired, this user's logins were stopped, or another tab logged in as someone else). */
  get isNotFound(): boolean {
    return this.status === 404;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  /** A field of the server's JSON answer beside `error` (e.g. `guestInvite`), if it sent one. */
  field(name: string): unknown {
    try {
      return (JSON.parse(this.responseBody ?? "") as Record<string, unknown>)[name];
    } catch {
      return undefined;
    }
  }

  /**
   * The server couldn't be reached (no connection, or no reply in time), or the proxy in front of it
   * says it's down (502, 503, 504): the app is offline.
   */
  get isNetworkError(): boolean {
    return this.status === undefined || this.status === 502 || this.status === 503 || this.status === 504;
  }
}

/** A change, or a ping, with no reply in this long counts as the server being unreachable. */
const CHANGE_TIMEOUT_MS = 10_000;
/** A single note can be several pages of handwriting, so it's given longer before the server counts as unreachable. */
const NOTE_TIMEOUT_MS = 30_000;

/** Who this page is showing, once it knows: sent with every request (see USER_ID_HEADER). */
let pageUserId: number | undefined;

/** Who this page is showing (see setPageUser). */
export function pageUser(): number | undefined {
  return pageUserId;
}

/** The History changes each reply (by its parsed body) says its request made: see changesMadeBy. */
const madeChanges = new WeakMap<object, MadeChange[]>();

/**
 * The History changes a change's reply said it made, for Undo. Only a reply straight from the server has
 * them: a change queued while offline (whose result is made on this device) has none.
 */
export function changesMadeBy(result: unknown): MadeChange[] | undefined {
  return typeof result === "object" && result !== null ? madeChanges.get(result) : undefined;
}

/** Where each GET /api/notes reply (by its parsed body) is up to: see cursorOf. */
const cursors = new WeakMap<object, string>();

/** Where data from GET /api/notes is up to, for asking for only what changed since (api.getNoteChanges). */
export function cursorOf(data: NotesData): string | undefined {
  return cursors.get(data);
}

/** Who this page now shows (undefined: nobody, e.g. after logging out). Set by `offline.ts`, which keeps each user's copy apart. */
export function setPageUser(id: number | undefined) {
  pageUserId = id;
}

/** The team whose notebook this page shows, if it shows a team's (see Specs/teams.md): sent with every request (ACCOUNT_HEADER). */
let pageTeamId: number | undefined;

/** The team this page shows, or undefined for the person's own notes. */
export function pageTeam(): number | undefined {
  return pageTeamId;
}

/** The headers naming the page's user and team, for requests made without `request` (images). */
export function pageHeaders(): Record<string, string> {
  return {
    ...(pageUserId !== undefined && { [USER_ID_HEADER]: String(pageUserId) }),
    ...(pageTeamId !== undefined && { [ACCOUNT_HEADER]: String(pageTeamId) }),
  };
}

/** Which team the page now shows (undefined: the person's own notes). Set by `offline.ts`, which keeps each account's copy apart. */
export function setPageTeam(id: number | undefined) {
  pageTeamId = id;
}

async function request<T>(method: string, url: string, body?: unknown, extraHeaders?: Record<string, string>): Promise<T> {
  const headers: Record<string, string> = { ...pageHeaders(), ...extraHeaders };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  // Loading every note can take a while on a slow connection, so only changes, pings and single notes time out.
  const timesOut = method !== "GET" || url === PING_URL || NOTE_URL.test(url) || url.startsWith(`${NOTE_CHANGES_URL}?`);
  const controller = new AbortController();
  const timer = timesOut ? window.setTimeout(() => controller.abort(), NOTE_URL.test(url) ? NOTE_TIMEOUT_MS : CHANGE_TIMEOUT_MS) : undefined;
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: "same-origin",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    const reason = controller.signal.aborted ? "no reply in time" : error instanceof Error ? error.message : String(error);
    throw new ApiError(`Couldn't reach the server (${reason}).`, method, url, undefined, undefined, undefined, error);
  } finally {
    window.clearTimeout(timer);
  }

  const text = await response.text();
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`.trim();
    try {
      const parsed = JSON.parse(text) as Partial<ApiErrorBody>;
      if (parsed.error) message = parsed.error;
    } catch {
      // Not JSON; keep the status as the message.
    }
    throw new ApiError(message, method, url, response.status, response.statusText, text);
  }

  // An answer with nothing to say (204).
  if (text === "") return undefined as T;
  let parsed: T;
  try {
    parsed = JSON.parse(text) as T;
  } catch (error) {
    throw new ApiError("The server sent a response that isn't valid JSON.", method, url, response.status, response.statusText, text, error);
  }
  const cursor = response.headers.get(NOTES_CURSOR_HEADER);
  if (cursor && typeof parsed === "object" && parsed !== null) cursors.set(parsed, cursor);
  const made = response.headers.get(CHANGES_HEADER);
  if (made && typeof parsed === "object" && parsed !== null) {
    try {
      madeChanges.set(parsed, JSON.parse(decodeURIComponent(made)) as MadeChange[]);
    } catch {
      // Not readable: the change just can't be undone from the notes page.
    }
  }
  return parsed;
}

/** Set only while `byVoice` starts its requests. */
let voiceSource = false;

/**
 * Starts the requests `start` makes as a voice command's (the Conversation page's): their History
 * entries end "by voice". Requests read it as they start (before their first await), so only those
 * `start` makes straight away are marked.
 */
export function byVoice<T>(start: () => Promise<T>): Promise<T> {
  voiceSource = true;
  try {
    return start();
  } finally {
    voiceSource = false;
  }
}

/**
 * While set, changes go to this account rather than the page's: offline.ts sending the waiting changes of
 * another account opened on this device (the person's own id, or a team's). See `asAccount`.
 */
let sendingAs: number | undefined;

/**
 * Makes the change `call` starts go to `account` (the person's own id, or a team's) whatever the page shows.
 * The change's headers are made as it starts, so this only needs to hold while `call` runs, not until it's done.
 */
export function asAccount<T>(account: number, call: () => Promise<T>): Promise<T> {
  sendingAs = account;
  try {
    return call();
  } finally {
    sendingAs = undefined;
  }
}

/**
 * Changes send this page's connection id, so the server doesn't notify this page about them (and a voice command says so),
 * and the account they're for when it isn't the page's (see `asAccount`).
 */
const changeHeaders = (): Record<string, string> => ({
  [CONNECTION_ID_HEADER]: connectionId,
  ...(voiceSource && { [CHANGE_SOURCE_HEADER]: "voice" }),
  ...(sendingAs !== undefined && { [ACCOUNT_HEADER]: String(sendingAs) }),
});

const PING_URL = "/api/notes/ping";
/** What changed in the notes: small, so it times out like a change. */
const NOTE_CHANGES_URL = "/api/notes/changes";
/** One note (GET /api/notes/:id): opening a long note waits for it, so it times out (see CHANGE_TIMEOUT_MS). */
const NOTE_URL = /^\/api\/notes\/\d+$/;

/**
 * The server API. The note changes here always go to the server; the notes page and long editor
 * make them through `offline.ts` instead, which queues them while offline.
 */
export const api = {
  getNotes: () => request<NotesData>("GET", "/api/notes"),
  /** Only what changed since `cursor` (see cursorOf), or `{ full: true }` if everything must be loaded again. */
  getNoteChanges: (cursor: string) => request<NotesChanges>("GET", `${NOTE_CHANGES_URL}?since=${encodeURIComponent(cursor)}`),
  /** Whether the server can be reached (and the session is still valid), without loading every note. */
  ping: () => request<{ ok: true }>("GET", PING_URL),
  /** One note, as the server has it now (a long note is always opened from this). */
  getNote: (id: number) => request<Note>("GET", `/api/notes/${id}`),
  /** Images its details name that the server doesn't have yet are uploaded from this device (see withImagesUploaded). */
  addNote: (body: NewNoteRequest) => {
    const headers = changeHeaders();
    return withImagesUploaded(() => request<Note>("POST", "/api/notes", body, headers), headers[ACCOUNT_HEADER]);
  },
  /**
   * `base`: the note's lastModifiedDateTime when the edit started; refused (isNoteChanged) if it has changed since.
   * Images its details name that the server doesn't have yet are uploaded from this device (see withImagesUploaded).
   */
  updateNote: (id: number, body: NewNoteRequest, base?: string) => {
    const headers = changeHeaders();
    return withImagesUploaded(
      () => request<Note>("PUT", `/api/notes/${id}`, { ...body, ...(base !== undefined && { baseModifiedDateTime: base }) }, headers),
      headers[ACCOUNT_HEADER],
    );
  },
  deleteNote: (id: number) => request<{ ok: true }>("DELETE", `/api/notes/${id}`, undefined, changeHeaders()),
  /** Multi-select: add and remove tags on several notes in one save; returns the updated notes. */
  bulkTags: (body: BulkTagsRequest) => request<Note[]>("PUT", "/api/notes/bulk-tags", body, changeHeaders()),
  /** Edit-order mode: a note dragged onto another tab gets that tab's tags (refused, isNoteChanged, if it has changed since `base`). */
  moveNoteToTab: (id: number, body: TabMoveRequest) => request<Note>("PUT", `/api/notes/${id}/tab-move`, body, changeHeaders()),
  /** `tagsChangedDateTime`: only for a change made offline, the time it was made. */
  setLifetime: (id: number, lifetime: LifetimeChange, tagsChangedDateTime?: string) =>
    request<Note>(
      "PUT",
      `/api/notes/${id}/lifetime`,
      { lifetime, ...(tagsChangedDateTime && { tagsChangedDateTime }) } satisfies LifetimeRequest,
      changeHeaders(),
    ),
  /**
   * The Settings Lifetime buttons, and edit-order mode's (with `noteIds`: only those notes); each
   * returns how many notes changed (or were deleted).
   */
  bulkLifetime: (action: "reset-new" | "archived-to-bin" | "waiting-to-archived" | "empty-bin", noteIds?: number[]) =>
    request<{ count: number }>("POST", `/api/notes/${action}`, noteIds && { noteIds }, changeHeaders()),
  addCategory: (body: CategoryRequest) => request<Category>("POST", "/api/categories", body, changeHeaders()),
  updateCategory: (id: number, body: CategoryRequest) =>
    request<Category>("PUT", `/api/categories/${id}`, body, changeHeaders()),
  /** The notebook's custom Active states, every one in order (Personal notebooks only); returns the Lifetime category. */
  setLifetimeStates: (body: LifetimeStatesRequest) => request<Category>("PUT", "/api/categories/lifetime-states", body, changeHeaders()),
  deleteCategory: (id: number) => request<{ ok: true }>("DELETE", `/api/categories/${id}`, undefined, changeHeaders()),
  /** The user categories' order (every id, once each); returns all categories, Lifetime last. */
  tagShares: (tagId: number) => request<TagShare[]>("GET", `/api/tags/${tagId}/shares`),
  setTagShares: (tagId: number, body: TagSharesRequest) => request<TagShare[]>("PUT", `/api/tags/${tagId}/shares`, body, changeHeaders()),
  sharePeople: () => request<SharePerson[]>("GET", "/api/shares/people"),
  setSharedTags: (body: SharedTagsRequest) => request<Category | null>("PUT", "/api/shared-tags", body, changeHeaders()),
  /** Stops seeing a tag shared with you (its owner is emailed). */
  leaveSharedTag: (tagId: number) => request<{ ok: true }>("DELETE", `/api/shared-tags/${tagId}`, undefined, changeHeaders()),
  reorderCategories: (ids: number[]) => request<Category[]>("PUT", "/api/categories/order", { ids }, changeHeaders()),
  /** The tabs' order (every id, once each). */
  reorderTabs: (ids: number[]) => request<Tab[]>("PUT", "/api/tabs/order", { ids }, changeHeaders()),
  addTab: (body: TabRequest) => request<Tab>("POST", "/api/tabs", body, changeHeaders()),
  updateTab: (id: number, body: TabRequest) => request<Tab>("PUT", `/api/tabs/${id}`, body, changeHeaders()),
  setAllTab: (body: AllTabRequest) => request<AllTabRequest>("PUT", "/api/tabs/all", body, changeHeaders()),
  addTemplate: (body: TemplateRequest) => request<Template>("POST", "/api/templates", body, changeHeaders()),
  /** A template's new body (its name can't change). */
  updateTemplate: (id: number, body: TemplateRequest) => request<Template>("PUT", `/api/templates/${id}`, body, changeHeaders()),
  deleteTemplate: (id: number) => request<{ ok: true }>("DELETE", `/api/templates/${id}`, undefined, changeHeaders()),
  setNoteOrder: (body: NoteOrderRequest) => request<NoteOrderResponse>("PUT", "/api/notes/order", body, changeHeaders()),
  /** Places a note on a whiteboard tab (or moves it there). */
  placeOnWhiteboard: (tabId: number, noteId: number, body: WhiteboardPlaceRequest) =>
    request<WhiteboardNote>("PUT", `/api/tabs/${tabId}/whiteboard/${noteId}`, body, changeHeaders()),
  /** Takes a note off a whiteboard tab's board, back onto its bench. */
  benchFromWhiteboard: (tabId: number, noteId: number) =>
    request<{ ok: true }>("DELETE", `/api/tabs/${tabId}/whiteboard/${noteId}`, undefined, changeHeaders()),
  /** Adds a text label to a whiteboard tab, or changes one (the whole label). */
  saveWhiteboardLabel: (tabId: number, labelId: string, body: WhiteboardLabelRequest) =>
    request<WhiteboardLabel>("PUT", `/api/tabs/${tabId}/whiteboard-labels/${labelId}`, body, changeHeaders()),
  /** Deletes a text label from a whiteboard tab. */
  deleteWhiteboardLabel: (tabId: number, labelId: string) =>
    request<{ ok: true }>("DELETE", `/api/tabs/${tabId}/whiteboard-labels/${labelId}`, undefined, changeHeaders()),
  /** Adds a rectangle to a whiteboard tab, or changes one (the whole rectangle). */
  saveWhiteboardRect: (tabId: number, rectId: string, body: WhiteboardRectRequest) =>
    request<WhiteboardRect>("PUT", `/api/tabs/${tabId}/whiteboard-rects/${rectId}`, body, changeHeaders()),
  /** Deletes a rectangle from a whiteboard tab. */
  deleteWhiteboardRect: (tabId: number, rectId: string) =>
    request<{ ok: true }>("DELETE", `/api/tabs/${tabId}/whiteboard-rects/${rectId}`, undefined, changeHeaders()),
  deleteTab: (id: number) => request<{ ok: true }>("DELETE", `/api/tabs/${id}`, undefined, changeHeaders()),
  /** Reminders: the server's public push key, and registering or forgetting this device. */
  history: (before?: number) => request<HistoryPage>("GET", `/api/history${before === undefined ? "" : `?before=${before}`}`),
  undo: (changeIds: number[]) => request<UndoReply>("POST", "/api/history/undo", { changeIds }, changeHeaders()),
  revert: (toChangeId: number) => request<{ undone: number }>("POST", "/api/history/revert", { toChangeId }, changeHeaders()),

  pushKey: () => request<{ publicKey: string }>("GET", "/api/push/key"),
  pushSubscribe: (subscription: PushSubscriptionJSON) => request<{ ok: true }>("POST", "/api/push/subscribe", subscription),
  pushUnsubscribe: (endpoint: string) => request<{ ok: true }>("POST", "/api/push/unsubscribe", { endpoint }),
  /** Sends "Test reminder" to every device; returns how many it reached. */
  pushTest: () => request<{ count: number }>("POST", "/api/push/test"),
  login: (body: LoginRequest) => {
    // Whoever logs in, this page then finds out who it's showing (api.me) before saying so again.
    setPageUser(undefined);
    return request<{ ok: true }>("POST", "/api/login", body, changeHeaders());
  },
  logout: () => request<{ ok: true }>("POST", "/api/logout", undefined, changeHeaders()),
  /** Who is logged in. */
  me: () => request<Me>("GET", "/api/me"),
  myStats: () => request<NoteStats>("GET", "/api/me/stats"),
  /** Adding notes by text message: whether a phone is linked, a code to link one, and unlinking it. */
  smsStatus: () => request<SmsStatus>("GET", "/api/me/sms"),
  smsLinkCode: () => request<SmsLinkCode>("POST", "/api/me/sms/link-code"),
  smsUnlink: () => request<SmsStatus>("DELETE", "/api/me/sms"),
  /** Adding notes by Alexa: whether it's linked, a code to link it, and unlinking it. */
  alexaStatus: () => request<AlexaStatus>("GET", "/api/me/alexa"),
  alexaLinkCode: () => request<AlexaLinkCode>("POST", "/api/me/alexa/link-code"),
  alexaUnlink: () => request<AlexaStatus>("DELETE", "/api/me/alexa"),
  /** Connected apps: the tokens other apps add notes with (the token itself is only ever in the answer that makes it). */
  apiTokens: () => request<ApiTokenSummary[]>("GET", "/api/me/api-tokens"),
  createApiToken: (name: string) => request<CreatedApiToken>("POST", "/api/me/api-tokens", { name }),
  deleteApiToken: (id: string) => request<ApiTokenSummary[]>("DELETE", `/api/me/api-tokens/${encodeURIComponent(id)}`),
  /** Google Calendar: whether it's connected, and disconnecting it (connecting is a visit to GOOGLE_CONNECT_PATH). */
  googleStatus: () => request<GoogleStatus>("GET", "/api/google"),
  googleDisconnect: () => request<GoogleStatus>("POST", "/api/google/disconnect"),
  /** Changing your own password: this page stays logged in, your other devices are logged out. */
  changePassword: (body: PasswordChangeRequest) => request<{ ok: true }>("PUT", "/api/me/password", body, changeHeaders()),
  /** Settings: how many days your notes stay in the Bin before they're deleted. Returns who is logged in, with it. */
  setBinDays: (body: BinDaysRequest) => request<Me>("PUT", "/api/me/bin-days", body, changeHeaders()),
  /** Settings: how many days your new notes stay New before they become Active. Returns who is logged in, with it. */
  setNewDays: (body: NewDaysRequest) => request<Me>("PUT", "/api/me/new-days", body, changeHeaders()),
  setRecentHours: (body: RecentHoursRequest) => request<Me>("PUT", "/api/me/recent-hours", body, changeHeaders()),
  changeAccount: (body: AccountChangeRequest) => request<Me>("PUT", "/api/me/account", body, changeHeaders()),
  /** Emails a link to the new email; the change is made once it's opened. Returns the new email as the server took it. */
  askToChangeEmail: (body: EmailChangeRequest) => request<{ loginName: string }>("POST", "/api/me/email", body),
  checkEmailLink: (token: string) => request<EmailChangeLink>("POST", "/api/email-change/check", { token }),
  confirmEmailChange: (token: string) => request<{ loginName: string }>("POST", "/api/email-change/confirm", { token }),
  /** The page a sharing request's emailed link opens. */
  checkShareInvite: (token: string) => request<ShareInviteLink>("POST", "/api/share-invite/check", { token }),
  answerShareInvite: (token: string, accept: boolean) => request<{ ok: true }>("POST", `/api/share-invite/${accept ? "accept" : "decline"}`, { token }),
  /** The users page (admin only). */
  users: (changesSince: Date) => request<UserSummary[]>("GET", `/api/users?changesSince=${encodeURIComponent(changesSince.toISOString())}`),
  /** The whole database's size (bytes), from pg_database_size. */
  databaseSize: () => request<{ bytes: number }>("GET", "/api/users/database-size"),
  addUser: (body: NewUserRequest) => request<{ user: UserSummary; password: string }>("POST", "/api/users", body),
  updateUser: (id: number, body: UserUpdateRequest) => request<UserSummary>("PUT", `/api/users/${id}`, body),
  resetPassword: (id: number) => request<{ password: string }>("POST", `/api/users/${id}/reset-password`),
  /** The public sign-up page: asking for an account, which an admin then confirms. */
  requestAccount: (body: AccountRequestBody) => request<{ ok: true }>("POST", "/api/account-requests", body),
  /** Forgotten passwords (public): asking for the emailed link, checking it, and choosing the new password. */
  askForPasswordLink: (body: PasswordResetRequest) => request<void>("POST", "/api/password-reset", body),
  checkPasswordLink: (token: string) => request<{ loginName: string }>("POST", "/api/password-reset/check", { token }),
  resetPasswordByLink: (body: PasswordResetConfirmRequest) => request<void>("POST", "/api/password-reset/confirm", body),
  /** Logging in with an emailed link (public): asking for it, checking and using the link, or typing its code. */
  askForLoginLink: (body: LoginLinkRequest) => request<void>("POST", "/api/login-link", body),
  checkLoginLink: (token: string) => request<{ loginName: string }>("POST", "/api/login-link/check", { token }),
  useLoginLink: (token: string) => {
    setPageUser(undefined);
    return request<{ ok: true }>("POST", "/api/login-link/use", { token }, changeHeaders());
  },
  useLoginCode: (code: string) => {
    setPageUser(undefined);
    return request<{ ok: true }>("POST", "/api/login-link/code", { code }, changeHeaders());
  },
  /** Account requests waiting to be confirmed (admin only). */
  accountRequests: () => request<AccountRequest[]>("GET", "/api/users/requests"),
  /** Makes the user; `emailed` says whether they were emailed that it's ready. */
  confirmAccountRequest: (id: number) => request<{ user: UserSummary; emailed: boolean }>("POST", `/api/users/requests/${id}/confirm`),
  declineAccountRequest: (id: number) => request<{ ok: true }>("DELETE", `/api/users/requests/${id}`),
  /** The Teams page (see Specs/teams.md): the teams you're in, or with `all` every team (the site admin only). */
  teams: (all: boolean) => request<TeamSummary[]>("GET", all ? "/api/teams?all=1" : "/api/teams"),
  createTeam: (body: { displayName: string; initials: string }) => request<TeamSummary>("POST", "/api/teams", body, changeHeaders()),
  updateTeam: (id: number, body: { displayName?: string; initials?: string; noteLimit?: number }) =>
    request<TeamSummary>("PUT", `/api/teams/${id}`, body, changeHeaders()),
  addTeamMember: (id: number, body: { loginName: string; role: TeamRole }) => request<TeamSummary>("POST", `/api/teams/${id}/members`, body, changeHeaders()),
  setTeamRole: (id: number, userId: number, role: TeamRole) => request<TeamSummary>("PUT", `/api/teams/${id}/members/${userId}`, { role }, changeHeaders()),
  /** Takes someone out of a team; your own id is leaving it. */
  removeTeamMember: (id: number, userId: number) => request<{ ok: true; loggedOut?: boolean }>("DELETE", `/api/teams/${id}/members/${userId}`, undefined, changeHeaders()),
  /** Guests (see "Guests" in Specs/teams.md): inviting someone without an account, sending it again, and removing it. */
  inviteGuest: (id: number, loginName: string) => request<TeamSummary>("POST", `/api/teams/${id}/guest-invites`, { loginName }, changeHeaders()),
  resendGuestInvite: (id: number, inviteId: number) => request<TeamSummary>("POST", `/api/teams/${id}/guest-invites/${inviteId}/resend`, undefined, changeHeaders()),
  cancelGuestInvite: (id: number, inviteId: number) => request<TeamSummary>("DELETE", `/api/teams/${id}/guest-invites/${inviteId}`, undefined, changeHeaders()),
  /** The public join page an invite's emailed link opens. */
  checkGuestInvite: (token: string) => request<GuestInviteLink>("POST", "/api/guest-invite/check", { token }),
  joinAsGuest: (token: string, displayName: string) => {
    setPageUser(undefined);
    return request<GuestJoinResult>("POST", "/api/guest-invite/join", { token, displayName }, changeHeaders());
  },
  /** The server's recent errors and warnings, the most recently seen first (admins only). */
  serverLog: () => request<ServerLogEntry[]>("GET", "/api/server-log"),
  clearServerLog: () => request<{ ok: true }>("DELETE", "/api/server-log"),
};
