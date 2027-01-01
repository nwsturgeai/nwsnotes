import { mkdir } from "node:fs/promises";
import path from "node:path";
import { ChangeFeed } from "./changeFeed.js";
import type { Db } from "./db.js";
import { deleteUnusedImages } from "./images.js";
import { emptyNotebook, pruneHistory } from "./persist.js";
import { HISTORY_DAYS, NoteStore } from "./store.js";
import { ADMIN_ID, binDaysOf, newDaysOf, type Users } from "./users.js";

/** How many daily backup files are kept for each user. */
const BACKUPS_KEPT = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
/** How long to wait before trying the database again, when it couldn't be reached at start-up. */
const RETRY_START_MS = 30_000;

/**
 * Every user's notebook: one NoteStore each, made and loaded from the database the first time that user's
 * data is needed, then kept. Each has its own queue of changes, so one person's save never waits for another's.
 */
export class Notebooks {
  private readonly stores = new Map<number, Promise<NoteStore>>();
  /** Every change saved to any notebook, so pages can be sent only what changed (see changeFeed.ts). */
  readonly changes = new ChangeFeed();
  /** Called after any notebook saves a change, with whose notebook it is (to tell the pages of users it's shared with). */
  onNotebookSaved?: (userId: number) => void;
  /** Called when the daily jobs changed a user's notes (old New notes made Active, or the Bin cleared out), so their open pages reload. */
  onDailyChange?: (userId: number) => void;
  /** Also called after any notebook saves a change (Google Calendar's sync). */
  private readonly savedListeners: ((userId: number) => void)[] = [];
  /** Sets up each notebook as it's made (Sharing's rules for notes away from their creator's notebook). */
  private setUp?: (store: NoteStore) => void;
  /**
   * Called before the daily clearing of a user's Bin, with their number of days: notes it would reach that are away from
   * their creators' notebooks go back to them (Sharing). Returns the users whose notes changed.
   */
  returnAwayBinNotes?: (userId: number, days: number) => Promise<number[]>;

  constructor(
    private readonly db: Db,
    private readonly dataDir: string,
    readonly users: Users,
  ) {
    // A person's or team's name shows on notes and tags shared with others, and who made a note.
    users.onNamesChanged = () => this.changes.barrier();
  }

  /**
   * Sets up the database and loads the users.
   * If the database can't be reached, it tries again every 30 seconds, and the API answers 503 meanwhile.
   * Then starts the daily jobs.
   */
  async init(options: { dailyJobs: boolean } = { dailyJobs: true }): Promise<void> {
    await mkdir(this.dataDir, { recursive: true });
    try {
      await this.start();
    } catch (error) {
      if ((error as { status?: unknown }).status !== 503) throw error;
      if (!options.dailyJobs) throw error;
      console.warn(`The database can't be reached; trying again in ${RETRY_START_MS / 1000} seconds.`);
      setTimeout(() => void this.init(options).catch((e: unknown) => console.error("Couldn't load the data:", e)), RETRY_START_MS).unref();
      return;
    }
    if (!options.dailyJobs) return;
    void this.daily();
    setInterval(() => void this.daily(), DAY_MS).unref();
  }

  private async start(): Promise<void> {
    await this.users.init();
  }

  private backupDir(userId: number): string {
    return path.join(this.dataDir, "backups", String(userId));
  }

  /** Calls `listener` with the notebook's user after every change saved to any notebook. */
  addSavedListener(listener: (userId: number) => void): void {
    this.savedListeners.push(listener);
  }

  /** Sets up every notebook, those already made and each made later, with `setUp`. */
  configure(setUp: (store: NoteStore) => void): void {
    this.setUp = setUp;
    for (const store of this.stores.values()) void store.then(setUp, () => undefined);
  }

  /** The user's notebook, loaded from the database the first time. */
  for(userId: number): Promise<NoteStore> {
    let store = this.stores.get(userId);
    if (!store) {
      const made = new NoteStore(this.db, userId);
      this.setUp?.(made);
      made.onCommitted = (before, after) => this.changes.recordChange(userId, before, after);
      made.onReset = () => this.changes.recordReset(userId);
      made.onSaved = () => {
        this.onNotebookSaved?.(userId);
        for (const listener of this.savedListeners) listener(userId);
      };
      store = made.load().then(() => made);
      this.stores.set(userId, store);
      // If it couldn't be loaded (e.g. the database is unreachable), the next request tries again.
      store.catch(() => {
        if (this.stores.get(userId) === store) this.stores.delete(userId);
      });
    }
    return store;
  }

  /** The notebooks already loaded (for the reminder checks). */
  async loaded(): Promise<NoteStore[]> {
    const settled = await Promise.allSettled(this.stores.values());
    return settled.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  }

  /**
   * Once a day, for all users: one small query, so Supabase sees the database as in use (free projects are
   * paused after a week without activity); each user's backup file in `backups/<user id>/`, keeping the last
   * seven; each user's notes that have been New for their number of days made Active; each user's notes that have been in the Bin for their number of days deleted (after the backup, so
   * it still has them); each user's own tags on shared notes that no longer exist dropped; every user's history older than 30 days deleted; and pasted images nothing names any more
   * deleted. Failures are logged, and tried
   * again the next day.
   */
  async daily(): Promise<void> {
    try {
      await this.db.query("SELECT 1");
    } catch (error) {
      console.warn("Daily database check failed:", error instanceof Error ? error.message : error);
    }
    // Teams too (see Specs/teams.md): their notebooks are kept the same way as people's.
    for (const user of this.users.accounts()) {
      try {
        const store = await this.for(user.id);
        await store.writeDailyBackup(this.backupDir(user.id), BACKUPS_KEPT);
      } catch (error) {
        console.error(`Couldn't write user ${user.id}'s daily backup file:`, error);
      }
      try {
        const store = await this.for(user.id);
        const changed = await store.newToActive(newDaysOf(user));
        if (changed > 0) {
          console.log(`Made ${changed} note(s) of user ${user.id} Active after ${newDaysOf(user)} days as New.`);
          this.onDailyChange?.(user.id);
        }
      } catch (error) {
        console.error(`Couldn't make user ${user.id}'s old New notes Active:`, error);
      }
      try {
        // Notes it would reach that are away from their creators' notebooks go back to them instead.
        for (const id of (await this.returnAwayBinNotes?.(user.id, binDaysOf(user))) ?? []) this.onDailyChange?.(id);
      } catch (error) {
        console.error(`Couldn't return the notes in user ${user.id}'s bin to their creators:`, error);
      }
      try {
        const store = await this.for(user.id);
        const deleted = await store.emptyExpiredBin(binDaysOf(user));
        if (deleted > 0) {
          console.log(`Deleted ${deleted} note(s) of user ${user.id} that had been in the bin for ${binDaysOf(user)} days.`);
          this.onDailyChange?.(user.id);
        }
      } catch (error) {
        console.error(`Couldn't clear out user ${user.id}'s bin:`, error);
      }
    }
    // After the Bins are cleared out: a user's own tags on other users' notes that no longer exist anywhere go.
    try {
      const noteIds = new Set((await this.db.query<{ id: number }>("SELECT id FROM nwsnotes.notes")).map((row) => Number(row.id)));
      for (const user of this.users.accounts()) {
        const gone = await (await this.for(user.id)).pruneSharedNoteTags((id) => noteIds.has(id));
        if (gone > 0) console.log(`Dropped user ${user.id}'s own tags on ${gone} shared note(s) that no longer exist.`);
      }
    } catch (error) {
      console.warn("Couldn't tidy the tags on shared notes:", error instanceof Error ? error.message : error);
    }
    try {
      const pruned = await pruneHistory(this.db, HISTORY_DAYS);
      if (pruned > 0) console.log(`Deleted ${pruned} change(s) older than ${HISTORY_DAYS} days from the history.`);
    } catch (error) {
      console.warn("Couldn't tidy the history:", error instanceof Error ? error.message : error);
    }
    // After the history, so images only its deleted changes named go too.
    try {
      const unused = await deleteUnusedImages(this.db);
      if (unused > 0) console.log(`Deleted ${unused} image(s) no note or history named any more.`);
    } catch (error) {
      console.warn("Couldn't tidy the images:", error instanceof Error ? error.message : error);
    }
  }

  /**
   * End-to-end tests only: removes every user but user 1, with their notebooks, and puts user 1 back as it
   * started, with the given login name and password. (User 1's notebook is then reset by the caller.)
   */
  async resetForTests(adminLoginName: string, passwordHash: string): Promise<void> {
    const removed = await this.users.resetForTests(adminLoginName, passwordHash);
    await this.db.transaction(async (query) => {
      for (const id of removed) await emptyNotebook(query, id);
      // Anything else left by a user no longer there.
      for (const table of ["changes", "notes", "categories", "tabs", "templates", "meta", "shared_note_tags", "images"]) {
        // (`meta` rows of user 0 belong to no user, and are kept.)
        await query(`DELETE FROM nwsnotes.${table} WHERE user_id <> $1${table === "meta" ? " AND user_id <> 0" : ""}`, [ADMIN_ID]);
      }
    });
    for (const id of removed) this.stores.delete(id);
  }

  /**
   * End-to-end tests only: forgets every user and notebook in memory and starts again from the database,
   * as a restart would (after the test replaced it with one from before there were users).
   */
  async restartForTests(): Promise<void> {
    this.stores.clear();
    await this.start();
  }
}
