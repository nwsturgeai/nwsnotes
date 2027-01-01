import { isCustomLifetime, mergeNoteOrders, readTemplate, WHITEBOARD_RECT_FILLS, type Template, type WhiteboardRectFill, type Category, type HistoryChange, type Note, type SharedNoteTags, type Tab, type Tag, type TabPlacement, type WhiteboardLabel, type WhiteboardNote, type WhiteboardRect } from "@nwsnotes/shared";
import type { Db, Query } from "./db.js";

/*
 * The database's tables, and writing a change with its history. Each note, category and tab is stored
 * as JSON in exactly the shape the API uses; categories and tabs also have their position (their order).
 * The history keeps, for every change, each item it touched as it was *before* the change, so going
 * back only needs the changes being undone.
 */

/** The most changes kept in each user's history (besides only keeping HISTORY_DAYS' worth). */
export const HISTORY_MAX_CHANGES = 500;

/** Everything the store keeps. */
export interface Snapshot {
  notes: Note[];
  categories: Category[];
  tabs: Tab[];
  /** Where the built-in "All" tab shows. */
  allTabPlacement: TabPlacement;
  /** Whether the built-in "All" tab shows child notes under their parents. */
  allTabHierarchy: boolean;
  /** The notebook's custom Active states (see Specs/lifetime.md), in order. Kept in `meta`, in the History. */
  lifetimeStates: Tag[];
  /** The shared order of the notes (every tab's, "All" included). */
  noteOrder: number[];
  /** The notes placed on whiteboard tabs. Saved with the rest, but not in the History. */
  whiteboards: WhiteboardNote[];
  /** The text labels on whiteboard tabs. Saved with the rest, but not in the History. */
  whiteboardLabels: WhiteboardLabel[];
  /** The rectangles on whiteboard tabs. Saved with the rest, but not in the History. */
  whiteboardRects: WhiteboardRect[];
  /** The user's own tags on other users' notes shared with them, by note id (in the History). */
  sharedNoteTags: SharedNoteTags[];
  /** The notebook's templates, in the order they were made (in the History). */
  templates: Template[];
}

/**
 * "setting": a small setting such as the All tab's placement (item id 1) or the note order (2), kept in `meta`.
 * "sharedNoteTags": the user's own tags on a note shared with them, by the note's id.
 * "noteMove": marks a change that moved this note into or out of the notebook (see Specs/sharing.md, "Moving your own
 * notes into a shared tag"). Its copy is always empty: going back never moves a note between notebooks.
 */
export type Kind = "note" | "category" | "tab" | "template" | "setting" | "sharedNoteTags" | "noteMove";

/** The settings kept in `meta` that the history covers, with their item ids. */
const ALL_TAB_PLACEMENT_ID = 1;
export const NOTE_ORDER_ID = 2;
const ALL_TAB_HIERARCHY_ID = 3;
const LIFETIME_STATES_ID = 4;

/** Custom Active states as stored (or in the History): each with a reserved id, a name and maybe a colour. Anything else is dropped. */
export function readLifetimeStates(raw: unknown): Tag[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const state = (typeof item === "object" && item !== null ? item : {}) as { id?: unknown; name?: unknown; hue?: unknown };
    if (typeof state.id !== "number" || !isCustomLifetime(state.id) || typeof state.name !== "string") return [];
    return [{ id: state.id, name: state.name, ...(typeof state.hue === "number" && { hue: state.hue }) }];
  });
}

/** Tabs once kept their own note order (`noteOrder`); it's no longer part of a tab. */
export function withoutNoteOrder(tab: Tab): Tab {
  if (!("noteOrder" in tab)) return tab;
  const { noteOrder: _old, ...rest } = tab as Tab & { noteOrder?: unknown };
  return rest;
}

/** The note ids in tabs' old `noteOrder`s, one list per tab, in the tabs' order. */
export function oldTabOrders(tabs: Tab[]): number[][] {
  return tabs.map((tab) => {
    const order = (tab as { noteOrder?: unknown }).noteOrder;
    return Array.isArray(order) ? order.filter((id): id is number => Number.isInteger(id)) : [];
  });
}

/** A stored note order, keeping only whole numbers. */
export function readOrder(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((id): id is number => Number.isInteger(id)) : [];
}

/** An item as stored in the history: a note's JSON, a category's or tab's position and JSON, a setting, or the user's own tags on a shared note. */
export type Copy = Note | { position: number; data: Category | Tab | Template } | { value: unknown } | SharedNoteTags;

/** One history entry, as the API sends it. */
export type ChangeSummary = HistoryChange;

/** What a change says about itself; without one, a save isn't in the history (e.g. a reminder being sent). */
export interface ChangeRecord {
  summary: string;
  revertedTo?: string;
  undone?: number;
  /** Who made it: the notebook's owner, or someone a tag is shared with. Only they can Undo it from the notes page. */
  madeBy?: number;
  /** The notes it moved into or out of the notebook: each gets a "noteMove" item. */
  moved?: number[];
}

/** The tables, as they are now: every notebook's rows carry their user's id. */
const TABLES = [
  "CREATE TABLE IF NOT EXISTS nwsnotes.notes (user_id integer NOT NULL, id integer NOT NULL, data jsonb NOT NULL, PRIMARY KEY (user_id, id))",
  `CREATE TABLE IF NOT EXISTS nwsnotes.categories (
     user_id integer NOT NULL, id integer NOT NULL, position integer NOT NULL, data jsonb NOT NULL, PRIMARY KEY (user_id, id)
   )`,
  `CREATE TABLE IF NOT EXISTS nwsnotes.tabs (
     user_id integer NOT NULL, id integer NOT NULL, position integer NOT NULL, data jsonb NOT NULL, PRIMARY KEY (user_id, id)
   )`,
  "CREATE TABLE IF NOT EXISTS nwsnotes.meta (user_id integer NOT NULL, name text NOT NULL, value jsonb NOT NULL, PRIMARY KEY (user_id, name))",
  // Templates (Specs/templates.md), stored like tabs.
  `CREATE TABLE IF NOT EXISTS nwsnotes.templates (
     user_id integer NOT NULL, id integer NOT NULL, position integer NOT NULL, data jsonb NOT NULL, PRIMARY KEY (user_id, id)
   )`,
  `CREATE TABLE IF NOT EXISTS nwsnotes.changes (
     id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     user_id integer NOT NULL,
     time timestamptz NOT NULL,
     summary text NOT NULL,
     item_count integer NOT NULL,
     reverted_to timestamptz,
     undone integer
   )`,
  `CREATE TABLE IF NOT EXISTS nwsnotes.change_items (
     change_id integer NOT NULL REFERENCES nwsnotes.changes (id) ON DELETE CASCADE,
     kind text NOT NULL,
     item_id integer NOT NULL,
     "before" jsonb,
     PRIMARY KEY (change_id, kind, item_id)
   )`,
  "CREATE INDEX IF NOT EXISTS changes_time ON nwsnotes.changes (time)",
  "CREATE INDEX IF NOT EXISTS changes_user ON nwsnotes.changes (user_id, id)",
  // Tags shared with other users (see sharing.ts): who with, what they may do, and the recipient's own
  // order (position) and colour (hue) for the tag. Not in the History.
  `CREATE TABLE IF NOT EXISTS nwsnotes.shares (
     tag_id integer NOT NULL,
     recipient_id integer NOT NULL,
     owner_id integer NOT NULL,
     permission text NOT NULL,
     position integer NOT NULL,
     hue integer,
     PRIMARY KEY (tag_id, recipient_id)
   )`,
  // A share waiting for its recipient to accept it (they'd never been linked with the owner by sharing):
  // it gives them nothing until they do. Added after the table, so older databases get it here.
  "ALTER TABLE nwsnotes.shares ADD COLUMN IF NOT EXISTS pending boolean NOT NULL DEFAULT false",
  // Who made each change (for Undo on the notes page). Added later: older changes have none.
  "ALTER TABLE nwsnotes.changes ADD COLUMN IF NOT EXISTS made_by integer",
  // Note ids and tag ids are unique across all users, and never reused: new ones come from these.
  "CREATE SEQUENCE IF NOT EXISTS nwsnotes.note_ids",
  "CREATE SEQUENCE IF NOT EXISTS nwsnotes.tag_ids",
  // New category ids too, so a deleted category's id is never given to another (older ones count up from 1 in
  // each notebook, and can be the same in two notebooks, which is fine: categories are only ever per user).
  "CREATE SEQUENCE IF NOT EXISTS nwsnotes.category_ids",
  // Google Calendar (see google.ts): each connected user's account (its refresh token, the calendar and how
  // far it has been read), and each synced note's event as it was last written or read. Not in the History.
  "CREATE TABLE IF NOT EXISTS nwsnotes.google_accounts (user_id integer PRIMARY KEY, data jsonb NOT NULL)",
  "CREATE TABLE IF NOT EXISTS nwsnotes.google_events (user_id integer NOT NULL, note_id integer NOT NULL, data jsonb NOT NULL, PRIMARY KEY (user_id, note_id))",
  // Notes placed on whiteboard tabs (Specs/whiteboard.md): one row per note on a tab's board; the tab's
  // other notes are on its bench. A note shared with the user can be placed too. Not in the History.
  `CREATE TABLE IF NOT EXISTS nwsnotes.whiteboard_notes (
     user_id integer NOT NULL, tab_id integer NOT NULL, note_id integer NOT NULL,
     x integer NOT NULL, y integer NOT NULL, z integer NOT NULL,
     PRIMARY KEY (user_id, tab_id, note_id)
   )`,
  // Text labels on whiteboard tabs (Specs/whiteboard.md): plain text that belongs to a tab's board, not to any
  // note. Their ids are UUIDs the app makes. Not in the History.
  `CREATE TABLE IF NOT EXISTS nwsnotes.whiteboard_labels (
     user_id integer NOT NULL, label_id text NOT NULL, tab_id integer NOT NULL,
     x integer NOT NULL, y integer NOT NULL, text text NOT NULL, size text NOT NULL,
     PRIMARY KEY (user_id, label_id)
   )`,
  // Rectangles on whiteboard tabs (Specs/whiteboard.md): plain outlines that belong to a tab's board. Their ids are
  // UUIDs the app makes (version 7, so newer ones sort last). Not in the History.
  `CREATE TABLE IF NOT EXISTS nwsnotes.whiteboard_rects (
     user_id integer NOT NULL, rect_id text NOT NULL, tab_id integer NOT NULL,
     x integer NOT NULL, y integer NOT NULL, width integer NOT NULL, height integer NOT NULL,
     PRIMARY KEY (user_id, rect_id)
   )`,
  // A rectangle's fill colour, by name (null for none). Added after the table.
  "ALTER TABLE nwsnotes.whiteboard_rects ADD COLUMN IF NOT EXISTS fill text",
  // A user's own tags on other users' notes shared with them (Specs/sharing.md, "Recipients' own tags on shared
  // notes"): one row per note, `data` holding its tag ids and when they changed. In the user's History.
  `CREATE TABLE IF NOT EXISTS nwsnotes.shared_note_tags (
     user_id integer NOT NULL, note_id integer NOT NULL, data jsonb NOT NULL,
     PRIMARY KEY (user_id, note_id)
   )`,
  // Images pasted into typed long details (images.ts, Specs/long-form.md "Pasted images"): JPEGs, by an id made
  // from their bytes, in the notebook whose notes name them. Kept apart from the notes, so the History's copies
  // of a note only name them. Not in the History themselves: one is deleted only once nothing there names it.
  `CREATE TABLE IF NOT EXISTS nwsnotes.images (
     user_id integer NOT NULL, id text NOT NULL, data bytea NOT NULL, created timestamptz NOT NULL,
     PRIMARY KEY (user_id, id)
   )`,
];

/**
 * The `meta` row marking a notebook as set up (so an empty one isn't mistaken for one never set up).
 * Notebooks set up before ids were global have a `lastNoteId` row instead, which counts the same.
 */
const SET_UP = "setUp";
const OLD_SET_UP = "lastNoteId";

/** `meta` rows that belong to no user have this user id. */
const NO_USER = 0;
/** The `meta` row (of NO_USER) saying the check that no id is used by two users has been passed. */
const GLOBAL_IDS_CHECKED = "globalIdsChecked";

/** Every note id each user has, or has had (in their History), as `(user_id, id)` rows. */
const NOTE_IDS_SQL = `
  SELECT user_id, id FROM nwsnotes.notes
  UNION SELECT c.user_id, ci.item_id FROM nwsnotes.change_items ci JOIN nwsnotes.changes c ON c.id = ci.change_id WHERE ci.kind = 'note'`;

/** Every tag id each user has, or has had (in their History), as `(user_id, id)` rows. */
const TAG_IDS_SQL = `
  SELECT user_id, (t->>'id')::int AS id FROM nwsnotes.categories, jsonb_array_elements(data->'tags') t
  UNION SELECT c.user_id, (t->>'id')::int FROM nwsnotes.change_items ci JOIN nwsnotes.changes c ON c.id = ci.change_id,
    jsonb_array_elements(ci."before"->'data'->'tags') t
  WHERE ci.kind = 'category' AND jsonb_typeof(ci."before"->'data'->'tags') = 'array'`;

/** Every category id each user has, or has had (in their History), as `(user_id, id)` rows. */
const CATEGORY_IDS_SQL = `
  SELECT user_id, id FROM nwsnotes.categories
  UNION SELECT c.user_id, ci.item_id FROM nwsnotes.change_items ci JOIN nwsnotes.changes c ON c.id = ci.change_id WHERE ci.kind = 'category'`;

/** "note id 4" or "note ids 4, 7": for messages naming ids. */
export function idList(kind: string, ids: number[]): string {
  return `${kind} id${ids.length === 1 ? "" : "s"} ${ids.join(", ")}`;
}

/** Marks a new notebook as set up, and empty. */
export async function markSetUp(query: Query, userId: number): Promise<void> {
  await query(
    `INSERT INTO nwsnotes.meta (user_id, name, value) VALUES ($1, '${SET_UP}', 'true'::jsonb) ON CONFLICT (user_id, name) DO NOTHING`,
    [userId],
  );
}

/**
 * Once, when ids first become global: refuses to go on if any note id or tag id is used by more than one
 * user (now or in their History), since sharing would then mix up their notebooks. In test mode it's only
 * reported: the tests' reset removes every other user anyway.
 */
async function checkGlobalIds(query: Query, testMode: boolean): Promise<void> {
  const done = await query("SELECT 1 FROM nwsnotes.meta WHERE user_id = $1 AND name = $2", [NO_USER, GLOBAL_IDS_CHECKED]);
  if (done.length > 0) return;
  const shared = async (sql: string) =>
    (await query<{ id: number }>(`SELECT id FROM (${sql}) ids GROUP BY id HAVING count(DISTINCT user_id) > 1 ORDER BY id LIMIT 10`)).map((row) =>
      Number(row.id),
    );
  const notes = await shared(NOTE_IDS_SQL);
  const tags = await shared(TAG_IDS_SQL);
  if (notes.length > 0 || tags.length > 0) {
    const problem =
      "Note and tag ids must each belong to only one user, but " +
      [notes.length > 0 && idList("note", notes), tags.length > 0 && idList("tag", tags)].filter(Boolean).join(" and ") +
      ` ${notes.length + tags.length === 1 ? "is" : "are"} used by more than one.`;
    if (!testMode) throw new Error(`${problem} The server won't start until that's sorted out.`);
    console.warn(problem);
    return;
  }
  await query("INSERT INTO nwsnotes.meta (user_id, name, value) VALUES ($1, $2, 'true'::jsonb)", [NO_USER, GLOBAL_IDS_CHECKED]);
}

/**
 * Moves the note, tag and category id sequences past every id in use (notes, tags, categories, their History copies, and the
 * old per-user `lastNoteId`s, which cover notes deleted since). They're never moved back, apart from with
 * `exact` (the tests' reset), which sets them to just past what's there.
 */
export async function syncIdSequences(query: Query, exact = false): Promise<void> {
  const highest = async (sql: string) => Number((await query<{ max: number | null }>(`SELECT max(id)::int AS max FROM (${sql}) ids`))[0]?.max ?? 0);
  const notes = Math.max(
    await highest(NOTE_IDS_SQL),
    await highest(`SELECT 0 AS user_id, (value #>> '{}')::int AS id FROM nwsnotes.meta WHERE name = '${OLD_SET_UP}' AND jsonb_typeof(value) = 'number'`),
  );
  const tags = Math.max(
    await highest(TAG_IDS_SQL),
    // Tags on notes (and their History copies), in case a deleted tag is still on an old copy.
    await highest(`SELECT 0 AS user_id, (t #>> '{}')::int AS id FROM nwsnotes.notes, jsonb_array_elements(data->'tagIds') t`),
    await highest(
      `SELECT 0 AS user_id, (t #>> '{}')::int AS id FROM nwsnotes.change_items ci, jsonb_array_elements(ci."before"->'tagIds') t
       WHERE ci.kind = 'note' AND jsonb_typeof(ci."before"->'tagIds') = 'array'`,
    ),
  );
  const categories = await highest(CATEGORY_IDS_SQL);
  for (const [sequence, used] of [["note_ids", notes], ["tag_ids", tags], ["category_ids", categories]] as const) {
    const [state] = await query<{ last_value: number; is_called: boolean }>(`SELECT last_value::int AS last_value, is_called FROM nwsnotes.${sequence}`);
    const given = state!.is_called ? Number(state!.last_value) : Number(state!.last_value) - 1;
    const target = exact ? used : Math.max(used, given);
    if (target === given) continue;
    // setval(seq, n, true): the next id is n + 1. An empty database starts again at 1.
    if (target > 0) await query(`SELECT setval('nwsnotes.${sequence}', $1, true)`, [target]);
    else await query(`SELECT setval('nwsnotes.${sequence}', 1, false)`);
  }
}

/** New ids from a sequence: `count` of them, in order. */
async function nextIds(db: Db, sequence: "note_ids" | "tag_ids" | "category_ids", count: number): Promise<number[]> {
  if (count === 0) return [];
  const rows = await db.query<{ id: number }>(`SELECT nextval('nwsnotes.${sequence}')::int AS id FROM generate_series(1, $1)`, [count]);
  return rows.map((row) => Number(row.id)).sort((a, b) => a - b);
}

/** A new note id, unique across all users. */
export async function nextNoteId(db: Db): Promise<number> {
  return (await nextIds(db, "note_ids", 1))[0]!;
}

/** A new category id, never used before. */
export async function nextCategoryId(db: Db): Promise<number> {
  return (await nextIds(db, "category_ids", 1))[0]!;
}

/** Which of `ids` were this user's tags at some point in their History (tags since deleted, say). */
export async function formerTagIds(db: Db, userId: number, ids: number[]): Promise<Set<number>> {
  if (ids.length === 0) return new Set();
  const rows = await db.query<{ id: number }>(`SELECT DISTINCT id FROM (${TAG_IDS_SQL}) ids WHERE user_id = $1 AND id = ANY($2::int[])`, [userId, ids]);
  return new Set(rows.map((row) => Number(row.id)));
}

/** `count` new tag ids, unique across all users. */
export function nextTagIds(db: Db, count: number): Promise<number[]> {
  return nextIds(db, "tag_ids", count);
}

/**
 * The given note and tag ids that belong to a user other than `userId`, now or in their History (for
 * refusing to restore a backup into the wrong notebook).
 */
export async function idsOfOtherUsers(db: Db, userId: number, noteIds: number[], tagIds: number[]): Promise<{ notes: number[]; tags: number[] }> {
  const others = async (sql: string, ids: number[]) =>
    ids.length === 0
      ? []
      : (
          await db.query<{ id: number }>(
            `SELECT DISTINCT id FROM (${sql}) ids WHERE user_id <> $1 AND id IN (SELECT (jsonb_array_elements_text($2::jsonb))::int) ORDER BY id`,
            [userId, JSON.stringify(ids)],
          )
        ).map((row) => Number(row.id));
  return { notes: await others(NOTE_IDS_SQL, noteIds), tags: await others(TAG_IDS_SQL, tagIds) };
}

/** The users: `data` holds everything apart from the id and login name (see users.ts). */
const USERS_TABLE = [
  "CREATE TABLE IF NOT EXISTS nwsnotes.users (id integer PRIMARY KEY, login_name text NOT NULL, data jsonb NOT NULL)",
  "CREATE UNIQUE INDEX IF NOT EXISTS users_login_name ON nwsnotes.users (lower(login_name))",
  // Teams are rows here too, with no login name (see Specs/teams.md).
  "ALTER TABLE nwsnotes.users ALTER COLUMN login_name DROP NOT NULL",
  // Who is in each team, and whether as a team admin.
  "CREATE TABLE IF NOT EXISTS nwsnotes.team_members (team_id integer NOT NULL, user_id integer NOT NULL, role text NOT NULL, added_date_time text NOT NULL, PRIMARY KEY (team_id, user_id))",
  // Invites to join a team as a guest, until they're used, removed or sent again (see "Guests" in Specs/teams.md).
  "CREATE TABLE IF NOT EXISTS nwsnotes.guest_invites (id integer PRIMARY KEY, team_id integer NOT NULL, login_name text NOT NULL, data jsonb NOT NULL)",
  // People who asked for an account on the sign-up page, until an admin confirms (they become users) or declines.
  "CREATE TABLE IF NOT EXISTS nwsnotes.account_requests (id integer PRIMARY KEY, login_name text NOT NULL, data jsonb NOT NULL)",
  "CREATE UNIQUE INDEX IF NOT EXISTS account_requests_login_name ON nwsnotes.account_requests (lower(login_name))",
];

/**
 * Creates the schema and tables if they don't exist yet, and with `firstUser` makes user 1 when there
 * are no users yet, all in one transaction.
 */
export async function ensureSchema(db: Db, firstUser: (query: Query) => Promise<void>, testMode = false): Promise<void> {
  await db.query("CREATE SCHEMA IF NOT EXISTS nwsnotes");
  await db.transaction(async (query) => {
    for (const sql of USERS_TABLE) await query(sql);
    for (const sql of TABLES) await query(sql);
    const [{ count } = { count: 0 }] = await query<{ count: number }>("SELECT count(*)::int AS count FROM nwsnotes.users");
    if (Number(count) === 0) await firstUser(query);
    await checkGlobalIds(query, testMode);
    await syncIdSequences(query);
  });
}

/**
 * Everything in the database, or undefined if it has no data yet (it's never been given any). With
 * `stored`, when the data is from before the note order was shared: as it is in the database (tabs with
 * their own orders), for saving the shared order made from them.
 */
export async function loadSnapshot(db: Db, userId: number): Promise<{ snapshot: Snapshot; stored?: Snapshot } | undefined> {
  const metaValue = (name: string) =>
    db.query<{ value: unknown }>("SELECT value FROM nwsnotes.meta WHERE user_id = $1 AND name = $2", [userId, name]);
  const setUp = await db.query("SELECT 1 FROM nwsnotes.meta WHERE user_id = $1 AND name IN ($2, $3)", [userId, SET_UP, OLD_SET_UP]);
  if (setUp.length === 0) return undefined;
  const [placement] = await metaValue("allTabPlacement");
  const [hierarchy] = await metaValue("allTabHierarchy");
  const [states] = await metaValue("lifetimeStates");
  const [order] = await metaValue("noteOrder");
  const notes = await db.query<{ data: Note }>("SELECT data FROM nwsnotes.notes WHERE user_id = $1 ORDER BY id", [userId]);
  const categories = await db.query<{ data: Category }>("SELECT data FROM nwsnotes.categories WHERE user_id = $1 ORDER BY position, id", [userId]);
  const tabs = await db.query<{ data: Tab }>("SELECT data FROM nwsnotes.tabs WHERE user_id = $1 ORDER BY position, id", [userId]);
  const templates = await db.query<{ data: unknown }>("SELECT data FROM nwsnotes.templates WHERE user_id = $1 ORDER BY position, id", [userId]);
  const whiteboards = await db.query<{ tab_id: number; note_id: number; x: number; y: number; z: number }>(
    "SELECT tab_id, note_id, x, y, z FROM nwsnotes.whiteboard_notes WHERE user_id = $1 ORDER BY tab_id, z, note_id",
    [userId],
  );
  const labels = await db.query<{ tab_id: number; label_id: string; x: number; y: number; text: string; size: WhiteboardLabel["size"] }>(
    "SELECT tab_id, label_id, x, y, text, size FROM nwsnotes.whiteboard_labels WHERE user_id = $1 ORDER BY tab_id, label_id",
    [userId],
  );
  const rects = await db.query<{ tab_id: number; rect_id: string; x: number; y: number; width: number; height: number; fill: string | null }>(
    "SELECT tab_id, rect_id, x, y, width, height, fill FROM nwsnotes.whiteboard_rects WHERE user_id = $1 ORDER BY tab_id, rect_id",
    [userId],
  );
  const sharedNoteTags = await db.query<{ note_id: number; data: { tagIds?: unknown; tagsChangedDateTime?: unknown } }>(
    "SELECT note_id, data FROM nwsnotes.shared_note_tags WHERE user_id = $1 ORDER BY note_id",
    [userId],
  );
  const snapshot: Snapshot = {
    notes: notes.map((row) => row.data),
    categories: categories.map((row) => row.data),
    tabs: tabs.map((row) => withoutNoteOrder(row.data)),
    allTabPlacement: placement?.value === "left" ? "left" : "top",
    allTabHierarchy: hierarchy?.value === true,
    lifetimeStates: readLifetimeStates(states?.value),
    noteOrder: readOrder(order?.value),
    whiteboards: whiteboards.map((row) => ({
      tabId: Number(row.tab_id),
      noteId: Number(row.note_id),
      x: Number(row.x),
      y: Number(row.y),
      z: Number(row.z),
    })),
    whiteboardLabels: labels.map((row) => ({
      tabId: Number(row.tab_id),
      id: row.label_id,
      x: Number(row.x),
      y: Number(row.y),
      text: row.text,
      size: row.size,
    })),
    whiteboardRects: rects.map((row) => ({
      tabId: Number(row.tab_id),
      id: row.rect_id,
      x: Number(row.x),
      y: Number(row.y),
      width: Number(row.width),
      height: Number(row.height),
      // A name this version doesn't know (written by a newer one) reads as no fill.
      ...(WHITEBOARD_RECT_FILLS.includes(row.fill as WhiteboardRectFill) && { fill: row.fill as WhiteboardRectFill }),
    })),
    sharedNoteTags: sharedNoteTags.flatMap((row) => {
      const tags = readSharedNoteTags({ noteId: Number(row.note_id), ...row.data });
      return tags ? [tags] : [];
    }),
    templates: templates.flatMap((row) => readTemplate(row.data) ?? []),
  };
  if (order) return { snapshot };
  // From before the order was shared: make it from the tabs' own orders (the higher tab wins).
  const ids = new Set(snapshot.notes.map((note) => note.id));
  const stored: Snapshot = { ...snapshot, tabs: tabs.map((row) => row.data), noteOrder: [] };
  return {
    snapshot: { ...snapshot, noteOrder: mergeNoteOrders(oldTabOrders(stored.tabs)).filter((id) => ids.has(id)) },
    stored,
  };
}

/** Deletes one user's whole notebook, history included (their change items go with their changes). */
export async function emptyNotebook(query: Query, userId: number): Promise<void> {
  for (const table of ["changes", "notes", "categories", "tabs", "templates", "meta", "whiteboard_notes", "whiteboard_labels", "whiteboard_rects", "shared_note_tags", "images"]) {
    await query(`DELETE FROM nwsnotes.${table} WHERE user_id = $1`, [userId]);
  }
}

/** One table's differences: rows to write, ids to delete, and the changed items' "before" copies. */
interface TableDiff {
  upserts: { id: number; position: number; data: unknown }[];
  deletes: number[];
  befores: { kind: Kind; id: number; before: Copy | null }[];
}

function diff<T extends { id: number }>(kind: Kind, before: T[], after: T[], positioned: boolean): TableDiff {
  const result: TableDiff = { upserts: [], deletes: [], befores: [] };
  const old = new Map(before.map((item, position) => [item.id, { item, position }]));
  const copy = (item: T, position: number): Copy => (positioned ? { position, data: item as unknown as Category } : (item as unknown as Note));
  after.forEach((item, position) => {
    const previous = old.get(item.id);
    old.delete(item.id);
    const same = previous && JSON.stringify(previous.item) === JSON.stringify(item) && (!positioned || previous.position === position);
    if (same) return;
    result.upserts.push({ id: item.id, position, data: item });
    result.befores.push({ kind, id: item.id, before: previous ? copy(previous.item, previous.position) : null });
  });
  for (const [id, { item, position }] of old) {
    result.deletes.push(id);
    result.befores.push({ kind, id, before: copy(item, position) });
  }
  return result;
}

/**
 * One stored row of the user's own tags on a shared note (from the database, the History or a save-file), or
 * undefined if it isn't one: a note id, whole-number tag ids (once each) and a time.
 */
export function readSharedNoteTags(raw: unknown): SharedNoteTags | undefined {
  const row = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<Record<keyof SharedNoteTags, unknown>>;
  if (!Number.isInteger(row.noteId) || !Array.isArray(row.tagIds) || typeof row.tagsChangedDateTime !== "string") return undefined;
  const tagIds = [...new Set(row.tagIds.filter((id): id is number => Number.isInteger(id)))];
  return tagIds.length > 0 ? { noteId: row.noteId as number, tagIds, tagsChangedDateTime: row.tagsChangedDateTime } : undefined;
}

/** The rows of the user's own tags on shared notes to write and delete, with their "before" copies for the History. */
function sharedNoteTagsDiff(
  before: SharedNoteTags[],
  after: SharedNoteTags[],
): { upserts: SharedNoteTags[]; deletes: number[]; befores: { kind: Kind; id: number; before: Copy | null }[] } {
  const old = new Map(before.map((row) => [row.noteId, row]));
  const upserts: SharedNoteTags[] = [];
  const befores: { kind: Kind; id: number; before: Copy | null }[] = [];
  for (const row of after) {
    const previous = old.get(row.noteId);
    old.delete(row.noteId);
    if (previous && JSON.stringify(previous) === JSON.stringify(row)) continue;
    upserts.push(row);
    befores.push({ kind: "sharedNoteTags", id: row.noteId, before: previous ?? null });
  }
  for (const [noteId, row] of old) befores.push({ kind: "sharedNoteTags", id: noteId, before: row });
  return { upserts, deletes: [...old.keys()], befores };
}

/** A whiteboard row's key: which tab, and which note. */
const whiteboardKey = (row: WhiteboardNote) => `${row.tabId}:${row.noteId}`;

/** The whiteboard rows to write (new or moved) and to delete (`[tabId, noteId]`). Not in the History. */
function whiteboardDiff(before: WhiteboardNote[], after: WhiteboardNote[]): { upserts: WhiteboardNote[]; deletes: [number, number][] } {
  const old = new Map(before.map((row) => [whiteboardKey(row), row]));
  const upserts = after.filter((row) => {
    const previous = old.get(whiteboardKey(row));
    old.delete(whiteboardKey(row));
    return !previous || previous.x !== row.x || previous.y !== row.y || previous.z !== row.z;
  });
  return { upserts, deletes: [...old.values()].map((row) => [row.tabId, row.noteId]) };
}

/** The whiteboard labels to write (new or changed) and to delete (their ids). Not in the History. */
function labelDiff(before: WhiteboardLabel[], after: WhiteboardLabel[]): { upserts: WhiteboardLabel[]; deletes: string[] } {
  const old = new Map(before.map((label) => [label.id, label]));
  const upserts = after.filter((label) => {
    const previous = old.get(label.id);
    old.delete(label.id);
    return (
      !previous ||
      previous.tabId !== label.tabId ||
      previous.x !== label.x ||
      previous.y !== label.y ||
      previous.text !== label.text ||
      previous.size !== label.size
    );
  });
  return { upserts, deletes: [...old.keys()] };
}

/** The whiteboard rectangles to write (new or changed) and to delete (their ids). Not in the History. */
function rectDiff(before: WhiteboardRect[], after: WhiteboardRect[]): { upserts: WhiteboardRect[]; deletes: string[] } {
  const old = new Map(before.map((rect) => [rect.id, rect]));
  const upserts = after.filter((rect) => {
    const previous = old.get(rect.id);
    old.delete(rect.id);
    return (
      !previous ||
      previous.tabId !== rect.tabId ||
      previous.x !== rect.x ||
      previous.y !== rect.y ||
      previous.width !== rect.width ||
      previous.height !== rect.height ||
      previous.fill !== rect.fill
    );
  });
  return { upserts, deletes: [...old.keys()] };
}

/**
 * Writes the change from `before` to `after` in one transaction: only the rows that differ, and (with a
 * `record`) a history entry holding each changed item's "before" copy. Whiteboard rows, labels and rectangles are written too,
 * but never kept in the history. With `joinChangeId`, it joins that
 * earlier change instead (a long note's autosave): the change's time is updated, and nothing more is
 * kept, since that change already has the note's earlier copy. Returns the change's id, if there is one.
 */
export async function writeChange(
  db: Db,
  userId: number,
  before: Snapshot,
  after: Snapshot,
  time: Date,
  record: ChangeRecord | undefined,
  joinChangeId?: number,
): Promise<number | undefined> {
  const write = changeWriter(userId, before, after, time, record, joinChangeId);
  return write ? db.transaction(write) : joinChangeId;
}

/**
 * The work of writeChange, to run in a transaction (or undefined if nothing differs). Moving a note between notebooks
 * runs two of these, one for each notebook, in one transaction.
 */
export function changeWriter(
  userId: number,
  before: Snapshot,
  after: Snapshot,
  time: Date,
  record: ChangeRecord | undefined,
  joinChangeId?: number,
): ((query: Query) => Promise<number | undefined>) | undefined {
  const tables = {
    notes: diff("note", before.notes, after.notes, false),
    categories: diff("category", before.categories, after.categories, true),
    tabs: diff("tab", before.tabs, after.tabs, true),
    templates: diff("template", before.templates, after.templates, true),
  };
  const ownTags = sharedNoteTagsDiff(before.sharedNoteTags, after.sharedNoteTags);
  const befores = [
    ...Object.values(tables).flatMap((table) => table.befores),
    ...ownTags.befores,
    ...(record?.moved ?? []).map((id) => ({ kind: "noteMove" as const, id, before: null })),
  ];
  const placementChanged = before.allTabPlacement !== after.allTabPlacement;
  if (placementChanged) befores.push({ kind: "setting", id: ALL_TAB_PLACEMENT_ID, before: { value: before.allTabPlacement } });
  const hierarchyChanged = before.allTabHierarchy !== after.allTabHierarchy;
  if (hierarchyChanged) befores.push({ kind: "setting", id: ALL_TAB_HIERARCHY_ID, before: { value: before.allTabHierarchy } });
  const statesChanged = JSON.stringify(before.lifetimeStates) !== JSON.stringify(after.lifetimeStates);
  if (statesChanged) befores.push({ kind: "setting", id: LIFETIME_STATES_ID, before: { value: before.lifetimeStates } });
  // Written whenever it differs, or isn't stored yet (`stored` from loadSnapshot has an empty one).
  const orderChanged = JSON.stringify(before.noteOrder) !== JSON.stringify(after.noteOrder);
  if (orderChanged) befores.push({ kind: "setting", id: NOTE_ORDER_ID, before: { value: before.noteOrder } });
  const whiteboards = whiteboardDiff(before.whiteboards, after.whiteboards);
  const labels = labelDiff(before.whiteboardLabels, after.whiteboardLabels);
  const rects = rectDiff(before.whiteboardRects, after.whiteboardRects);
  const whiteboardsChanged =
    whiteboards.upserts.length > 0 ||
    whiteboards.deletes.length > 0 ||
    labels.upserts.length > 0 ||
    labels.deletes.length > 0 ||
    rects.upserts.length > 0 ||
    rects.deletes.length > 0;
  if (befores.length === 0 && !whiteboardsChanged) return undefined;

  return async (query) => {
    if (whiteboards.deletes.length > 0) {
      await query(
        `DELETE FROM nwsnotes.whiteboard_notes WHERE user_id = $2 AND (tab_id, note_id) IN (
           SELECT (e->>0)::int, (e->>1)::int FROM jsonb_array_elements($1::jsonb) e
         )`,
        [JSON.stringify(whiteboards.deletes), userId],
      );
    }
    if (whiteboards.upserts.length > 0) {
      await query(
        `INSERT INTO nwsnotes.whiteboard_notes (user_id, tab_id, note_id, x, y, z)
         SELECT $2, (e->>'tabId')::int, (e->>'noteId')::int, (e->>'x')::int, (e->>'y')::int, (e->>'z')::int FROM jsonb_array_elements($1::jsonb) e
         ON CONFLICT (user_id, tab_id, note_id) DO UPDATE SET x = excluded.x, y = excluded.y, z = excluded.z`,
        [JSON.stringify(whiteboards.upserts), userId],
      );
    }
    if (labels.deletes.length > 0) {
      await query(
        "DELETE FROM nwsnotes.whiteboard_labels WHERE user_id = $2 AND label_id IN (SELECT jsonb_array_elements_text($1::jsonb))",
        [JSON.stringify(labels.deletes), userId],
      );
    }
    if (labels.upserts.length > 0) {
      await query(
        `INSERT INTO nwsnotes.whiteboard_labels (user_id, label_id, tab_id, x, y, text, size)
         SELECT $2, e->>'id', (e->>'tabId')::int, (e->>'x')::int, (e->>'y')::int, e->>'text', e->>'size' FROM jsonb_array_elements($1::jsonb) e
         ON CONFLICT (user_id, label_id) DO UPDATE SET tab_id = excluded.tab_id, x = excluded.x, y = excluded.y, text = excluded.text, size = excluded.size`,
        [JSON.stringify(labels.upserts), userId],
      );
    }
    if (rects.deletes.length > 0) {
      await query(
        "DELETE FROM nwsnotes.whiteboard_rects WHERE user_id = $2 AND rect_id IN (SELECT jsonb_array_elements_text($1::jsonb))",
        [JSON.stringify(rects.deletes), userId],
      );
    }
    if (rects.upserts.length > 0) {
      await query(
        `INSERT INTO nwsnotes.whiteboard_rects (user_id, rect_id, tab_id, x, y, width, height, fill)
         SELECT $2, e->>'id', (e->>'tabId')::int, (e->>'x')::int, (e->>'y')::int, (e->>'width')::int, (e->>'height')::int, e->>'fill' FROM jsonb_array_elements($1::jsonb) e
         ON CONFLICT (user_id, rect_id) DO UPDATE SET tab_id = excluded.tab_id, x = excluded.x, y = excluded.y, width = excluded.width, height = excluded.height, fill = excluded.fill`,
        [JSON.stringify(rects.upserts), userId],
      );
    }
    if (ownTags.deletes.length > 0) {
      await query(
        "DELETE FROM nwsnotes.shared_note_tags WHERE user_id = $2 AND note_id IN (SELECT (jsonb_array_elements_text($1::jsonb))::int)",
        [JSON.stringify(ownTags.deletes), userId],
      );
    }
    if (ownTags.upserts.length > 0) {
      await query(
        `INSERT INTO nwsnotes.shared_note_tags (user_id, note_id, data)
         SELECT $2, (e->>'noteId')::int, e - 'noteId' FROM jsonb_array_elements($1::jsonb) e
         ON CONFLICT (user_id, note_id) DO UPDATE SET data = excluded.data`,
        [JSON.stringify(ownTags.upserts), userId],
      );
    }
    for (const [table, changes] of Object.entries(tables)) {
      if (changes.deletes.length > 0) {
        await query(`DELETE FROM nwsnotes.${table} WHERE user_id = $2 AND id IN (SELECT (jsonb_array_elements_text($1::jsonb))::int)`, [
          JSON.stringify(changes.deletes),
          userId,
        ]);
      }
      if (changes.upserts.length === 0) continue;
      const rows = JSON.stringify(changes.upserts);
      if (table === "notes") {
        await query(
          `INSERT INTO nwsnotes.notes (user_id, id, data)
           SELECT $2, (e->>'id')::int, e->'data' FROM jsonb_array_elements($1::jsonb) e
           ON CONFLICT (user_id, id) DO UPDATE SET data = excluded.data`,
          [rows, userId],
        );
      } else {
        await query(
          `INSERT INTO nwsnotes.${table} (user_id, id, position, data)
           SELECT $2, (e->>'id')::int, (e->>'position')::int, e->'data' FROM jsonb_array_elements($1::jsonb) e
           ON CONFLICT (user_id, id) DO UPDATE SET position = excluded.position, data = excluded.data`,
          [rows, userId],
        );
      }
    }
    if (placementChanged) {
      await query(
        `INSERT INTO nwsnotes.meta (user_id, name, value) VALUES ($2, 'allTabPlacement', $1::jsonb)
         ON CONFLICT (user_id, name) DO UPDATE SET value = excluded.value`,
        [JSON.stringify(after.allTabPlacement), userId],
      );
    }
    if (hierarchyChanged) {
      await query(
        `INSERT INTO nwsnotes.meta (user_id, name, value) VALUES ($2, 'allTabHierarchy', $1::jsonb)
         ON CONFLICT (user_id, name) DO UPDATE SET value = excluded.value`,
        [JSON.stringify(after.allTabHierarchy), userId],
      );
    }
    if (statesChanged) {
      await query(
        `INSERT INTO nwsnotes.meta (user_id, name, value) VALUES ($2, 'lifetimeStates', $1::jsonb)
         ON CONFLICT (user_id, name) DO UPDATE SET value = excluded.value`,
        [JSON.stringify(after.lifetimeStates), userId],
      );
    }

    if (orderChanged) {
      await query(
        `INSERT INTO nwsnotes.meta (user_id, name, value) VALUES ($2, 'noteOrder', $1::jsonb)
         ON CONFLICT (user_id, name) DO UPDATE SET value = excluded.value`,
        [JSON.stringify(after.noteOrder), userId],
      );
    }

    if (joinChangeId !== undefined) {
      await query("UPDATE nwsnotes.changes SET time = $1 WHERE id = $2 AND user_id = $3", [time.toISOString(), joinChangeId, userId]);
      return joinChangeId;
    }
    if (!record || befores.length === 0) return undefined;
    const [change] = await query<{ id: number }>(
      `INSERT INTO nwsnotes.changes (user_id, time, summary, item_count, reverted_to, undone, made_by) VALUES ($6, $1, $2, $3, $4, $5, $7) RETURNING id`,
      [time.toISOString(), record.summary, befores.length, record.revertedTo ?? null, record.undone ?? null, userId, record.madeBy ?? null],
    );
    await query(
      `INSERT INTO nwsnotes.change_items (change_id, kind, item_id, "before")
       SELECT $1, e->>'kind', (e->>'id')::int, e->'before' FROM jsonb_array_elements($2::jsonb) e`,
      [change!.id, JSON.stringify(befores)],
    );
    // Only the newest HISTORY_MAX_CHANGES are kept: older ones go (and their items with them). Going back
    // only uses changes after the one gone back to, so every change still listed can still be gone back to.
    await query(
      `DELETE FROM nwsnotes.changes WHERE user_id = $1 AND id <= (
         SELECT id FROM nwsnotes.changes WHERE user_id = $1 ORDER BY id DESC OFFSET $2 LIMIT 1
       )`,
      [userId, HISTORY_MAX_CHANGES],
    );
    return change!.id;
  };
}

/** The newest changes (older than `beforeId`, if given), newest first, and whether there are more. */
export async function listChanges(db: Db, userId: number, beforeId: number | undefined, limit: number): Promise<{ changes: ChangeSummary[]; more: boolean }> {
  const rows = await db.query<{
    id: number;
    time: Date | string;
    summary: string;
    item_count: number;
    reverted_to: Date | string | null;
    undone: number | null;
  }>(
    `SELECT id, time, summary, item_count, reverted_to, undone FROM nwsnotes.changes
     WHERE user_id = $3 AND ($1::int IS NULL OR id < $1::int) ORDER BY id DESC LIMIT $2`,
    [beforeId ?? null, limit + 1, userId],
  );
  return {
    changes: rows.slice(0, limit).map((row) => ({
      id: Number(row.id),
      time: new Date(row.time).toISOString(),
      summary: row.summary,
      itemCount: Number(row.item_count),
      ...(row.reverted_to !== null && { revertedTo: new Date(row.reverted_to).toISOString() }),
      ...(row.undone !== null && { undone: Number(row.undone) }),
    })),
    more: rows.length > limit,
  };
}

/**
 * Going back to just after change `toId`: that change's time, how many later changes there are, and
 * `after` (the snapshot) with every item they touched put back as it was then.
 */
export async function revertedSnapshot(
  db: Db,
  userId: number,
  toId: number,
  current: Snapshot,
): Promise<{ time: string; undone: number; snapshot: Snapshot; leftMoved: number } | undefined> {
  const [target] = await db.query<{ time: Date | string }>("SELECT time FROM nwsnotes.changes WHERE id = $1 AND user_id = $2", [toId, userId]);
  if (!target) return undefined;
  const [{ count } = { count: 0 }] = await db.query<{ count: number }>("SELECT count(*)::int AS count FROM nwsnotes.changes WHERE id > $1 AND user_id = $2",
    [toId, userId],
  );
  // For each item, its copy from the earliest change after the target: how it was just after it.
  const items = await db.query<{ kind: Kind; item_id: number; before: Copy | null }>(
    `SELECT DISTINCT ON (kind, item_id) kind, item_id, "before" FROM nwsnotes.change_items
     WHERE change_id IN (SELECT id FROM nwsnotes.changes WHERE id > $1 AND user_id = $2) ORDER BY kind, item_id, change_id`,
    [toId, userId],
  );

  const notes = new Map(current.notes.map((note) => [note.id, note]));
  const positioned = {
    category: new Map(current.categories.map((item, position) => [item.id, { position, data: item as Category | Tab | Template }])),
    tab: new Map(current.tabs.map((item, position) => [item.id, { position, data: item as Category | Tab | Template }])),
    template: new Map(current.templates.map((item, position) => [item.id, { position, data: item as Category | Tab | Template }])),
  };
  let allTabPlacement = current.allTabPlacement;
  let allTabHierarchy = current.allTabHierarchy;
  let lifetimeStates = current.lifetimeStates;
  let noteOrder = current.noteOrder;
  const ownTags = new Map(current.sharedNoteTags.map((row) => [row.noteId, row]));
  // A note moved into or out of the notebook since is left as it is: going back never moves a note between notebooks.
  const moved = new Set(items.filter((item) => item.kind === "noteMove").map((item) => Number(item.item_id)));
  for (const item of items) {
    const id = Number(item.item_id);
    if (item.kind === "noteMove" || ((item.kind === "note" || item.kind === "sharedNoteTags") && moved.has(id))) continue;
    if (item.kind === "sharedNoteTags") {
      const row = readSharedNoteTags(item.before);
      if (row) ownTags.set(id, row);
      else ownTags.delete(id);
    } else if (item.kind === "setting") {
      if (id === ALL_TAB_PLACEMENT_ID) allTabPlacement = (item.before as { value: unknown } | null)?.value === "left" ? "left" : "top";
      else if (id === ALL_TAB_HIERARCHY_ID) allTabHierarchy = (item.before as { value: unknown } | null)?.value === true;
      else if (id === LIFETIME_STATES_ID) lifetimeStates = readLifetimeStates((item.before as { value: unknown } | null)?.value);
      else if (id === NOTE_ORDER_ID) noteOrder = readOrder((item.before as { value: unknown } | null)?.value);
    } else if (item.kind === "note") {
      if (item.before === null) notes.delete(id);
      else notes.set(id, item.before as Note);
    } else {
      const table = positioned[item.kind];
      if (item.before === null) table.delete(id);
      else table.set(id, item.before as { position: number; data: Category | Tab | Template });
    }
  }
  const ordered = (table: Map<number, { position: number; data: Category | Tab | Template }>) =>
    [...table.values()].sort((a, b) => a.position - b.position).map((entry) => entry.data);
  return {
    time: new Date(target.time).toISOString(),
    undone: Number(count),
    leftMoved: moved.size,
    snapshot: {
      notes: [...notes.values()].sort((a, b) => a.id - b.id),
      categories: ordered(positioned.category) as Category[],
      // Tabs from before the order was shared come back without their own order.
      tabs: (ordered(positioned.tab) as Tab[]).map(withoutNoteOrder),
      allTabPlacement,
      allTabHierarchy,
      lifetimeStates,
      // Notes that have gone (going back to before they were added) are left out, apart from moved ones (the notebook's
      // order also covers notes shared with the user, which a note moved out of it is).
      noteOrder: noteOrder.filter((id) => notes.has(id) || moved.has(id)),
      // Not in the History: kept as they are (the store drops those of tabs and notes that have gone).
      whiteboards: current.whiteboards,
      whiteboardLabels: current.whiteboardLabels,
      whiteboardRects: current.whiteboardRects,
      sharedNoteTags: [...ownTags.values()].sort((a, b) => a.noteId - b.noteId),
      templates: (ordered(positioned.template) as Template[]).flatMap((template) => readTemplate(template) ?? []),
    },
  };
}

/** The notes these changes moved between notebooks: each change's notebook, who made it, and the note's id. */
export async function movesIn(db: Db, ids: number[]): Promise<{ changeId: number; userId: number; madeBy?: number; noteId: number }[]> {
  const rows = await db.query<{ change_id: number; user_id: number; made_by: number | null; item_id: number }>(
    `SELECT ci.change_id, c.user_id, c.made_by, ci.item_id FROM nwsnotes.change_items ci JOIN nwsnotes.changes c ON c.id = ci.change_id
     WHERE ci.kind = 'noteMove' AND ci.change_id IN (SELECT (jsonb_array_elements_text($1::jsonb))::int) ORDER BY ci.change_id`,
    [JSON.stringify(ids)],
  );
  return rows.map((row) => ({
    changeId: Number(row.change_id),
    userId: Number(row.user_id),
    ...(row.made_by !== null && { madeBy: Number(row.made_by) }),
    noteId: Number(row.item_id),
  }));
}

/** A note as it was just before change `changeId` (undefined if the change made it, or didn't touch it). */
export async function noteBefore(db: Db, changeId: number, noteId: number): Promise<Note | undefined> {
  const [row] = await db.query<{ before: Note | null }>(
    `SELECT "before" FROM nwsnotes.change_items WHERE change_id = $1 AND kind = 'note' AND item_id = $2`,
    [changeId, noteId],
  );
  return row?.before ?? undefined;
}

/** Which notebook each of these changes is in (changes no longer in the History are left out). */
export async function changeOwners(db: Db, ids: number[]): Promise<Map<number, number>> {
  const rows = await db.query<{ id: number; user_id: number }>(
    "SELECT id, user_id FROM nwsnotes.changes WHERE id IN (SELECT (jsonb_array_elements_text($1::jsonb))::int)",
    [JSON.stringify(ids)],
  );
  return new Map(rows.map((row) => [Number(row.id), Number(row.user_id)]));
}

/** These changes in one notebook, oldest first, with their summaries and who made them (undefined for older changes). */
export async function changesById(db: Db, userId: number, ids: number[]): Promise<{ id: number; summary: string; madeBy?: number }[]> {
  const rows = await db.query<{ id: number; summary: string; made_by: number | null }>(
    `SELECT id, summary, made_by FROM nwsnotes.changes
     WHERE user_id = $2 AND id IN (SELECT (jsonb_array_elements_text($1::jsonb))::int) ORDER BY id`,
    [JSON.stringify(ids), userId],
  );
  return rows.map((row) => ({ id: Number(row.id), summary: row.summary, ...(row.made_by !== null && { madeBy: Number(row.made_by) }) }));
}

/** Every item these changes touched, with its copy from the earliest of them: how it was before them all. */
export async function itemsBefore(db: Db, ids: number[]): Promise<{ kind: Kind; id: number; before: Copy | null }[]> {
  const rows = await db.query<{ kind: Kind; item_id: number; before: Copy | null }>(
    `SELECT DISTINCT ON (kind, item_id) kind, item_id, "before" FROM nwsnotes.change_items
     WHERE change_id IN (SELECT (jsonb_array_elements_text($1::jsonb))::int) ORDER BY kind, item_id, change_id`,
    [JSON.stringify(ids)],
  );
  return rows.map((row) => ({ kind: row.kind, id: Number(row.item_id), before: row.before }));
}

/** The items (as "kind:id") that this notebook's changes after `afterId`, apart from `except`, touched. */
export async function itemsTouchedAfter(db: Db, userId: number, afterId: number, except: number[]): Promise<Set<string>> {
  const rows = await db.query<{ kind: Kind; item_id: number }>(
    `SELECT DISTINCT kind, item_id FROM nwsnotes.change_items WHERE change_id IN (
       SELECT id FROM nwsnotes.changes WHERE user_id = $1 AND id > $2 AND id NOT IN (SELECT (jsonb_array_elements_text($3::jsonb))::int)
     )`,
    [userId, afterId, JSON.stringify(except)],
  );
  return new Set(rows.map((row) => `${row.kind}:${Number(row.item_id)}`));
}

/** Deletes every user's changes older than `days` days. */
export async function pruneHistory(db: Db, days: number): Promise<number> {
  const rows = await db.query<{ id: number }>(
    "DELETE FROM nwsnotes.changes WHERE time < now() - make_interval(days => $1) RETURNING id",
    [days],
  );
  return rows.length;
}

