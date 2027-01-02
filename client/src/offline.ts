import { useSyncExternalStore } from "react";
import {
  isLifetimeTag,
  isLongForm,
  lifetimeOf,
  takesLifetimeChoice,
  LIFETIME_CHANGES,
  LIFETIME_NEW,
  LIFETIME_WAITING,
  sameTags,
  TITLE_MAX_LENGTH,
  withoutMarkers,
  type LifetimeChange,
  type NewNoteRequest,
  type Note,
  type Me,
  type NotesData,
  type WhiteboardLabel,
  type WhiteboardLabelRequest,
  type WhiteboardRect,
  type WhiteboardRectRequest,
  type WhiteboardNote,
  type WhiteboardPlaceRequest,
} from "@nwsnotes/shared";
import { ApiError, api, asAccount, setPageTeam, setPageUser } from "./api";
import { idbAvailable, idbDelete, idbGet, idbSet } from "./offlineStore";

/*
 * Offline use. The notes page and the long editor add, edit, archive (etc.) and delete notes
 * through the functions here rather than `api` directly. Online, they go straight to the server.
 * Offline (the server couldn't be reached), or while earlier offline changes are still waiting,
 * they go into an outbox kept in IndexedDB and are applied to the local copy straight away. When the
 * server answers again the outbox is sent in order, one entry at a time.
 *
 * Notes created offline get a temporary negative id (-1001, -1002, ...) until their add is sent;
 * the real id then replaces it everywhere, and later changes made with the temporary id still work.
 *
 * A typed regular note added on the notes page goes into the outbox online too ("saved in the background"):
 * it shows straight away and the page is free for the next note while the add is sent. Such an add is sent
 * like any other, but its save isn't announced ("1 offline change saved"), and it doesn't make the next
 * reload load everything. If the server refuses it, the note goes and the notice says why (see `LostChange`).
 *
 * Placing a note on a whiteboard tab, moving it there or benching it (Specs/whiteboard.md) goes the same
 * way: offline it waits in the outbox (behind the add of a note created offline, by its temporary id),
 * and the board shows it straight away. Adding, changing or deleting a whiteboard's text label or rectangle does
 * too; their ids are made here (UUIDs), so they need no temporary ones.
 *
 * A change that alters a note's tags carries the time it was made (tagsChangedDateTime), so the
 * server records when the tags changed rather than when the change reached it.
 *
 * The offline copy and the outbox are kept under the account's id (the logged-in person's own, or the team's
 * whose notes the page shows: see Specs/teams.md), so two people using the same device never see each other's
 * notes, and a team's notes never mix with a person's. Logging out clears every account's opened on the device.
 *
 * Tabs in one browser share the outbox. Each tab re-reads it before deciding whether a change can go
 * straight to the server, so a change never overtakes one another tab queued earlier, and tells the
 * others (a BroadcastChannel) whenever it changes it, so they show those changes too and, if they can
 * reach the server, send them. Logging out in one tab logs the others out as well.
 */

type OutboxEntry = { seq: number; sending?: boolean } & (
  /** `background`: added online, saved in the background (see above), rather than added while offline. */
  | { kind: "add"; tempId: number; body: NewNoteRequest; background?: boolean }
  /**
   * `longForm`: the note is a long note, so if the server finds it changed since `startedFrom` (the version
   * the edit started from; several edits merged into one keep the earliest), or gone, the edit is saved as a
   * new "(offline copy)" note rather than replacing it or being dropped. Other notes are sent without a check.
   */
  | { kind: "update"; noteId: number; body: NewNoteRequest; longForm?: boolean; startedFrom?: string }
  | { kind: "lifetime"; noteId: number; lifetime: LifetimeChange; tagsChangedDateTime?: string }
  | { kind: "delete"; noteId: number }
  /** A note placed on a whiteboard tab, or moved there (`place`), or taken off it, back onto the bench (`place` missing). */
  | { kind: "whiteboard"; tabId: number; noteId: number; place?: WhiteboardPlaceRequest }
  /** A text label added to a whiteboard tab or changed (`label`, the whole label), or deleted (`label` missing). */
  | { kind: "label"; tabId: number; labelId: string; label?: WhiteboardLabelRequest }
  /** A rectangle added to a whiteboard tab or changed (`rect`, the whole rectangle), or deleted (`rect` missing). */
  | { kind: "rect"; tabId: number; rectId: string; rect?: WhiteboardRectRequest }
);

/** Whether an entry is about something on a whiteboard that isn't a note (a label or a rectangle). */
const notAboutNote = (entry: OutboxEntry): entry is Extract<OutboxEntry, { kind: "label" | "rect" }> => entry.kind === "label" || entry.kind === "rect";

/** Everything about the waiting changes, stored as one value so tabs on one device can share it. */
interface Pending {
  outbox: OutboxEntry[];
  /** The latest local version of each note the outbox changes (null: deleted), laid over reloaded data. */
  latest: Record<number, Note | null>;
  /** Temporary ids of notes whose add has been sent -> their real ids. */
  idMap: Record<number, number>;
  /**
   * The whiteboard changes waiting, by "tabId:noteId" (the note's id when queued): the row now, or null when
   * benched, laid over reloaded data. Missing in waiting changes stored before whiteboards could change offline.
   */
  places?: Record<string, WhiteboardNote | null>;
  /** The label changes waiting, by label id: the label now, or null when deleted, laid over reloaded data. */
  labels?: Record<string, WhiteboardLabel | null>;
  /** The rectangle changes waiting, by rectangle id: the rectangle now, or null when deleted, laid over reloaded data. */
  rects?: Record<string, WhiteboardRect | null>;
  nextTempId: number;
  nextSeq: number;
}

/** Who was last logged in here, so the app can open offline from their copy. */
const USER_KEY = "nwsnotes.user";
const FIRST_TEMP_ID = -1001;
/** While offline, how often to check whether the server can be reached again. */
const PROBE_MS = 15_000;

const emptyPending = (): Pending => ({ outbox: [], latest: {}, idMap: {}, places: {}, labels: {}, rects: {}, nextTempId: FIRST_TEMP_ID, nextSeq: 1 });

/** A whiteboard change's key in `Pending.places`. */
const placeKey = (tabId: number, noteId: number) => `${tabId}:${noteId}`;

let pending: Pending = emptyPending();
/**
 * Whose copy and outbox these are: the account's (the person's own id, or the team's); undefined until the
 * app knows who is logged in.
 */
let userId: number | undefined;
/** Who is logged in (the same as `userId` unless the page shows a team). */
let personId: number | undefined;
/** The accounts whose copies this device keeps (the person's and the teams they opened here), to clear them all on logging out. */
const OPENED_KEY = "nwsnotes.opened";
/** The account last viewed on this device (a team's id; missing for the person's own), for opening the app on it. */
const LAST_ACCOUNT_KEY = "nwsnotes.account";
const pendingKey = (id: number) => `pending:${id}`;
const dataKey = (id: number) => `data:${id}`;
/** The data the app is showing (kept by the app), to build offline versions of notes from. */
let data: NotesData | undefined;

export interface OfflineState {
  offline: boolean;
  /**
   * Saving on this device failed (the offline copy of the data, or the waiting changes), e.g. because its
   * storage is full: notes opened offline may be out of date. Cleared once a save works again.
   */
  storageFailed: boolean;
  /** How many changes are waiting to be sent. */
  pendingCount: number;
  /** Notes with changes still waiting to be sent (temporary ids included). */
  pendingIds: ReadonlySet<number>;
}

let state: OfflineState = { offline: false, storageFailed: false, pendingCount: 0, pendingIds: new Set() };
const listeners = new Set<() => void>();
let probeTimer: number | undefined;

function publish(change?: Partial<OfflineState>) {
  if (needsFullLoad()) waitedSinceFullLoad = true;
  state = {
    ...state,
    ...change,
    pendingCount: pending.outbox.length,
    pendingIds: new Set(Object.keys(pending.latest).map(Number)),
  };
  settleWaiters();
  for (const listener of listeners) listener();
}

/**
 * Whether there are changes waiting to be sent (or not yet tidied away once sent) that mean only loading everything
 * can bring what's shown up to date (see `canApplyChanges`). Not for notes saved in the background and nothing else: one the server refuses isn't on the page once it's
 * reloaded, as `withPending` leaves out a note with a temporary id that's no longer waiting.
 */
function needsFullLoad(): boolean {
  const background = new Set(pending.outbox.flatMap((entry) => (entry.kind === "add" && entry.background ? [entry.tempId] : [])));
  return pending.outbox.some((entry) => !(entry.kind === "add" && entry.background)) || Object.keys(pending.latest).some((id) => !background.has(Number(id)));
}

/** Whether this tab has seen changes waiting since `loadedInFull` (see `canApplyChanges`). */
let waitedSinceFullLoad = false;

/** Everything was just loaded from the server (GET /api/notes), with the changes waiting laid over it. */
export function loadedInFull() {
  waitedSinceFullLoad = needsFullLoad();
}

/**
 * Whether what's shown can be brought up to date with only what changed on the server (GET /api/notes/changes).
 * Not once changes have waited here since everything was last loaded: the server may have refused one (an edit to a
 * note deleted meanwhile, say), which changes nothing there, so only loading everything again takes it off the page.
 */
export function canApplyChanges(): boolean {
  return !waitedSinceFullLoad;
}

/** The offline state, for components (re-renders when it changes). */
export function useOfflineState(): OfflineState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export function isOffline(): boolean {
  return state.offline;
}

/** What the app does when syncing changes something it shows. */
interface Handlers {
  /**
   * The outbox was sent: `saved` changes reached the server (not counting notes saved in the background); `lost` are
   * the changes the server refused; `copies` are long notes whose offline changes clashed with others (or the note
   * was deleted), saved as new notes. Not called when the only changes sent were notes saved in the background.
   */
  onSynced: (saved: number, lost: LostChange[], copies: OfflineCopy[]) => void;
  /** A note created offline now has its real id (and the server's version of it). */
  onRemapped: (tempId: number, note: Note) => void;
  /** The session expired; the outbox is kept and sent after logging in again. */
  onSessionExpired: () => void;
  /** Another tab changed the waiting changes: lay them over what's shown (withPending). */
  onPendingChanged: () => void;
  /** Another tab logged this user out. */
  onLoggedOut: () => void;
}

/** A change the server refused when it was sent from the outbox, so it was dropped. */
export interface LostChange {
  /** The note (or label, or rectangle) it was for, e.g. `"Buy milk"` or `a handwritten note`. */
  what: string;
  /** Why, as the server said, if it said. */
  reason?: string;
  /** It was a new note: the note itself wasn't saved. */
  newNote: boolean;
}

/** A long note's offline changes that were saved as a new note, because the note changed (or was deleted) meanwhile. */
export interface OfflineCopy {
  title: string;
  copyTitle: string;
  /** The note was deleted elsewhere (rather than changed). */
  deleted: boolean;
}

/** What the title of a long note's offline copy ends with. */
export const OFFLINE_COPY_SUFFIX = " (offline copy)";

/** The offline copy's title: the title and " (offline copy)", the title shortened if that would be too long. */
export function offlineCopyTitle(title: string): string {
  return title.slice(0, TITLE_MAX_LENGTH - OFFLINE_COPY_SUFFIX.length).trimEnd() + OFFLINE_COPY_SUFFIX;
}

let handlers: Partial<Handlers> = {};

const copiedListeners = new Set<(noteId: number) => void>();

/** Calls `listener` with the id of each long note whose offline changes were saved as a copy: an editor open on it closes (its changes are in the copy). */
export function onOfflineCopied(listener: (noteId: number) => void): () => void {
  copiedListeners.add(listener);
  return () => copiedListeners.delete(listener);
}

export function setOfflineHandlers(next: Partial<Handlers>) {
  handlers = next;
}

// ---- Storage ---------------------------------------------------------------

/** Runs `task` holding a browser lock shared by this device's tabs (or just runs it, without locks). */
function withLock<T>(name: string, task: () => Promise<T>): Promise<T> {
  // The lock's promise resolves with the task's result (its type wraps it in a second Promise).
  return navigator.locks ? (navigator.locks.request(name, task) as unknown as Promise<T>) : task();
}

/** Reads the waiting changes back from IndexedDB (another tab may have changed them). */
async function reloadPending() {
  const id = userId;
  if (id === undefined) return;
  const stored = await idbGet<Pending>(pendingKey(id));
  if (userId !== id) return;
  if (stored) pending = stored;
  // None stored: everything was sent, or this user logged out in another tab. (Without IndexedDB the
  // outbox only lives here, in this tab, so it's kept.)
  else if (await idbAvailable()) pending = emptyPending();
}

// ---- Other tabs ------------------------------------------------------------

/** `userId`: the account whose outbox changed, or the person who logged out. */
type TabMessage = { type: "pending-changed" | "logged-out"; userId: number };

const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("nwsnotes-offline");

function tellOtherTabs(message: TabMessage) {
  try {
    channel?.postMessage(message);
  } catch {
    // The other tabs still catch up when they next touch the outbox, or reload.
  }
}

if (channel) {
  channel.onmessage = (event: MessageEvent<Partial<TabMessage>>) => {
    const message = event.data;
    // Another account's outbox changed (another tab showing it queued something): this tab may send it too.
    if (message.type === "pending-changed" && message.userId !== userId) {
      othersMayWait = true;
      return;
    }
    if (message.type === "logged-out" ? message.userId !== personId || personId === undefined : userId === undefined || message.userId !== userId) return;
    if (message.type === "logged-out") {
      forgetUser();
      handlers.onLoggedOut?.();
    } else if (message.type === "pending-changed") {
      void (async () => {
        await reloadPending();
        publish();
        handlers.onPendingChanged?.();
        // The tab that queued them may be the only one that thinks it's offline. (Not for notes saved in the background:
        // the tab that added them is sending them, and offers them for Undo once sent.)
        if (pending.outbox.some((entry) => !(entry.kind === "add" && entry.background))) void flush();
      })();
    }
  };
}

/** Changes the waiting changes and stores them, one tab at a time. */
async function changePending(change: (p: Pending) => void): Promise<void> {
  const id = userId;
  if (id === undefined) return;
  await withLock("nwsnotes-outbox", async () => {
    await reloadPending();
    change(pending);
    tidy(pending);
    stored(await idbSet(pendingKey(id), pending));
  });
  tellOtherTabs({ type: "pending-changed", userId: id });
  publish();
}

/**
 * Changes the waiting changes of another account opened on this device (one this page doesn't show: see
 * `flushOthers`) and stores them, one tab at a time. Returns them as they now are.
 */
async function changeOther(id: number, change: (p: Pending) => void): Promise<Pending> {
  let result = emptyPending();
  await withLock("nwsnotes-outbox", async () => {
    result = (await idbGet<Pending>(pendingKey(id))) ?? emptyPending();
    change(result);
    tidy(result);
    stored(await idbSet(pendingKey(id), result));
  });
  tellOtherTabs({ type: "pending-changed", userId: id });
  return result;
}

/** After a change to the waiting changes: what no entry refers to any more is dropped. */
function tidy(p: Pending) {
  // Notes no change refers to any more drop out of `latest`; the reloaded data is right for them.
  const referenced = new Set(p.outbox.flatMap((entry) => (notAboutNote(entry) ? [] : [resolve(entry.kind === "add" ? entry.tempId : entry.noteId, p)])));
  for (const id of Object.keys(p.latest).map(Number)) if (!referenced.has(id)) delete p.latest[id];
  // Likewise whiteboard changes no entry still sends.
  const placing = new Set(p.outbox.flatMap((entry) => (entry.kind === "whiteboard" ? [placeKey(entry.tabId, resolve(entry.noteId, p))] : [])));
  for (const key of Object.keys(p.places ?? {})) if (!placing.has(key)) delete p.places![key];
  const labelling = new Set(p.outbox.flatMap((entry) => (entry.kind === "label" ? [entry.labelId] : [])));
  for (const key of Object.keys(p.labels ?? {})) if (!labelling.has(key)) delete p.labels![key];
  const drawing = new Set(p.outbox.flatMap((entry) => (entry.kind === "rect" ? [entry.rectId] : [])));
  for (const key of Object.keys(p.rects ?? {})) if (!drawing.has(key)) delete p.rects![key];
}

/** Whether a save on this device worked: a failure is shown (see `storageFailed`) until one works again. */
function stored(ok: boolean) {
  if (ok !== !state.storageFailed) publish({ storageFailed: !ok });
}

/**
 * Asks the browser to keep this site's storage rather than clear it when the device runs low on space, so
 * the offline copy and the waiting changes survive. Browsers may grant it without asking, or not at all.
 */
function keepStorage() {
  try {
    void navigator.storage?.persist?.().catch(() => undefined);
  } catch {
    // Not supported: the storage is kept as the browser sees fit.
  }
}

/**
 * Who is logged in, and which account the page shows (`team`, or the person's own): loads that account's
 * waiting changes (when the app starts, after logging in, or on switching to a team or back). Any changes
 * still being sent for the account shown before are sent first.
 */
export async function setOfflineUser(me: Me, team?: number): Promise<void> {
  const account = team ?? me.id;
  if (userId !== account) {
    while (flushing) await flushed;
    window.clearTimeout(saveTimer);
    userId = account;
    pending = emptyPending();
    data = undefined;
  }
  personId = me.id;
  setPageUser(me.id);
  setPageTeam(team);
  remember(OPENED_KEY, [...new Set([...openedAccounts(), account])]);
  remember(LAST_ACCOUNT_KEY, team);
  keepStorage();
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(me));
  } catch {
    // Without local storage, the app just can't open offline before it has reached the server.
  }
  await reloadPending();
  publish();
}

/** Keeps a value in local storage (or removes it, for undefined). */
function remember(key: string, value: unknown) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Without local storage, the app just opens on the person's own notes, and logging out clears only the account shown.
  }
}

function recalled<T>(key: string): T | undefined {
  try {
    const text = localStorage.getItem(key);
    return text ? (JSON.parse(text) as T) : undefined;
  } catch {
    return undefined;
  }
}

function openedAccounts(): number[] {
  const opened = recalled<unknown>(OPENED_KEY);
  return Array.isArray(opened) ? opened.filter((id): id is number => typeof id === "number") : [];
}

/** The team last viewed on this device, if it was a team (not the person's own notes), for opening the app on it. */
export function lastTeam(): number | undefined {
  const team = recalled<unknown>(LAST_ACCOUNT_KEY);
  return typeof team === "number" ? team : undefined;
}

/** A team the person isn't in any more: its copy and waiting changes go from this device. */
export async function forgetTeam(team: number): Promise<void> {
  if (lastTeam() === team) remember(LAST_ACCOUNT_KEY, undefined);
  remember(OPENED_KEY, openedAccounts().filter((id) => id !== team));
  await withLock("nwsnotes-outbox", async () => {
    await idbDelete(pendingKey(team));
    await idbDelete(dataKey(team));
  });
}

/** The user last logged in on this device, for opening the app offline. */
export function savedUser(): Me | undefined {
  try {
    const text = localStorage.getItem(USER_KEY);
    return text ? (JSON.parse(text) as Me) : undefined;
  } catch {
    return undefined;
  }
}

/** This tab stops showing anyone: forgets the user, and what it held of their changes. */
function forgetUser() {
  window.clearTimeout(saveTimer);
  window.clearInterval(probeTimer);
  probeTimer = undefined;
  userId = undefined;
  personId = undefined;
  setPageUser(undefined);
  setPageTeam(undefined);
  pending = emptyPending();
  data = undefined;
  publish({ offline: false });
}

/**
 * Logging out: the offline copy and waiting changes of every account opened here (the person's own and their
 * teams') are removed from this device, and their other tabs log out too.
 */
export async function clearOfflineUser(): Promise<void> {
  const person = personId;
  const accounts = new Set([...openedAccounts(), ...(userId === undefined ? [] : [userId]), ...(person === undefined ? [] : [person])]);
  forgetUser();
  remember(USER_KEY, undefined);
  remember(OPENED_KEY, undefined);
  remember(LAST_ACCOUNT_KEY, undefined);
  await withLock("nwsnotes-outbox", async () => {
    for (const id of accounts) {
      await idbDelete(pendingKey(id));
      await idbDelete(dataKey(id));
    }
  });
  if (person !== undefined) tellOtherTabs({ type: "logged-out", userId: person });
}

let saveTimer: number | undefined;

/** The data the app is now showing: kept for building offline changes, and saved for opening offline. */
export function rememberData(next: NotesData) {
  const id = userId;
  if (id === undefined) return;
  data = next;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void idbSet(dataKey(id), next).then((ok) => userId === id && stored(ok)), 500);
}

/** The data saved on this device for the user, for opening the app while offline. */
export function savedData(): Promise<NotesData | undefined> {
  return userId === undefined ? Promise.resolve(undefined) : idbGet<NotesData>(dataKey(userId));
}

/**
 * Data from the server (or what's shown) with the changes still waiting laid over it, so they don't
 * vanish on a reload. A note with a temporary id whose add was sent gets its real id; one that's no longer
 * waiting otherwise was forgotten (a long note cancelled offline) or refused by the server, so it goes.
 */
export function withPending(server: NotesData): NotesData {
  const latest = pending.latest;
  const ids = new Set(server.notes.map((note) => note.id));
  const notes = server.notes
    // A note created offline whose add has been sent (maybe by another tab) takes its real id.
    .map((note) => {
      const id = note.id < 0 ? pending.idMap[note.id] : undefined;
      const parentId = note.parentId !== undefined && note.parentId < 0 ? pending.idMap[note.parentId] : undefined;
      return id === undefined && parentId === undefined ? note : { ...note, ...(id !== undefined && { id }), ...(parentId !== undefined && { parentId }) };
    })
    .filter((note, index) => !(server.notes[index]!.id < 0 && note.id > 0 && ids.has(note.id)))
    .filter((note) => latest[note.id] !== null && (note.id > 0 || latest[note.id] !== undefined))
    .map((note) => latest[note.id] ?? note);
  // Notes created offline aren't on the server yet.
  for (const [id, note] of Object.entries(latest)) {
    if (note && Number(id) < 0 && !notes.some((n) => n.id === note.id)) notes.push(note);
  }
  // One may be there already all the same, with its real id: sent by another tab, whose "data changed" reached this
  // one before the real id did. It's the same note (the same clientId), so the one with the temporary id goes.
  const saved = new Set(notes.flatMap((note) => (note.id > 0 && note.clientId ? [note.clientId] : [])));
  for (let i = notes.length - 1; i >= 0; i--) {
    const note = notes[i]!;
    if (note.id < 0 && note.clientId !== undefined && saved.has(note.clientId)) notes.splice(i, 1);
  }
  // Rows of notes created offline take their real ids; then the whiteboard changes waiting are laid over them.
  const rows = new Map(
    (server.whiteboards ?? []).map((row) => {
      const noteId = row.noteId < 0 ? (pending.idMap[row.noteId] ?? row.noteId) : row.noteId;
      return [placeKey(row.tabId, noteId), noteId === row.noteId ? row : { ...row, noteId }] as const;
    }),
  );
  for (const [key, row] of Object.entries(pending.places ?? {})) {
    const [tabId, noteId] = key.split(":").map(Number) as [number, number];
    const at = placeKey(tabId, resolve(noteId));
    if (row) rows.set(at, { ...row, noteId: resolve(noteId) });
    else rows.delete(at);
  }
  // Likewise the label changes waiting.
  const labels = new Map((server.whiteboardLabels ?? []).map((label) => [label.id, label]));
  for (const [id, label] of Object.entries(pending.labels ?? {})) {
    if (label) labels.set(id, label);
    else labels.delete(id);
  }
  // And the rectangle changes waiting, kept in id order (so newer ones are drawn on top).
  const rects = new Map((server.whiteboardRects ?? []).map((rect) => [rect.id, rect]));
  for (const [id, rect] of Object.entries(pending.rects ?? {})) {
    if (rect) rects.set(id, rect);
    else rects.delete(id);
  }
  return {
    ...server,
    notes,
    whiteboards: [...rows.values()],
    whiteboardLabels: [...labels.values()],
    whiteboardRects: [...rects.values()].sort((a, b) => a.tabId - b.tabId || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  };
}

// ---- Ids and local notes ---------------------------------------------------

/** A note's id now: a temporary id whose add has been sent becomes the real one. */
function resolve(id: number, p: Pending = pending): number {
  return resolveIn(id, p);
}

function resolveIn(id: number, p: Pending): number {
  return p.idMap[id] ?? id;
}

/** The parts of a note an add or edit sets: title, details and due date, with or without its reminder (left out: none). */
function titleAndDetails(body: NewNoteRequest): Partial<Note> {
  return {
    ...(body.titleText !== undefined ? { titleText: body.titleText } : { titleImage: body.titleImage }),
    ...(body.detailsText !== undefined
      ? { detailsText: body.detailsText }
      : body.detailsImage !== undefined
        ? { detailsImage: body.detailsImage, ...(body.detailsMorePages?.length && { detailsMorePages: body.detailsMorePages }) }
        : {}),
    ...(body.dueDateTime !== undefined && {
      dueDateTime: body.dueDateTime,
      ...(body.noReminder === true && { noReminder: true as const }),
      ...(body.returnWhenDue === true && { returnWhenDue: true as const }),
    }),
  };
}

const userTags = (tagIds: number[]) => tagIds.filter((id) => !isLifetimeTag(id));

/**
 * When a queued add or edit is replaced by a later version of the note: "Wait now", if the earlier one had it
 * and the due date still returns the note from Waiting (the later one, e.g. a long autosave, doesn't send it again).
 */
function keptWaitNow(earlier: NewNoteRequest, later: NewNoteRequest): { waitNow?: boolean } {
  return earlier.waitNow && later.returnWhenDue && later.dueDateTime !== undefined ? { waitNow: true } : {};
}

/** A note as it is here now, waiting changes included. */
function localNote(id: number): Note | undefined {
  const noteId = resolve(id);
  const latest = pending.latest[noteId];
  if (latest !== undefined) return latest ?? undefined;
  return data?.notes.find((note) => note.id === noteId);
}

function notAvailable(method: string, url: string): ApiError {
  return new ApiError("This note isn't in the offline copy, so it can't be changed until you're back online.", method, url);
}

// ---- Online, or queued -----------------------------------------------------

const QUEUE = Symbol("queue");

/** Sends a change now, unless it must wait behind earlier ones; QUEUE if it should go in the outbox. */
async function tryOnline<T>(send: () => Promise<T>): Promise<T | typeof QUEUE> {
  // Another tab may have queued changes this one hasn't heard about yet; this one mustn't overtake them.
  await reloadPending();
  if (state.offline || pending.outbox.length > 0) return QUEUE;
  try {
    return await send();
  } catch (error) {
    if (error instanceof ApiError && error.isNetworkError) {
      goOffline();
      return QUEUE;
    }
    throw error;
  }
}

/** A change just went into the outbox: if this tab can reach the server, it goes out behind the others. */
function queued() {
  if (!state.offline) void flush();
}

/** Whether a note has changes waiting in the outbox (so the version this tab shows isn't the server's yet). */
export function isWaiting(id: number): boolean {
  return pending.latest[resolve(id)] !== undefined;
}

/** An entry the sync isn't sending right now, so a newer change can be merged into it. */
const mergeable = (entry: OutboxEntry) => !entry.sending;

/** An edit with its parent's temporary id (a long note created offline) replaced by the real one once known. */
function withParentResolved(body: NewNoteRequest): NewNoteRequest {
  return withParentResolvedIn(body, pending);
}

function withParentResolvedIn(body: NewNoteRequest, p: Pending): NewNoteRequest {
  return typeof body.parentId === "number" ? { ...body, parentId: resolveIn(body.parentId, p) } : body;
}

/**
 * Adds a note. `background`: online too, it goes into the outbox and is sent from there, so it shows (with a
 * temporary id) without waiting for the server; `whenSaved` tells when it's saved. Only where this device can
 * keep the outbox (IndexedDB): otherwise closing the tab before it's sent would lose the note.
 */
export async function addNote(body: NewNoteRequest, options: { background?: boolean } = {}): Promise<Note> {
  // Sent with every add, so an add retried after its reply was lost isn't saved twice.
  const clientId = crypto.randomUUID();
  const background = options.background === true && !state.offline && (await idbAvailable());
  if (!background) {
    const sent = await tryOnline(() =>
      api.addNote({ ...withParentResolved(body), clientId }),
    );
    if (sent !== QUEUE) return sent;
  }

  const now = new Date().toISOString();
  let note: Note | undefined;
  await changePending((p) => {
    const tempId = p.nextTempId--;
    note = {
      id: tempId,
      ...titleAndDetails(body),
      ...(typeof body.parentId === "number" && { parentId: body.parentId }),
      createdDateTime: now,
      lastModifiedDateTime: now,
      tagsChangedDateTime: now,
      tagIds: [...userTags(body.tagIds), body.waitNow && body.returnWhenDue && body.dueDateTime !== undefined ? LIFETIME_WAITING : LIFETIME_NEW],
      clientId,
    };
    // The time it was written is kept as its created time.
    p.outbox.push({ seq: p.nextSeq++, kind: "add", tempId, body: { ...body, clientId, createdDateTime: now }, ...(background && { background }) });
    p.latest[tempId] = note;
  });
  queued();
  return note!;
}

// ---- Notes saved in the background -----------------------------------------

/** Those waiting for a note added with a temporary id to be saved (see `whenSaved`), by temporary id. */
const savedWaiters = new Map<number, ((note: Note | undefined) => void)[]>();
/** The server's answers to adds this tab sent, kept until `settleWaiters` has passed them on. */
const sentAdds = new Map<number, Note>();

/**
 * Resolves with the server's version of a note added with a temporary id once its add is sent (by this tab: the
 * server's own answer, so it can be offered for Undo; by another tab, the local copy with its real id), or with
 * undefined if it never will be (the server refused it, or it was deleted before it was sent).
 */
export function whenSaved(tempId: number): Promise<Note | undefined> {
  return new Promise((resolve) => {
    savedWaiters.set(tempId, [...(savedWaiters.get(tempId) ?? []), resolve]);
    settleWaiters();
  });
}

/** Resolves the `whenSaved` promises that can be by now. */
function settleWaiters() {
  for (const [tempId, waiters] of [...savedWaiters]) {
    const realId = pending.idMap[tempId];
    const waiting = pending.outbox.some((entry) => entry.kind === "add" && entry.tempId === tempId);
    if (realId === undefined && waiting) continue;
    const local = realId === undefined ? undefined : (pending.latest[realId] ?? localNote(realId) ?? data?.notes.find((n) => n.id === tempId));
    const note = realId === undefined ? undefined : (sentAdds.get(tempId) ?? (local ? { ...local, id: realId } : undefined));
    savedWaiters.delete(tempId);
    sentAdds.delete(tempId);
    for (const waiter of waiters) waiter(note);
  }
}

/** The message when an online-only change has to wait for earlier changes that can't be sent now. */
const STILL_SAVING = "Earlier changes are still being saved. Try again in a moment.";

/**
 * For a change that only works online (moving a note to another tab, multi-select, ...) on notes given by `ids`:
 * if one of them is still waiting to be saved (a note just added, saved in the background), waits until the outbox
 * has been sent, so the change doesn't overtake it. Resolves with the ids as they are then (real ids for temporary
 * ones), and whether it had to wait. Rejects if what's waiting can't be sent now (offline, say).
 */
export async function afterSaved(ids: number[]): Promise<{ ids: number[]; waited: boolean }> {
  if (!ids.some((id) => id < 0)) return { ids, waited: false };
  for (;;) {
    await reloadPending();
    if (pending.outbox.length === 0) break;
    if (state.offline) throw new ApiError(STILL_SAVING, "PUT", "/api/notes");
    const before = pending.outbox.length;
    if (!flushing) void flush();
    await flushed;
    await reloadPending();
    if (pending.outbox.length >= before) throw new ApiError(STILL_SAVING, "PUT", "/api/notes");
  }
  const resolved = ids.map((id) => resolve(id));
  if (resolved.some((id) => id < 0)) throw new ApiError("That note couldn't be saved.", "PUT", "/api/notes", 404);
  return { ids: resolved, waited: true };
}

/**
 * Edits a note. `startedFrom`: its lastModifiedDateTime when the edit started; online, the edit is refused
 * (ApiError.isNoteChanged) if the note has changed since. A queued edit of a long note keeps it, and is
 * checked when it's sent: if the note has changed meanwhile, the edit is saved as a new "(offline copy)" note
 * rather than replacing the change (see `saveAsCopy`). A queued edit of any other note is sent without it:
 * it replaces any change made elsewhere meanwhile.
 */
export async function updateNote(id: number, body: NewNoteRequest, startedFrom?: string): Promise<Note> {
  const sent = await tryOnline(() => api.updateNote(resolve(id), withParentResolved(body), startedFrom));
  if (sent !== QUEUE) return sent;

  const base = localNote(id);
  if (!base) throw notAvailable("PUT", `/api/notes/${id}`);
  const noteId = resolve(id);
  const { titleText, titleImage, detailsText, detailsImage, detailsMorePages, dueDateTime, noReminder, returnWhenDue, parentId: oldParent, ...rest } = base;
  void [titleText, titleImage, detailsText, detailsImage, detailsMorePages, dueDateTime, noReminder, returnWhenDue];
  // A parent id sets it, null takes it away, and leaving it out keeps the one it has.
  const parentId = body.parentId === undefined ? oldParent : (body.parentId ?? undefined);
  const now = new Date().toISOString();
  const longForm = isLongForm(base);
  // Editing keeps the note's Lifetime, unless "Wait now" makes it Waiting, or the Lifetime dropdown gives it Active or a
  // custom Active state (as the server does: only a New, Active or custom note takes that). A note added offline and not
  // sent yet is still New when it gets there (its add is sent instead), so it isn't given one.
  const waitNow = body.waitNow === true && body.returnWhenDue === true && body.dueDateTime !== undefined;
  const chosen = body.lifetime !== undefined && noteId > 0 && takesLifetimeChoice(lifetimeOf(base)) ? body.lifetime : lifetimeOf(base);
  const tagIds = [...userTags(body.tagIds), waitNow ? LIFETIME_WAITING : chosen];
  const tagsChanged = !sameTags(base.tagIds, tagIds);
  const note: Note = {
    ...rest,
    ...titleAndDetails(body),
    ...(parentId !== undefined && { parentId }),
    tagIds,
    lastModifiedDateTime: now,
    tagsChangedDateTime: tagsChanged ? now : base.tagsChangedDateTime,
  };
  /** The time to send: this edit's if it changed the tags, otherwise that of the change it's merged into. */
  const tagsTime = (earlier: NewNoteRequest | undefined) =>
    tagsChanged ? { tagsChangedDateTime: now } : earlier?.tagsChangedDateTime ? { tagsChangedDateTime: earlier.tagsChangedDateTime } : {};
  await changePending((p) => {
    const add = p.outbox.find((e) => e.kind === "add" && e.tempId === noteId && mergeable(e));
    const update = p.outbox.find((e) => e.kind === "update" && e.noteId === noteId && mergeable(e));
    if (add?.kind === "add") {
      // Not sent yet: send the note as it is now, keeping what only an add has (and its parent, unless changed).
      const { clientId, createdDateTime } = add.body;
      const { parentId: _parent, lifetime: _lifetime, ...fields } = body;
      add.body = { ...fields, ...tagsTime(add.body), ...keptWaitNow(add.body, body), clientId, createdDateTime, ...(parentId !== undefined && { parentId }) };
    } else if (update?.kind === "update") {
      // Only the latest version needs sending (e.g. long autosaves), with a parent change it made kept.
      const keptParent = body.parentId === undefined && update.body.parentId !== undefined ? { parentId: update.body.parentId } : {};
      // Likewise a Lifetime it chose, until a later edit chooses another.
      const keptLifetime = body.lifetime === undefined && update.body.lifetime !== undefined ? { lifetime: update.body.lifetime } : {};
      update.body = { ...body, ...keptParent, ...keptLifetime, ...tagsTime(update.body), ...keptWaitNow(update.body, body) };
      // The earliest version it started from is the one to check.
      if (longForm && update.longForm === undefined) Object.assign(update, { longForm, startedFrom });
    } else {
      p.outbox.push({ seq: p.nextSeq++, kind: "update", noteId, body: { ...body, ...tagsTime(undefined) }, ...(longForm && { longForm, startedFrom }) });
    }
    p.latest[noteId] = note;
  });
  queued();
  return note;
}

export async function setLifetime(id: number, lifetime: LifetimeChange): Promise<Note> {
  const sent = await tryOnline(() => api.setLifetime(resolve(id), lifetime));
  if (sent !== QUEUE) return sent;

  const base = localNote(id);
  if (!base) throw notAvailable("PUT", `/api/notes/${id}/lifetime`);
  const noteId = resolve(id);
  const now = new Date().toISOString();
  const tagsChanged = lifetimeOf(base) !== LIFETIME_CHANGES[lifetime];
  const note: Note = {
    ...base,
    tagIds: [...userTags(base.tagIds), LIFETIME_CHANGES[lifetime]],
    lastModifiedDateTime: now,
    tagsChangedDateTime: tagsChanged ? now : base.tagsChangedDateTime,
  };
  await changePending((p) => {
    const earlier = p.outbox.find((e) => e.kind === "lifetime" && e.noteId === noteId && mergeable(e));
    if (earlier?.kind === "lifetime") {
      earlier.lifetime = lifetime;
      if (tagsChanged) earlier.tagsChangedDateTime = now;
    } else {
      p.outbox.push({ seq: p.nextSeq++, kind: "lifetime", noteId, lifetime, ...(tagsChanged && { tagsChangedDateTime: now }) });
    }
    p.latest[noteId] = note;
  });
  queued();
  return note;
}

/** Deletes a note (cancelling a new long note). One created offline and not sent yet is just forgotten. */
export async function deleteNote(id: number): Promise<{ ok: true }> {
  await reloadPending();
  const noteId = resolve(id);
  if (pending.outbox.some((e) => e.kind === "add" && e.tempId === noteId && mergeable(e))) {
    await changePending((p) => {
      p.outbox = p.outbox.filter((e) => notAboutNote(e) || (e.kind === "add" ? e.tempId : e.noteId) !== noteId);
      // Its child notes stay, without a parent (the server would refuse a parent that doesn't exist).
      for (const entry of p.outbox) {
        if (entry.kind === "add" && entry.body.parentId === noteId) {
          const { parentId, ...body } = entry.body;
          void parentId;
          entry.body = body as NewNoteRequest;
        }
        // An edit that moved a note into it takes the note out of its parent instead.
        if (entry.kind === "update" && entry.body.parentId === noteId) entry.body = { ...entry.body, parentId: null };
      }
      for (const [key, note] of Object.entries(p.latest)) {
        if (note?.parentId === noteId) {
          const { parentId, ...rest } = note;
          void parentId;
          p.latest[Number(key)] = rest;
        }
      }
      delete p.latest[noteId];
    });
    return { ok: true };
  }

  const sent = await tryOnline(() => api.deleteNote(noteId));
  if (sent !== QUEUE) return sent;
  await changePending((p) => {
    // Its other waiting changes don't matter any more.
    p.outbox = p.outbox.filter((e) => e.kind === "add" || notAboutNote(e) || e.noteId !== noteId || e.sending);
    p.outbox.push({ seq: p.nextSeq++, kind: "delete", noteId });
    p.latest[noteId] = null;
  });
  queued();
  return { ok: true };
}

/**
 * Places a note on a whiteboard tab, or moves it there (`place`), or takes it off, back onto the bench
 * (`place` undefined). Returns the note's row (undefined when benched). Offline, or behind waiting changes, it
 * waits in the outbox; a later change to the same note on the same tab replaces one not yet being sent.
 */
async function changeWhiteboard(tabId: number, id: number, place: WhiteboardPlaceRequest | undefined): Promise<WhiteboardNote | undefined> {
  const sent = await tryOnline(async () => {
    if (place) return api.placeOnWhiteboard(tabId, resolve(id), place);
    await api.benchFromWhiteboard(tabId, resolve(id));
    return undefined;
  });
  if (sent !== QUEUE) return sent;

  const noteId = resolve(id);
  const row = place && { tabId, noteId, ...place };
  await changePending((p) => {
    const earlier = p.outbox.find((e) => e.kind === "whiteboard" && e.tabId === tabId && resolve(e.noteId) === noteId && mergeable(e));
    if (earlier?.kind === "whiteboard") {
      if (place) earlier.place = place;
      else delete earlier.place;
    } else {
      p.outbox.push({ seq: p.nextSeq++, kind: "whiteboard", tabId, noteId, ...(place && { place }) });
    }
    (p.places ??= {})[placeKey(tabId, noteId)] = row ?? null;
  });
  queued();
  return row;
}

export async function placeOnWhiteboard(tabId: number, noteId: number, place: WhiteboardPlaceRequest): Promise<WhiteboardNote> {
  return (await changeWhiteboard(tabId, noteId, place))!;
}

export async function benchFromWhiteboard(tabId: number, noteId: number): Promise<void> {
  await changeWhiteboard(tabId, noteId, undefined);
}

/**
 * Adds a text label to a whiteboard tab or changes it (`label`, the whole label), or deletes it (`label`
 * undefined). Returns the label as saved (undefined when deleted). Offline, or behind waiting changes, it waits in
 * the outbox; a later change to the same label replaces one not yet being sent.
 */
async function changeLabel(tabId: number, labelId: string, label: WhiteboardLabelRequest | undefined): Promise<WhiteboardLabel | undefined> {
  const sent = await tryOnline(async () => {
    if (label) return api.saveWhiteboardLabel(tabId, labelId, label);
    await api.deleteWhiteboardLabel(tabId, labelId);
    return undefined;
  });
  if (sent !== QUEUE) return sent;

  const local = label && { tabId, id: labelId, ...label };
  await changePending((p) => {
    const earlier = p.outbox.find((e) => e.kind === "label" && e.labelId === labelId && mergeable(e));
    if (earlier?.kind === "label") {
      earlier.tabId = tabId;
      if (label) earlier.label = label;
      else delete earlier.label;
    } else {
      p.outbox.push({ seq: p.nextSeq++, kind: "label", tabId, labelId, ...(label && { label }) });
    }
    (p.labels ??= {})[labelId] = local ?? null;
  });
  queued();
  return local;
}

export async function saveWhiteboardLabel(tabId: number, labelId: string, label: WhiteboardLabelRequest): Promise<WhiteboardLabel> {
  return (await changeLabel(tabId, labelId, label))!;
}

export async function deleteWhiteboardLabel(tabId: number, labelId: string): Promise<void> {
  await changeLabel(tabId, labelId, undefined);
}

/**
 * Adds a rectangle to a whiteboard tab or changes it (`rect`, the whole rectangle), or deletes it (`rect`
 * undefined), as `changeLabel` does a label. Returns the rectangle as saved (undefined when deleted).
 */
async function changeRect(tabId: number, rectId: string, rect: WhiteboardRectRequest | undefined): Promise<WhiteboardRect | undefined> {
  const sent = await tryOnline(async () => {
    if (rect) return api.saveWhiteboardRect(tabId, rectId, rect);
    await api.deleteWhiteboardRect(tabId, rectId);
    return undefined;
  });
  if (sent !== QUEUE) return sent;

  const local = rect && { tabId, id: rectId, ...rect };
  await changePending((p) => {
    const earlier = p.outbox.find((e) => e.kind === "rect" && e.rectId === rectId && mergeable(e));
    if (earlier?.kind === "rect") {
      earlier.tabId = tabId;
      if (rect) earlier.rect = rect;
      else delete earlier.rect;
    } else {
      p.outbox.push({ seq: p.nextSeq++, kind: "rect", tabId, rectId, ...(rect && { rect }) });
    }
    (p.rects ??= {})[rectId] = local ?? null;
  });
  queued();
  return local;
}

export async function saveWhiteboardRect(tabId: number, rectId: string, rect: WhiteboardRectRequest): Promise<WhiteboardRect> {
  return (await changeRect(tabId, rectId, rect))!;
}

export async function deleteWhiteboardRect(tabId: number, rectId: string): Promise<void> {
  await changeRect(tabId, rectId, undefined);
}

// ---- Offline and back ------------------------------------------------------

/** The server couldn't be reached: start checking for it, and queue changes meanwhile. */
export function goOffline() {
  if (state.offline) return;
  publish({ offline: true });
  window.clearInterval(probeTimer);
  probeTimer = window.setInterval(() => void probe(), PROBE_MS);
}

/** The server answered: send anything waiting. */
export function markOnline() {
  lastOnline = Date.now();
  if (state.offline) {
    window.clearInterval(probeTimer);
    probeTimer = undefined;
    publish({ offline: false });
  }
  // Every account opened here, not only the one shown (see flushOthers).
  if (pending.outbox.length > 0 || othersMayWait) void flush();
}

/** While offline, checks whether the server can be reached again. */
export async function probe(): Promise<void> {
  if (!state.offline) return;
  try {
    await api.ping();
    markOnline();
  } catch (error) {
    if (error instanceof ApiError && error.isUnauthorized) {
      // Reachable, but logged out: the outbox waits for the login.
      window.clearInterval(probeTimer);
      probeTimer = undefined;
      publish({ offline: false });
      handlers.onSessionExpired?.();
    }
  }
}

/**
 * Asks the server now, whatever the app thinks: true if it answered (the app is then online), false if it
 * couldn't be reached (the app is then offline). Used after the device wakes up, when the app can't yet know.
 */
export async function checkServer(): Promise<boolean> {
  try {
    await api.ping();
    markOnline();
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.isUnauthorized) {
      // Reachable, but logged out.
      if (state.offline) void probe();
      else handlers.onSessionExpired?.();
      return true;
    }
    if (error instanceof ApiError && error.isNetworkError) goOffline();
    return !(error instanceof ApiError && error.isNetworkError);
  }
}

// ---- When the app was last known to be online ------------------------------

/** How often the app notes that it's still online, while it is. */
const ONLINE_TICK_MS = 10_000;
/** A tick this much later than due means the device slept (or the page was frozen) in between. */
const SLEPT_MS = 30_000;
let lastOnline = Date.now();
let lastTick = Date.now();
/** Listeners told once the app has checked the server after the device woke up (see `onWoken`). */
const wokenListeners = new Set<() => void>();

/**
 * The last time the app knew it could reach the server: kept up to date while it's online and awake, and
 * left as it was when it goes offline, or when the device sleeps (timers don't run then). So after waking,
 * it says when the connection was last known to be there, not when the device woke.
 */
export function lastOnlineAt(): number {
  return lastOnline;
}

/** Calls `listener` each time the device has woken up (or the page come back) and the server has been checked. */
export function onWoken(listener: () => void): () => void {
  wokenListeners.add(listener);
  return () => wokenListeners.delete(listener);
}

/** A gap since the last tick (the device slept): until the server has been asked, `lastOnline` stays as it was. */
async function afterGap() {
  // Nobody logged in (the login page): there's nothing to check for.
  if (userId === undefined) return;
  await checkServer();
  for (const listener of wokenListeners) listener();
}

function tick() {
  const now = Date.now();
  const slept = now - lastTick > SLEPT_MS;
  lastTick = now;
  if (slept) void afterGap();
  else if (!state.offline) lastOnline = now;
}

window.setInterval(tick, ONLINE_TICK_MS);

// The browser's own signals only prompt a check; the check decides.
window.addEventListener("online", () => void probe());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  // Woken up (or back from the background) after a while: the server is asked before anything else counts it as online.
  if (Date.now() - lastTick > SLEPT_MS) tick();
  else void probe();
});

// ---- Syncing ---------------------------------------------------------------

let flushing = false;
/** Resolves when the outbox being sent now is done (see `flushing`). */
let flushed: Promise<void> = Promise.resolve();

/** A short description of another account's note a change was for (from what's waiting, as its notes aren't loaded here). */
function describeIn(entry: OutboxEntry, p: Pending): string {
  if (notAboutNote(entry)) return describe(entry);
  const note = p.latest[resolveIn(entry.kind === "add" ? entry.tempId : entry.noteId, p)];
  const title = note?.titleText ?? ("body" in entry ? entry.body.titleText : undefined);
  return title ? `"${withoutMarkers(title)}"` : "a note";
}

/** A short description of the note a change was for, for "changes lost" notices. */
function describe(entry: OutboxEntry): string {
  if (entry.kind === "label") return entry.label ? `the label "${entry.label.text}"` : "a deleted label";
  if (entry.kind === "rect") return entry.rect ? "a rectangle" : "a deleted rectangle";
  const note = localNote(entry.kind === "add" ? entry.tempId : entry.noteId);
  return note?.titleText ? `"${withoutMarkers(note.titleText)}"` : "a handwritten note";
}

async function send(entry: OutboxEntry, p: Pending): Promise<Note | undefined> {
  const resolve = (id: number) => resolveIn(id, p);
  const withParentResolved = (body: NewNoteRequest) => withParentResolvedIn(body, p);
  switch (entry.kind) {
    case "add": {
      const { body } = entry;
      return api.addNote(withParentResolved(body));
    }
    case "update":
      await api.updateNote(resolve(entry.noteId), withParentResolved(entry.body), entry.startedFrom);
      return undefined;
    case "lifetime":
      await api.setLifetime(resolve(entry.noteId), entry.lifetime, entry.tagsChangedDateTime);
      return undefined;
    case "delete":
      try {
        await api.deleteNote(resolve(entry.noteId));
      } catch (error) {
        // Already gone (e.g. emptied from the Bin elsewhere): nothing was lost.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
      return undefined;
    case "whiteboard":
      try {
        if (entry.place) await api.placeOnWhiteboard(entry.tabId, resolve(entry.noteId), entry.place);
        else await api.benchFromWhiteboard(entry.tabId, resolve(entry.noteId));
      } catch (error) {
        // The tab (or the note) has gone meanwhile: there's no board to put it on, and nothing to keep.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
      return undefined;
    case "label":
      try {
        if (entry.label) await api.saveWhiteboardLabel(entry.tabId, entry.labelId, entry.label);
        else await api.deleteWhiteboardLabel(entry.tabId, entry.labelId);
      } catch (error) {
        // The tab has gone meanwhile: there's no board to put the label on.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
      return undefined;
    case "rect":
      try {
        if (entry.rect) await api.saveWhiteboardRect(entry.tabId, entry.rectId, entry.rect);
        else await api.deleteWhiteboardRect(entry.tabId, entry.rectId);
      } catch (error) {
        // Likewise: no board to put the rectangle on.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
      return undefined;
  }
}

/** Whose outbox `sendOutbox` sends: the account this page shows, or another one opened on this device. */
interface OutboxOwner {
  /** The waiting changes as they are now (another tab may have changed them). */
  read(): Promise<Pending>;
  change(change: (p: Pending) => void): Promise<void>;
  /** Another account's (not the one shown): its id, sent as X-Account, and its name for notices ("Home"). */
  other?: { account: number; name: string };
}

/** What sending the outboxes did, for the notice afterwards. `stopped`: the server couldn't be reached, or the session ended. */
interface SyncResult {
  /** Changes sent, not counting notes saved in the background. */
  saved: number;
  lost: LostChange[];
  copies: OfflineCopy[];
  stopped: boolean;
}

/**
 * Sends the outbox in order, one entry at a time, then tells the app (which reloads everything). Then
 * the outboxes of the other accounts opened on this device (see Specs/teams.md), so changes made in a team
 * offline are sent even if the app is now showing another account.
 * A network or server failure stops it, to try again later; an entry the server rejects is dropped
 * and named in the notice; an expired session keeps everything for after the login. Only one tab
 * on a device sends at a time.
 */
export async function flush(): Promise<void> {
  if (flushing || state.offline) return;
  flushing = true;
  let done = () => {};
  flushed = new Promise((resolve) => (done = resolve));
  const result: SyncResult = { saved: 0, lost: [], copies: [], stopped: false };
  try {
    await withLock("nwsnotes-sync", async () => {
      await sendOutbox(
        {
          read: async () => {
            await reloadPending();
            return pending;
          },
          change: changePending,
        },
        result,
      );
      if (!result.stopped && !state.offline) await flushOthers(result);
    });
  } finally {
    flushing = false;
    done();
  }
  if (result.saved > 0 || result.lost.length > 0 || result.copies.length > 0) handlers.onSynced?.(result.saved, result.lost, result.copies);
}

/**
 * Whether the other accounts opened on this device may have changes waiting: until they've been looked at
 * once, and again whenever another tab says it queued some.
 */
let othersMayWait = true;

/** Sends the outboxes of the other accounts opened on this device, one account after another. */
async function flushOthers(result: SyncResult): Promise<void> {
  const teams = savedUser()?.teams ?? [];
  for (const id of openedAccounts()) {
    if (id === userId || result.stopped || state.offline) continue;
    const waiting = await idbGet<Pending>(pendingKey(id));
    if (!waiting || waiting.outbox.length === 0) continue;
    const name = id === personId ? "your Personal notes" : (teams.find((team) => team.id === id)?.displayName ?? "a team");
    await sendOutbox(
      {
        read: async () => (await idbGet<Pending>(pendingKey(id))) ?? emptyPending(),
        change: async (change) => {
          await changeOther(id, change);
        },
        other: { account: id, name },
      },
      result,
    );
  }
  if (!result.stopped && !state.offline) othersMayWait = false;
}

/** Sends one account's outbox (see `flush`), adding what happened to `result`. */
async function sendOutbox(owner: OutboxOwner, result: SyncResult): Promise<void> {
  /** Starts a change as the owner's account (the page's, unless it's another's). */
  const as = <T>(call: () => Promise<T>): Promise<T> => (owner.other ? asAccount(owner.other.account, call) : call());
  for (;;) {
    const p = await owner.read();
    const entry = p.outbox[0];
    if (!entry || state.offline) break;
    /** The change's note, for the notice: another account's says which. */
    const named = () => (owner.other ? `${describeIn(entry, p)} (in ${owner.other.name})` : describe(entry));
    // Marked, so changes made meanwhile aren't merged into what's already on its way.
    await owner.change((q) => {
      const first = q.outbox.find((e) => e.seq === entry.seq);
      if (first) first.sending = true;
    });

    let outcome: "sent" | "dropped" | "stop" = "sent";
    /** The server couldn't be reached. */
    let unreachable = false;
    let added: Note | undefined;
    try {
      added = await as(() => send(entry, p));
    } catch (error) {
      if (error instanceof ApiError && error.isNetworkError) {
        goOffline();
        outcome = "stop";
        unreachable = true;
      } else if (error instanceof ApiError && error.isUnauthorized) {
        handlers.onSessionExpired?.();
        outcome = "stop";
      } else if (entry.kind === "update" && entry.longForm && error instanceof ApiError && (error.isNoteChanged || error.status === 404)) {
        // A long note that changed (or went) while this was waiting: what was written isn't thrown away, nor does it replace that.
        const copy = await saveAsCopy(entry, error.status === 404, p, as);
        if (copy === "stop") outcome = "stop";
        else if (copy === "failed") {
          result.lost.push({ what: named(), newNote: false });
          outcome = "dropped";
        } else {
          result.copies.push(copy);
          if (!owner.other) for (const listener of [...copiedListeners]) listener(resolve(entry.noteId));
        }
      } else if (error instanceof ApiError && error.status !== undefined && error.status < 500) {
        result.lost.push({ what: named(), reason: error.message, newNote: entry.kind === "add" });
        outcome = "dropped";
      } else {
        outcome = "stop";
      }
    }

    // Kept for `whenSaved` (with the Undo it offers) until the note's real id is stored.
    if (outcome === "sent" && entry.kind === "add" && added && !owner.other) sentAdds.set(entry.tempId, added);
    if (outcome === "stop") {
      result.stopped = true;
      await owner.change((q) => {
        const first = q.outbox.find((e) => e.seq === entry.seq);
        if (first) delete first.sending;
        // A note added in the background while the server couldn't be reached was added offline after all.
        if (first?.kind === "add" && unreachable) delete first.background;
      });
      break;
    }
    await owner.change((q) => {
      q.outbox = q.outbox.filter((e) => e.seq !== entry.seq);
      if (entry.kind !== "add") return;
      if (outcome === "dropped") {
        // A note the server wouldn't create: its later changes can't be sent either.
        q.outbox = q.outbox.filter((e) => notAboutNote(e) || (e.kind === "add" ? e.tempId : e.noteId) !== entry.tempId);
        delete q.latest[entry.tempId];
        return;
      }
      // The note now has its real id: everything waiting moves over to it.
      const realId = added!.id;
      q.idMap[entry.tempId] = realId;
      const local = q.latest[entry.tempId];
      delete q.latest[entry.tempId];
      if (local) q.latest[realId] = { ...local, id: realId };
      for (const [key, note] of Object.entries(q.latest)) {
        if (note?.parentId === entry.tempId) q.latest[Number(key)] = { ...note, parentId: realId };
      }
      // Its waiting whiteboard changes too.
      for (const [key, row] of Object.entries(q.places ?? {})) {
        const [tabId, noteId] = key.split(":").map(Number) as [number, number];
        if (noteId !== entry.tempId) continue;
        delete q.places![key];
        q.places![placeKey(tabId, realId)] = row && { ...row, noteId: realId };
      }
    });
    if (outcome === "sent" && !(entry.kind === "add" && entry.background)) result.saved++;
    if (!owner.other && entry.kind === "add" && added) handlers.onRemapped?.(entry.tempId, added);
  }
}

/** Counts the changes waiting to be sent for every account opened on this device (for logging out's question). */
export async function allPendingCount(): Promise<number> {
  let total = pending.outbox.length;
  for (const id of openedAccounts()) {
    if (id === userId) continue;
    total += (await idbGet<Pending>(pendingKey(id)))?.outbox.length ?? 0;
  }
  return total;
}

/**
 * A long note's queued edit the server refused (the note changed meanwhile) or couldn't apply (it's gone):
 * saves what was written as a new long note titled "<title> (offline copy)", with the same details, tags and
 * parent but no due date (a reminder shouldn't go off twice). The note itself is left as the server has it.
 */
async function saveAsCopy(
  entry: OutboxEntry & { kind: "update" },
  deleted: boolean,
  p: Pending,
  as: <T>(call: () => Promise<T>) => Promise<T>,
): Promise<OfflineCopy | "stop" | "failed"> {
  const title = entry.body.titleText ?? "";
  const copyTitle = offlineCopyTitle(title);
  const body: Record<string, unknown> = { ...entry.body, titleText: copyTitle, clientId: crypto.randomUUID() };
  // No due date, and no "no parent" (that's only for taking one away from an existing note).
  for (const key of ["dueDateTime", "noReminder", "returnWhenDue", "waitNow", "baseModifiedDateTime"]) delete body[key];
  if (typeof entry.body.parentId !== "number") delete body.parentId;
  try {
    await as(() => api.addNote(withParentResolvedIn(body as unknown as NewNoteRequest, p)));
    return { title, copyTitle, deleted };
  } catch (error) {
    if (error instanceof ApiError && error.isNetworkError) {
      goOffline();
      return "stop";
    }
    if (error instanceof ApiError && error.isUnauthorized) {
      handlers.onSessionExpired?.();
      return "stop";
    }
    return "failed";
  }
}

/** The note changes, made online or queued while offline; used like `api`. */
export const offlineApi = { addNote, updateNote, setLifetime, deleteNote, placeOnWhiteboard, benchFromWhiteboard, saveWhiteboardLabel, deleteWhiteboardLabel, saveWhiteboardRect, deleteWhiteboardRect };
