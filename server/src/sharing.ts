import {
  allows,
  awayNoteTagsProblem,
  byCreation,
  bulkTagsProblem,
  filtersWithoutTags,
  higherPermission,
  isLifetimeTag,
  detailsPagesOf,
  isLongForm,
  isValidLoginName,
  lifetimeOf,
  LIFETIME_CATEGORY,
  LIFETIME_CATEGORY_ID,
  portableLifetime,
  LIFETIME_NEW,
  LIFETIME_WAITING,
  LIFETIME_ARCHIVED,
  LIFETIME_BIN,
  SHARE_PERMISSIONS,
  SHARED_CATEGORY_ID,
  SHARED_CATEGORY_NAME,
  splitSharedNoteTags,
  stylusNoteLimitOf,
  withBulkTags,
  tagLabel,
  type Category,
  type Note,
  type NoteCreator,
  type NoteDetails,
  type NotesChanges,
  type NotesData,
  type NoteTitle,
  type SharePermission,
  type SharePerson,
  type SharedNoteTags,
  type Tab,
  type Tag,
  type TagShare,
} from "@nwsnotes/shared";
import type { NotebookPart } from "./changeFeed.js";
import { actingUser } from "./context.js";
import type { Db } from "./db.js";
import { changeOwners, movesIn, noteBefore } from "./persist.js";
import { MissingImagesError, requireImages } from "./images.js";
import { RequestError } from "./errors.js";
import type { Notebooks } from "./notebooks.js";
import { label, NoteStore, type ChangeSource, type TransferPlan } from "./store.js";
import { noteLimitOf, type Account, type User } from "./users.js";

/*
 * Sharing tags (see Specs/sharing.md). An owner shares one of their tags with other users (recipients),
 * each with a permission level. The notes stay in the owner's notebook: a recipient's view of the notes
 * (GET /api/notes) is their own notebook with the owner's notes that have a tag shared with them added,
 * and every change a recipient makes to one of those notes is checked here, then made in the owner's
 * notebook (its History says who made it). Note and tag ids are unique across all users, so the two
 * kinds of notes can sit in one list.
 */

/** One tag shared with one recipient, as stored in the `shares` table. */
interface ShareRow {
  tagId: number;
  recipientId: number;
  ownerId: number;
  permission: SharePermission;
  /** The recipient's own order of the tags shared with them. */
  position: number;
  /** The recipient's own colour for the tag. */
  hue?: number;
  /** Waiting for the recipient to accept it (see `setSharesOfTag`): it gives them nothing until then. */
  pending: boolean;
}

/** A note as the user sees it: their own, or another user's shared with them. */
export type ResolvedNote =
  | { kind: "own"; store: NoteStore; note: Note }
  | { kind: "shared"; store: NoteStore; note: Note; view: Note; owner: User; permission: SharePermission };

/** What a recipient can see of one owner's notebook. */
interface SharedNotebook {
  owner: User;
  /** Who it's shared with (the user whose view this is). */
  recipientId: number;
  store: NoteStore;
  /** The owner's tags shared with this recipient, with the recipient's permission for each. */
  permissions: Map<number, SharePermission>;
  /** The recipient's own tags on the notes shared with them (any owner's), by note id. */
  ownTags: ReadonlyMap<number, SharedNoteTags>;
}

/** The tags shared with someone, as one category: their "Shared with me". */
function sharedCategoryOf(tags: Tag[]): Category {
  return { id: SHARED_CATEGORY_ID, name: SHARED_CATEGORY_NAME, multiSelect: true, shared: true, tags };
}

/** The tab filters left once tags no longer shared with the user are taken out (a filter left with none is dropped). */
function withoutLostShares(tabs: Tab[], shared: Category | undefined): Tab[] {
  const ids = new Set(shared?.tags.map((tag) => tag.id) ?? []);
  return tabs.map((tab) => {
    if (!tab.categories.some((filter) => filter.categoryId === SHARED_CATEGORY_ID)) return tab;
    return {
      ...tab,
      categories: [
        ...tab.categories.filter((filter) => filter.categoryId !== SHARED_CATEGORY_ID),
        ...filtersWithoutTags(
          tab.categories.filter((filter) => filter.categoryId === SHARED_CATEGORY_ID),
          (id) => !ids.has(id),
        ),
      ].sort((a, b) => a.categoryId - b.categoryId),
    };
  });
}

/** A list of note ids from a request, or undefined if none was sent. */
function noteIdList(raw: unknown): number[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || !raw.every((id) => Number.isInteger(id))) throw new RequestError(400, '"noteIds" must be a list of ids.');
  return raw as number[];
}

const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((id) => b.includes(id));

export class Sharing {
  private rows: ShareRow[] = [];
  private loaded: Promise<void> | undefined;

  constructor(
    private readonly db: Db,
    private readonly notebooks: Notebooks,
  ) {
    // Every notebook keeps to the rules for notes away from their creator's notebook, and Bin notes away from their
    // creator's go back to them instead of being deleted.
    notebooks.configure((store) => {
      store.homeOf = (note) => this.homeOf(store.userId, note);
      store.awayCheck = (before, after, categories) => this.awayCheck(store.userId, before, after, categories);
    });
    notebooks.returnAwayBinNotes = (ownerId, days) => this.returnAwayBinNotes(ownerId, days);
  }

  /**
   * Who sees which tags changed (or a recipient's order or colours of them): every page loads everything again on its
   * next update, rather than only what changed in the notebooks (see changeFeed.ts).
   */
  private sharesChanged(): void {
    this.notebooks.changes.barrier();
  }

  private get users() {
    return this.notebooks.users;
  }

  /** Loads the shares from the database the first time they're needed (and again if that failed). */
  private ready(): Promise<void> {
    if (!this.loaded) {
      this.loaded = this.db
        .query<{ tag_id: number; recipient_id: number; owner_id: number; permission: string; position: number; hue: number | null; pending: boolean }>(
          "SELECT tag_id, recipient_id, owner_id, permission, position, hue, pending FROM nwsnotes.shares",
        )
        .then((rows) => {
          this.rows = rows.map((row) => ({
            tagId: Number(row.tag_id),
            recipientId: Number(row.recipient_id),
            ownerId: Number(row.owner_id),
            permission: SHARE_PERMISSIONS.includes(row.permission as SharePermission) ? (row.permission as SharePermission) : "read",
            position: Number(row.position),
            ...(row.hue !== null && { hue: Number(row.hue) }),
            pending: row.pending === true,
          }));
        });
      this.loaded.catch(() => (this.loaded = undefined));
    }
    return this.loaded;
  }

  /** Everyone an owner's notebook is shared with, in part (for live updates). Empty until the shares are loaded. */
  recipientsOf(ownerId: number): number[] {
    return [...new Set(this.rows.filter((row) => row.ownerId === ownerId && !row.pending).map((row) => row.recipientId))];
  }

  /** Whether two users are linked by sharing: one has a share of the other's that's in use (not waiting to be accepted). */
  private linked(a: number, b: number): boolean {
    return this.rows.some(
      (row) => !row.pending && ((row.ownerId === a && row.recipientId === b) || (row.ownerId === b && row.recipientId === a)),
    );
  }

  // --- What a recipient sees ----------------------------------------------------

  /**
   * The owners whose tags are shared with this user, each with the tags (that still exist) and their
   * permissions, and the user's "Shared with me" category (undefined if nothing is shared with them).
   */
  private async sharedWith(userId: number): Promise<{ notebooks: SharedNotebook[]; category: Category | undefined }> {
    await this.ready();
    const rows = this.rows.filter((row) => row.recipientId === userId && !row.pending).sort((a, b) => a.position - b.position || a.tagId - b.tagId);
    const notebooks = new Map<number, SharedNotebook>();
    const tags: Tag[] = [];
    const ownTags = rows.length > 0 ? (await this.notebooks.for(userId)).sharedNoteTagsByNote() : new Map<number, SharedNoteTags>();
    for (const row of rows) {
      const owner = this.users.byId(row.ownerId);
      if (!owner) continue;
      const store = await this.notebooks.for(owner.id);
      const tag = store
        .getAll()
        .categories.filter((category) => !category.system)
        .flatMap((category) => category.tags)
        .find((t) => t.id === row.tagId);
      if (!tag) continue;
      tags.push({
        id: tag.id,
        name: tag.name,
        ...(row.hue !== undefined && { hue: row.hue }),
        ownerName: owner.displayName,
        ownerId: owner.id,
        permission: row.permission,
      });
      const shared = notebooks.get(owner.id) ?? { owner, recipientId: userId, store, permissions: new Map(), ownTags };
      shared.permissions.set(tag.id, row.permission);
      notebooks.set(owner.id, shared);
    }
    return { notebooks: [...notebooks.values()], category: tags.length > 0 ? sharedCategoryOf(tags) : undefined };
  }

  /**
   * An owner's note as a recipient sees it, or undefined if none of its tags are shared with them: its tags
   * shared with them, then the recipient's own tags on it, then its Lifetime. Its tags-changed time is the later
   * of the owner's and the recipient's.
   */
  private present(note: Note, shared: SharedNotebook): Note | undefined {
    const visible = note.tagIds.filter((id) => shared.permissions.has(id));
    if (visible.length === 0) return undefined;
    const permission = visible.map((id) => shared.permissions.get(id)!).reduce(higherPermission);
    const { reminderSentFor: _sent, returnedFor: _returned, ...rest } = note;
    const own = shared.ownTags.get(note.id);
    return {
      ...rest,
      // A custom Active state is the owner's own, so the recipient sees Active.
      tagIds: [...visible, ...(own?.tagIds ?? []), portableLifetime(lifetimeOf(note))],
      ...(own && own.tagsChangedDateTime > note.tagsChangedDateTime && { tagsChangedDateTime: own.tagsChangedDateTime }),
      shared: {
        ownerId: shared.owner.id,
        ownerName: shared.owner.displayName,
        permission,
        ...(note.createdByUserId === shared.recipientId && { yours: true as const }),
      },
    };
  }

  /** The ids of every tag shared with the user. */
  private async sharedTagIds(userId: number): Promise<Set<number>> {
    const { category } = await this.sharedWith(userId);
    return new Set(category?.tags.map((tag) => tag.id) ?? []);
  }

  /** How the recipient's History names a change to their own tags on one owner's note. */
  private static ownTagsSummary(owner: User, note: Note): string {
    return `Changed your tags on ${owner.displayName}'s note ${label(note)}`;
  }

  // --- What an owner sees ---------------------------------------------------------------

  /** The owner's categories, each shared tag marked with the most any of its recipients may do (`sharedOut`). */
  async withSharedOut<C extends Category>(ownerId: number, categories: C[]): Promise<C[]> {
    await this.ready();
    const most = new Map<number, SharePermission>();
    const pending = new Set<number>();
    for (const row of this.rows) {
      if (row.ownerId !== ownerId || !this.users.byId(row.recipientId)) continue;
      if (row.pending) {
        pending.add(row.tagId);
        continue;
      }
      const before = most.get(row.tagId);
      most.set(row.tagId, before ? higherPermission(before, row.permission) : row.permission);
    }
    if (most.size === 0 && pending.size === 0) return categories;
    return categories.map((category) =>
      category.system || category.shared
        ? category
        : {
            ...category,
            tags: category.tags.map((tag) => {
              const sharedOut = most.get(tag.id);
              return sharedOut || pending.has(tag.id)
                ? { ...tag, ...(sharedOut && { sharedOut }), ...(pending.has(tag.id) && { sharePending: true }) }
                : tag;
            }),
          },
    );
  }

  /** The user's "Shared with me" category, as a list (empty if nothing is shared with them), for checking tabs. */
  async sharedCategories(userId: number): Promise<Category[]> {
    const { category } = await this.sharedWith(userId);
    return category ? [category] : [];
  }

  /** GET /api/notes: the user's own notebook, with the notes and tags shared with them added. */
  async dataFor(userId: number): Promise<NotesData> {
    const own = (await this.notebooks.for(userId)).getAll();
    const { notebooks, category } = await this.sharedWith(userId);
    const sharedNotes = notebooks.flatMap((shared) =>
      shared.store.getAll().notes.flatMap((note) => {
        const view = this.present(note, shared);
        return view ? [view] : [];
      }),
    );
    const ownNotes = own.notes.map((note) => this.presentOwn(userId, note, own.categories));
    const notes = byCreation([...ownNotes, ...sharedNotes]);
    // Whiteboard rows of notes the user can no longer see (no longer shared, or deleted by their owner) are left out.
    const visible = new Set(notes.map((note) => note.id));
    return {
      ...own,
      notes,
      categories: await this.categoriesView(userId, own.categories, category),
      tabs: withoutLostShares(own.tabs, category),
      whiteboards: own.whiteboards.filter((row) => visible.has(row.noteId)),
    };
  }

  /**
   * GET /api/notes/changes: what changed in the user's view (as `dataFor` makes it) since `since`, a cursor from
   * GET /api/notes or an earlier answer, from the changes saved to their notebook and those shared with them (see
   * changeFeed.ts). Each changed note is sent as `dataFor` has it, or as gone if the user can't see it now; each other
   * part that changed is sent whole.
   */
  async changesFor(userId: number, since: string): Promise<NotesChanges> {
    // First, so a change saved while this is worked out is sent again next time rather than missed.
    const cursor = this.notebooks.changes.cursor();
    const own = (await this.notebooks.for(userId)).getAll();
    const { notebooks, category } = await this.sharedWith(userId);
    const found = this.notebooks.changes.changesSince(since, new Set([userId, ...notebooks.map((shared) => shared.owner.id)]));
    if (found === "full") return { full: true };
    // Which notes someone sees, and how, depends on the tags that exist (a shared tag deleted hides its notes; who
    // made a note away from home lists their tags): when any categories changed, everything is loaded again.
    // So do custom Active states, which are part of the Lifetime category.
    if ([...found.parts.values()].some((parts) => parts.has("categories") || parts.has("lifetimeStates"))) return { full: true };

    // Each changed note as the user sees it now, if they can.
    const ownById = new Map(own.notes.map((note) => [note.id, note]));
    const onWhiteboards = new Set(own.whiteboards.map((row) => row.noteId));
    const sharedById = new Map<number, Note>();
    for (const shared of notebooks) {
      for (const note of shared.store.getAll().notes) {
        if (!found.noteIds.has(note.id) && !onWhiteboards.has(note.id)) continue;
        const view = this.present(note, shared);
        if (view) sharedById.set(note.id, view);
      }
    }
    const viewOf = (id: number): Note | undefined => {
      const mine = ownById.get(id);
      return mine ? this.presentOwn(userId, mine, own.categories) : sharedById.get(id);
    };
    const notes: Note[] = [];
    const removedNoteIds: number[] = [];
    for (const id of found.noteIds) {
      const view = viewOf(id);
      if (view) notes.push(view);
      else removedNoteIds.push(id);
    }

    // The other parts of the user's own notebook that changed, whole (other notebooks' don't show). Every part is
    // listed, so a part added to notebooks later can't be left out by mistake.
    const ownParts = found.parts.get(userId) ?? new Set<NotebookPart>();
    const changes: NotesChanges = { cursor, notes, removedNoteIds };
    const whiteboards = () => own.whiteboards.filter((row) => viewOf(row.noteId) !== undefined);
    const send: Record<NotebookPart, () => void> = {
      categories: () => undefined, // Loaded again in full, above.
      lifetimeStates: () => undefined, // Likewise.
      sharedNoteTags: () => undefined, // Their notes are among the changed notes.
      tabs: () => (changes.tabs = withoutLostShares(own.tabs, category)),
      allTabPlacement: () => (changes.allTabPlacement = own.allTabPlacement),
      allTabHierarchy: () => (changes.allTabHierarchy = own.allTabHierarchy),
      noteOrder: () => (changes.noteOrder = own.noteOrder),
      whiteboards: () => (changes.whiteboards = whiteboards()),
      whiteboardLabels: () => (changes.whiteboardLabels = own.whiteboardLabels),
      whiteboardRects: () => (changes.whiteboardRects = own.whiteboardRects),
      templates: () => (changes.templates = own.templates),
    };
    for (const part of ownParts) send[part]();
    // A note coming into view, or going, takes its whiteboard rows with it.
    if ([...found.noteIds].some((id) => onWhiteboards.has(id))) changes.whiteboards = whiteboards();
    return changes;
  }

  /** One of the user's own notes as GET /api/notes has it: a note away from its creator's notebook says whose it is, and which tags are shared with them. */
  private presentOwn(userId: number, note: Note, categories: readonly Category[]): Note {
    const creator = this.creatorOf(userId, note, categories);
    return creator ? { ...note, creator } : note;
  }

  /** The user's categories as GET /api/notes has them: their own (shared tags marked), "Shared with me", then Lifetime. */
  private async categoriesView(userId: number, categories: Category[], shared: Category | undefined): Promise<Category[]> {
    const userCategories = await this.withSharedOut(userId, categories.filter((c) => !c.system));
    // Lifetime as the notebook has it (with its custom Active states).
    const lifetime = categories.find((c) => c.id === LIFETIME_CATEGORY_ID) ?? LIFETIME_CATEGORY;
    return [...userCategories, ...(shared ? [shared] : []), lifetime];
  }

  /** The ids of other users' notes the user can see (with `longFormOnly`, only the long ones not in the Bin). */
  async sharedNoteIds(userId: number, longFormOnly = false): Promise<Set<number>> {
    const { notebooks } = await this.sharedWith(userId);
    const ids = new Set<number>();
    for (const shared of notebooks) {
      for (const note of shared.store.getAll().notes) {
        const view = this.present(note, shared);
        if (view && (!longFormOnly || (isLongForm(view) && lifetimeOf(view) !== LIFETIME_BIN))) ids.add(note.id);
      }
    }
    return ids;
  }

  /** A note the user can see: their own, or one shared with them. 404 for anything else, so ids can't be probed. */
  async resolve(userId: number, noteId: number): Promise<ResolvedNote> {
    const store = await this.notebooks.for(userId);
    const own = store.getAll().notes.find((note) => note.id === noteId);
    if (own) return { kind: "own", store, note: own };
    const { notebooks } = await this.sharedWith(userId);
    for (const shared of notebooks) {
      const note = shared.store.getAll().notes.find((n) => n.id === noteId);
      const view = note && this.present(note, shared);
      if (note && view) return { kind: "shared", store: shared.store, note, view, owner: shared.owner, permission: view.shared!.permission };
    }
    throw new RequestError(404, `There is no note with id ${noteId}.`);
  }

  /** GET /api/notes/:id: one note as the user sees it (their own, or one shared with them), as GET /api/notes has it. */
  async noteFor(userId: number, noteId: number): Promise<Note> {
    const resolved = await this.resolve(userId, noteId);
    return resolved.kind === "own" ? resolved.note : resolved.view;
  }

  /** Refuses unless the user's permission for a shared note includes `needed`. */
  private require(resolved: Extract<ResolvedNote, { kind: "shared" }>, needed: SharePermission): void {
    if (allows(resolved.permission, needed)) return;
    const owner = resolved.owner.displayName;
    throw new RequestError(
      403,
      resolved.permission === "read"
        ? `${owner} has shared this note with you to read only.`
        : `Only ${owner} can move their notes to the bin.`,
    );
  }

  /** An owner's note, changed in their notebook, as the recipient now sees it. */
  private async viewAfter(userId: number, note: Note): Promise<Note> {
    const { notebooks } = await this.sharedWith(userId);
    const shared = notebooks.find((s) => s.store.getAll().notes.some((n) => n.id === note.id));
    return (shared && this.present(note, shared)) ?? note;
  }

  // --- Changes a recipient makes ----------------------------------------------------

  /**
   * Adds a note. If its tags include tags shared with the user, it's made in their owner's notebook
   * (subject to the owner's limits): its shared tags must all be that owner's, all ones the user may edit, and
   * it can't have a due date. Any of the user's own tags go on it in their own notebook, checked first.
   * Otherwise it's an ordinary add to the user's own notebook.
   */
  async addNote(
    user: Account,
    title: NoteTitle,
    rawTagIds: unknown,
    details: NoteDetails | undefined,
    rawParentId: unknown,
    options: {
      dueDateTime?: string;
      noReminder?: boolean;
      returnWhenDue?: boolean;
      waitNow?: boolean;
      clientId?: unknown;
      createdDateTime?: unknown;
      tagsChangedDateTime?: unknown;
      source?: ChangeSource;
    },
  ): Promise<{ note: Note; created: boolean; ownerId?: number }> {
    const { category, notebooks } = await this.sharedWith(user.id);
    const sharedTags = category?.tags ?? [];
    const tagIds = Array.isArray(rawTagIds) ? rawTagIds.filter((id) => typeof id !== "number" || !isLifetimeTag(id)) : [];
    const chosen = sharedTags.filter((tag) => tagIds.includes(tag.id));
    if (chosen.length === 0) {
      // A child note in a shared long note must have one of its owner's shared tags too.
      if (rawParentId !== undefined && rawParentId !== null && Number.isInteger(rawParentId)) {
        const parent = await this.resolve(user.id, rawParentId as number).catch(() => undefined);
        if (parent?.kind === "shared") {
          throw new RequestError(400, `A note added to ${parent.owner.displayName}'s long note needs one of the tags they've shared with you.`);
        }
      }
      const store = await this.notebooks.for(user.id);
      await requireImages(this.db, user.id, user.id, details?.detailsText);
      return store.add(title, rawTagIds, details, rawParentId, {
        ...options,
        createdByUserId: user.id,
        noteLimit: noteLimitOf(user),
        stylusNoteLimit: stylusNoteLimitOf(noteLimitOf(user)),
      });
    }

    const ownTagIds = tagIds.filter((id) => !chosen.some((tag) => tag.id === id));
    const ownStore = await this.notebooks.for(user.id);
    // Checked before the owner's note is made, so a note isn't added with the user's tags refused.
    if (ownTagIds.length > 0) await ownStore.checkSharedNoteTags(ownTagIds);
    const ownerIds = new Set(chosen.map((tag) => tag.ownerId));
    if (ownerIds.size > 1) throw new RequestError(400, "A note can only have tags shared with you by one person.");
    const shared = notebooks.find((s) => s.owner.id === chosen[0]!.ownerId)!;
    const owner = shared.owner;
    const readOnly = chosen.find((tag) => !allows(tag.permission!, "edit"));
    if (readOnly) {
      throw new RequestError(403, `"${tagLabel(readOnly)}" is shared with you to read only, so you can't add notes to it.`);
    }
    if (options.dueDateTime !== undefined) throw new RequestError(400, `Only ${owner.displayName} can set due dates on their notes.`);
    let parentId: number | undefined;
    if (rawParentId !== undefined && rawParentId !== null) {
      const parent = Number.isInteger(rawParentId) ? await this.resolve(user.id, rawParentId as number).catch(() => undefined) : undefined;
      if (!parent || parent.kind !== "shared" || parent.owner.id !== owner.id) {
        throw new RequestError(400, `Note ${String(rawParentId)} isn't one of ${owner.displayName}'s long notes shared with you.`);
      }
      this.require(parent, "edit");
      parentId = parent.note.id;
    }
    await requireImages(this.db, owner.id, user.id, details?.detailsText);
    const { note, created } = await shared.store.add(title, chosen.map((tag) => tag.id), details, parentId, {
      clientId: options.clientId,
      createdDateTime: options.createdDateTime,
      tagsChangedDateTime: options.tagsChangedDateTime,
      source: options.source,
      noteLimit: noteLimitOf(owner),
      stylusNoteLimit: stylusNoteLimitOf(noteLimitOf(owner)),
      ownerName: owner.displayName,
      createdByUserId: user.id,
    });
    // Also when an add is sent again (its reply was lost): the user's tags are put on if they weren't.
    if (ownTagIds.length > 0) {
      await ownStore.changeSharedNoteTags([note.id], () => ownTagIds, Sharing.ownTagsSummary(owner, note), options.tagsChangedDateTime);
    }
    return { note: await this.viewAfter(user.id, note), created, ownerId: owner.id };
  }

  /**
   * Edits a note's title and details. A shared note keeps its owner's tags (all of them, including those the
   * user can't see) and its due date: only the owner changes those. Its title and details need edit permission;
   * the user's own tags on it (saved in their own notebook) can be changed at any level.
   */
  async updateNote(
    user: Account,
    id: number,
    title: NoteTitle,
    rawTagIds: unknown,
    details: NoteDetails | undefined,
    options: {
      dueDateTime?: string;
      noReminder?: boolean;
      returnWhenDue?: boolean;
      waitNow?: boolean;
      tagsChangedDateTime?: unknown;
      baseModifiedDateTime?: unknown;
      parentId?: number | null;
      lifetime?: unknown;
    },
  ): Promise<Note> {
    const resolved = await this.resolve(user.id, id);
    // Custom Active states are the notebook's own, so only its own notes are given one (or Active) by editing.
    if (resolved.kind !== "own" && options.lifetime !== undefined) {
      throw new RequestError(400, `Only ${resolved.owner.displayName} can change the Lifetime of their notes by editing them.`);
    }
    // A note's parent must be in the same notebook: a child note always has the same owner as its parent.
    const newParent = options.parentId ?? undefined;
    const parent =
      newParent === undefined || newParent === resolved.note.parentId ? undefined : await this.resolve(user.id, newParent).catch(() => undefined);
    const sent = Array.isArray(rawTagIds) ? rawTagIds.filter((tagId): tagId is number => typeof tagId === "number") : undefined;
    const sharedTagIds = await this.sharedTagIds(user.id);
    const split = sent && splitSharedNoteTags(sent, sharedTagIds);
    if (resolved.kind === "own") {
      if (parent?.kind === "shared") {
        throw new RequestError(400, `Your note can't go inside ${parent.owner.displayName}'s long note: a note's parent must belong to the same person.`);
      }
      // Tags shared with the user move their own note into the notebook of the person sharing them.
      if (split && split.shared.length > 0) return this.moveIntoShared(user, resolved.store, resolved.note, title, split, details, options);
      await requireImages(this.db, user.id, user.id, details?.detailsText, resolved.note.detailsText);
      return resolved.store.updateNote(id, title, rawTagIds, details, { ...options, stylusNoteLimit: stylusNoteLimitOf(noteLimitOf(user)) });
    }
    const owner = resolved.owner;
    const seen = splitSharedNoteTags(resolved.view.tagIds, sharedTagIds);
    // The note's creator (who moved it here, or added it) can change its shared tags, and takes it back with the last.
    const yours = resolved.note.createdByUserId === user.id;
    const added = split ? split.shared.filter((tagId) => !seen.shared.includes(tagId)) : [];
    const removed = split ? seen.shared.filter((tagId) => !split.shared.includes(tagId)) : [];
    const sharedChange = added.length > 0 || removed.length > 0;
    if (sharedChange && !yours) throw new RequestError(400, `You can't change the tags of ${owner.displayName}'s notes.`);
    if (added.length > 0) {
      const { category } = await this.sharedWith(user.id);
      for (const tag of (category?.tags ?? []).filter((t) => added.includes(t.id))) {
        if (tag.ownerId !== owner.id) throw new RequestError(400, "A note can only have tags shared with you by one person.");
        if (!allows(tag.permission!, "edit")) throw new RequestError(403, `"${tagLabel(tag)}" is shared with you to read only, so you can't put it on notes.`);
      }
    }
    const takingBack = yours && split !== undefined && split.shared.length === 0;
    const ownTagIds = split?.own ?? seen.own;
    const ownTagsChange = !sameSet(ownTagIds, seen.own);
    const ownStore = await this.notebooks.for(user.id);
    const note = resolved.note;
    const contentSame =
      title.titleText === note.titleText &&
      title.titleImage === note.titleImage &&
      details?.detailsText === note.detailsText &&
      details?.detailsImage === note.detailsImage &&
      detailsPagesOf(details ?? {}).join() === detailsPagesOf(note).join() &&
      (newParent === undefined || newParent === note.parentId) &&
      options.waitNow !== true &&
      options.dueDateTime === note.dueDateTime &&
      (options.noReminder === true) === (note.noReminder === true) &&
      (options.returnWhenDue === true) === (note.returnWhenDue === true);
    // Only the user's own tags (or nothing) changed: saved in their notebook, whatever their permission.
    if (contentSame && !sharedChange) {
      if (ownTagsChange) {
        await ownStore.changeSharedNoteTags([id], () => ownTagIds, Sharing.ownTagsSummary(owner, resolved.view), options.tagsChangedDateTime);
      }
      return this.viewAfter(user.id, note);
    }
    // Taking it back needs no permission; anything else changed with it needs edit.
    if (!contentSame || (sharedChange && !takingBack)) this.require(resolved, "edit");
    if (newParent !== undefined && newParent !== resolved.note.parentId) {
      if (!parent || parent.kind !== "shared" || parent.owner.id !== owner.id) {
        throw new RequestError(400, `${owner.displayName}'s note can only go inside one of their own long notes shared with you.`);
      }
      this.require(parent, "edit");
    }
    const withoutLifetime = (ids: number[]) => ids.filter((tagId) => !isLifetimeTag(tagId));
    if (
      options.dueDateTime !== resolved.note.dueDateTime ||
      (options.noReminder === true) !== (resolved.note.noReminder === true) ||
      (options.returnWhenDue === true) !== (resolved.note.returnWhenDue === true) ||
      options.waitNow === true
    ) {
      throw new RequestError(400, `Only ${owner.displayName} can change the due dates of their notes.`);
    }
    // Checked before the owner's note is saved, so the edit isn't saved with the user's tags refused.
    if (ownTagsChange) await ownStore.checkSharedNoteTags(ownTagIds);
    let saved = note;
    if (!contentSame || !takingBack) {
      await requireImages(this.db, owner.id, user.id, details?.detailsText, resolved.note.detailsText);
      saved = await resolved.store.updateNote(
        id,
        title,
        // When taking it back, its tags stay until it goes.
        takingBack ? withoutLifetime(note.tagIds) : [...withoutLifetime(note.tagIds).filter((tagId) => !removed.includes(tagId)), ...added],
        details,
        {
          // It keeps the owner's due date and its options, long notes included.
          dueDateTime: resolved.note.dueDateTime,
          noReminder: resolved.note.noReminder === true,
          returnWhenDue: resolved.note.returnWhenDue === true,
          tagsChangedDateTime: options.tagsChangedDateTime,
          baseModifiedDateTime: options.baseModifiedDateTime,
          stylusNoteLimit: stylusNoteLimitOf(noteLimitOf(owner)),
          ownerName: owner.displayName,
          parentId: options.parentId,
        },
      );
    }
    if (ownTagsChange) {
      await ownStore.changeSharedNoteTags([id], () => ownTagIds, Sharing.ownTagsSummary(owner, saved), options.tagsChangedDateTime);
    }
    if (takingBack) return this.takeBack(owner, resolved.store, id, "creator");
    return this.viewAfter(user.id, saved);
  }

  // --- Moving a note into a shared tag, and back (see Specs/sharing.md, "Moving your own notes into a shared tag") ---

  /** The creator whose notebook a note in `ownerId`'s notebook is away from, or undefined if it isn't away from home. */
  private homeOf(ownerId: number, note: Note): number | undefined {
    const creatorId = note.createdByUserId;
    return creatorId !== undefined && creatorId !== ownerId && this.users.byId(creatorId) ? creatorId : undefined;
  }

  /** The ids of the tags in these categories (a notebook's own: not Lifetime or "Shared with me"). */
  private static tagIdsIn(categories: readonly Category[]): Set<number> {
    return new Set(categories.filter((category) => !category.system && !category.shared).flatMap((category) => category.tags.map((tag) => tag.id)));
  }

  /** The owner's tags (among `categories`) shared with this user, in use. */
  private sharedWithUser(ownerId: number, userId: number, categories: readonly Category[]): Set<number> {
    const exists = Sharing.tagIdsIn(categories);
    return new Set(
      this.rows.filter((row) => row.ownerId === ownerId && row.recipientId === userId && !row.pending && exists.has(row.tagId)).map((row) => row.tagId),
    );
  }

  /** The owner's tags (among `categories`) shared with anyone, waiting shares included. */
  private sharedOutTags(ownerId: number, categories: readonly Category[]): Set<number> {
    const exists = Sharing.tagIdsIn(categories);
    return new Set(
      this.rows.filter((row) => row.ownerId === ownerId && exists.has(row.tagId) && this.users.byId(row.recipientId)).map((row) => row.tagId),
    );
  }

  /** For the owner's view: who created a note away from their notebook, and which of its tags are shared with them. */
  private creatorOf(ownerId: number, note: Note, categories: readonly Category[]): NoteCreator | undefined {
    const creatorId = this.homeOf(ownerId, note);
    if (creatorId === undefined) return undefined;
    const withCreator = this.sharedWithUser(ownerId, creatorId, categories);
    return { userId: creatorId, name: this.users.byId(creatorId)!.displayName, tagIds: note.tagIds.filter((tagId) => withCreator.has(tagId)) };
  }

  /** NoteStore.awayCheck: a change to the tags of a note away from its creator's notebook must keep to the rules. */
  private async awayCheck(ownerId: number, before: Note, after: Note, categories: readonly Category[]): Promise<void> {
    const creatorId = this.homeOf(ownerId, before);
    if (creatorId === undefined) return;
    await this.ready();
    const names = new Map(categories.flatMap((category) => category.tags.map((tag) => [tag.id, tag.name] as const)));
    const problem = awayNoteTagsProblem({
      before: before.tagIds,
      after: after.tagIds,
      sharedOut: this.sharedOutTags(ownerId, categories),
      withCreator: this.sharedWithUser(ownerId, creatorId, categories),
      byCreator: actingUser.getStore()?.userId === creatorId,
      creatorName: this.users.byId(creatorId)!.displayName,
      tagName: (tagId) => names.get(tagId) ?? `tag ${tagId}`,
    });
    if (problem) throw new RequestError(400, problem);
  }

  /** Copies the images a note's details name into the notebook it's moving to (any it can't find are left out). */
  private async copyImages(toId: number, fromId: number, details: string | undefined): Promise<void> {
    try {
      await requireImages(this.db, toId, fromId, details);
    } catch (error) {
      if (!(error instanceof MissingImagesError)) throw error;
    }
  }

  /** Whether an edit would change anything about a note but its tags. */
  private static editChanges(
    note: Note,
    title: NoteTitle,
    details: NoteDetails | undefined,
    options: { dueDateTime?: string; noReminder?: boolean; returnWhenDue?: boolean; waitNow?: boolean; parentId?: number | null },
  ): boolean {
    return !(
      title.titleText === note.titleText &&
      title.titleImage === note.titleImage &&
      details?.detailsText === note.detailsText &&
      details?.detailsImage === note.detailsImage &&
      detailsPagesOf(details ?? {}).join() === detailsPagesOf(note).join() &&
      (options.parentId ?? undefined) === note.parentId &&
      options.waitNow !== true &&
      options.dueDateTime === note.dueDateTime &&
      (options.noReminder === true) === (note.noReminder === true) &&
      (options.returnWhenDue === true) === (note.returnWhenDue === true)
    );
  }

  /**
   * An edit of the user's own note giving it tags shared with them: any other change is saved first, as an ordinary edit,
   * then the note moves to the notebook of the person sharing them.
   */
  private async moveIntoShared(
    user: Account,
    store: NoteStore,
    note: Note,
    title: NoteTitle,
    split: { shared: number[]; own: number[] },
    details: NoteDetails | undefined,
    options: { dueDateTime?: string; noReminder?: boolean; returnWhenDue?: boolean; waitNow?: boolean; tagsChangedDateTime?: unknown; baseModifiedDateTime?: unknown; parentId?: number | null },
  ): Promise<Note> {
    const creatorId = this.homeOf(user.id, note);
    if (creatorId !== undefined) {
      throw new RequestError(400, `${label(note)} belongs to ${this.users.byId(creatorId)!.displayName}, so it can't be moved to another notebook.`);
    }
    const { category, notebooks } = await this.sharedWith(user.id);
    const chosen = (category?.tags ?? []).filter((tag) => split.shared.includes(tag.id));
    if (new Set(chosen.map((tag) => tag.ownerId)).size > 1) throw new RequestError(400, "A note can only have tags shared with you by one person.");
    const readOnly = chosen.find((tag) => !allows(tag.permission!, "edit"));
    if (readOnly) throw new RequestError(403, `"${tagLabel(readOnly)}" is shared with you to read only, so you can't move notes to it.`);
    const shared = notebooks.find((notebook) => notebook.owner.id === chosen[0]!.ownerId)!;
    // The user's own tags go with it (into their notebook), checked first.
    const own = await store.checkSharedNoteTags(split.own);
    if (Sharing.editChanges(note, title, details, options)) {
      await requireImages(this.db, user.id, user.id, details?.detailsText, note.detailsText);
      await store.updateNote(note.id, title, own, details, { ...options, stylusNoteLimit: stylusNoteLimitOf(noteLimitOf(user)) });
    }
    return this.moveToOwner(user, note.id, shared, chosen.map((tag) => tag.id), own);
  }

  /**
   * Moves the user's own note into the notebook of the person sharing `tagIds` with them, with those tags. The user's own
   * tags on it (`ownTagIds`, or those it has) are kept for them, in their notebook.
   */
  private async moveToOwner(user: Account, noteId: number, shared: SharedNotebook, tagIds: number[], ownTagIds?: number[]): Promise<Note> {
    const ownStore = await this.notebooks.for(user.id);
    const owner = shared.owner;
    await this.copyImages(owner.id, user.id, ownStore.noteById(noteId)?.detailsText);
    await NoteStore.transferNote(ownStore, shared.store, noteId, async (note, fromTags, toTags): Promise<TransferPlan> => {
      if (note.parentId !== undefined) throw new RequestError(400, `Take ${label(note)} out of its long note first.`);
      if (ownStore.getAll().notes.some((n) => n.parentId === note.id)) {
        throw new RequestError(400, `A long note with notes inside it can't be moved to ${owner.displayName}'s notebook.`);
      }
      await this.ready();
      const sharedOut = this.sharedOutTags(user.id, ownStore.getAll().categories);
      const sharing = (ownTagIds ?? note.tagIds).find((tagId) => sharedOut.has(tagId));
      if (sharing !== undefined) {
        const name = ownStore.getAll().categories.flatMap((c) => c.tags).find((tag) => tag.id === sharing)?.name ?? "";
        throw new RequestError(400, `Stop sharing ${label(note)} with others first: it has your tag "${name}", which you share.`);
      }
      // The owner's own tags on it from before (when it was shared with them) go back on it; the user's go into their notebook.
      const ownerTags = Sharing.tagIdsIn(shared.store.getAll().categories);
      const theirs = (toTags.get(noteId)?.tagIds ?? []).filter((tagId) => ownerTags.has(tagId) && !tagIds.includes(tagId));
      const own = ownTagIds ?? note.tagIds.filter((tagId) => !isLifetimeTag(tagId));
      const fromRows = [...fromTags.values()].filter((row) => row.noteId !== noteId);
      if (own.length > 0) fromRows.push({ noteId, tagIds: own, tagsChangedDateTime: note.tagsChangedDateTime });
      return {
        note: {
          ...note,
          createdByUserId: note.createdByUserId ?? user.id,
          tagIds: [...tagIds, ...theirs, lifetimeOf(note)],
          tagsChangedDateTime: new Date().toISOString(),
        },
        fromSharedNoteTags: fromRows.sort((a, b) => a.noteId - b.noteId),
        toSharedNoteTags: [...toTags.values()].filter((row) => row.noteId !== noteId),
        fromSummary: `Moved ${label(note)} to ${owner.displayName}'s notebook`,
        toSummary: `Added ${user.displayName}'s note ${label(note)}`,
        noteLimit: noteLimitOf(owner),
        stylusNoteLimit: stylusNoteLimitOf(noteLimitOf(owner)),
        fullMessage: `${owner.displayName}'s notebook is full, so this note can't be moved there.`,
      };
    });
    return this.noteFor(user.id, noteId);
  }

  /**
   * Moves a note away from its creator's notebook back into it: taken back by its creator ("creator", subject to their
   * limits), left with no tag shared with them ("auto"), or reached by emptying the owner's Bin ("bin"). The owner's tags
   * on it (apart from those shared with the creator) are kept in the owner's notebook, out of sight, and the creator's own
   * tags go back on it. Returns the note, as it now is in its creator's notebook.
   */
  private async takeBack(owner: User, ownerStore: NoteStore, noteId: number, why: "creator" | "auto" | "bin"): Promise<Note> {
    const found = ownerStore.noteById(noteId);
    const creatorId = found && this.homeOf(owner.id, found);
    if (!found || creatorId === undefined) throw new RequestError(409, "That note is already back in its creator's notebook.");
    const creator = this.users.byId(creatorId)!;
    const creatorStore = await this.notebooks.for(creatorId);
    await this.copyImages(creatorId, owner.id, found.detailsText);
    await NoteStore.transferNote(ownerStore, creatorStore, noteId, async (note, fromTags, toTags): Promise<TransferPlan> => {
      const hasChildren = ownerStore.getAll().notes.some((n) => n.parentId === noteId);
      if (why === "creator" && note.parentId !== undefined) throw new RequestError(400, `Take ${label(note)} out of ${owner.displayName}'s long note first.`);
      if (hasChildren) throw new RequestError(400, `Take the notes out of ${label(note)} first.`);
      await this.ready();
      const ownerCategories = ownerStore.getAll().categories;
      const withCreator = this.sharedWithUser(owner.id, creatorId, ownerCategories);
      const ownerTags = Sharing.tagIdsIn(ownerCategories);
      const creatorTags = Sharing.tagIdsIn(creatorStore.getAll().categories);
      const theirs = note.tagIds.filter((tagId) => ownerTags.has(tagId) && !withCreator.has(tagId));
      const mine = (toTags.get(noteId)?.tagIds ?? []).filter((tagId) => creatorTags.has(tagId));
      const fromRows = [...fromTags.values()].filter((row) => row.noteId !== noteId);
      const now = new Date().toISOString();
      if (theirs.length > 0) fromRows.push({ noteId, tagIds: theirs, tagsChangedDateTime: now });
      const { parentId: _parentId, ...rest } = note;
      const what = label(note);
      return {
        note: { ...rest, tagIds: [...mine, lifetimeOf(note)], tagsChangedDateTime: now },
        fromSharedNoteTags: fromRows.sort((a, b) => a.noteId - b.noteId),
        toSharedNoteTags: [...toTags.values()].filter((row) => row.noteId !== noteId),
        fromSummary: `Returned ${creator.displayName}'s note ${what} to them${why === "bin" ? ", as it was emptied from the bin" : ""}`,
        toSummary:
          why === "creator"
            ? `Took back ${what} from ${owner.displayName}`
            : why === "bin"
              ? `${what} came back to your bin from ${owner.displayName}'s notebook`
              : `${what} came back from ${owner.displayName}'s notebook`,
        ...(why === "creator" && {
          noteLimit: noteLimitOf(creator),
          stylusNoteLimit: stylusNoteLimitOf(noteLimitOf(creator)),
          fullMessage: "Your notebook is full, so you can't take this note back. Empty the Bin to make room.",
        }),
      };
    });
    return creatorStore.noteById(noteId)!;
  }

  /**
   * After the owner's tags or their shares change: tags in `strip` that are no longer shared with an away note's creator,
   * but still with others, come off it, and every note left with no tag shared with its creator goes back to them.
   * Returns the users whose notes changed.
   */
  async reconcileAway(ownerId: number, strip: readonly number[] = []): Promise<number[]> {
    await this.ready();
    const owner = this.users.byId(ownerId);
    if (!owner) return [];
    const store = await this.notebooks.for(ownerId);
    const told = new Set<number>();
    if (strip.length > 0) {
      const categories = store.getAll().categories;
      const sharedOut = this.sharedOutTags(ownerId, categories);
      const off = new Map<number, number[]>();
      for (const note of store.getAll().notes) {
        const creatorId = this.homeOf(ownerId, note);
        if (creatorId === undefined) continue;
        const withCreator = this.sharedWithUser(ownerId, creatorId, categories);
        const tags = note.tagIds.filter((tagId) => strip.includes(tagId) && sharedOut.has(tagId) && !withCreator.has(tagId));
        if (tags.length > 0) off.set(note.id, tags);
      }
      if (off.size > 0) {
        await store.takeTagsOff(off, `Took tags no longer shared with their creators off ${off.size === 1 ? "1 note" : `${off.size} notes`}`);
        told.add(ownerId);
      }
    }
    const categories = store.getAll().categories;
    for (const note of store.getAll().notes) {
      const creatorId = this.homeOf(ownerId, note);
      if (creatorId === undefined || note.tagIds.some((tagId) => this.sharedWithUser(ownerId, creatorId, categories).has(tagId))) continue;
      try {
        await this.takeBack(owner, store, note.id, "auto");
        told.add(ownerId).add(creatorId);
      } catch (error) {
        console.warn(`Couldn't return note ${note.id} to user ${creatorId}:`, error instanceof Error ? error.message : error);
      }
    }
    return [...told];
  }

  /**
   * Before the owner's Bin is emptied (or, with `days`, cleared out by the daily jobs): Bin notes away from their
   * creators' notebooks go back into their creators' Bins. Returns the users whose notes changed.
   */
  async returnAwayBinNotes(ownerId: number, days?: number): Promise<number[]> {
    const owner = this.users.byId(ownerId);
    if (!owner) return [];
    const store = await this.notebooks.for(ownerId);
    const told = new Set<number>();
    for (const note of store.awayBinNotes(days)) {
      try {
        await this.takeBack(owner, store, note.id, "bin");
        told.add(ownerId).add(note.createdByUserId!);
      } catch (error) {
        console.warn(`Couldn't return binned note ${note.id} to its creator:`, error instanceof Error ? error.message : error);
      }
    }
    return [...told];
  }

  /**
   * Undo (and Redo) of a move on the notes page: a note the user moved to someone else's notebook is taken back, and one
   * they took back goes to that notebook again, with the tags it had there that are still shared with them to edit.
   */
  private async undoMove(user: Account, noteId: number, moves: { changeId: number; userId: number }[]): Promise<void> {
    const resolved = await this.resolve(user.id, noteId).catch(() => undefined);
    if (resolved?.kind === "shared" && resolved.note.createdByUserId === user.id) {
      await this.takeBack(resolved.owner, resolved.store, noteId, "creator");
      return;
    }
    if (resolved?.kind === "own" && this.homeOf(user.id, resolved.note) === undefined) {
      const there = moves.find((move) => move.userId !== user.id);
      const copy = there && (await noteBefore(this.db, there.changeId, noteId));
      const { notebooks } = await this.sharedWith(user.id);
      const shared = there && notebooks.find((notebook) => notebook.owner.id === there.userId);
      const tagIds = copy && shared ? copy.tagIds.filter((tagId) => allows(shared.permissions.get(tagId) ?? "read", "edit")) : [];
      if (!shared || tagIds.length === 0) {
        throw new RequestError(409, "Its tags are no longer shared with you to edit, so it can't go back there. Use History instead.");
      }
      await this.moveToOwner(user, noteId, shared, tagIds);
      return;
    }
    throw new RequestError(409, "That note has moved since, so it can't be undone here. Use History instead.");
  }

  /**
   * Deletes a note: only used when a new long note is cancelled. A shared one can only be deleted
   * that way, while its details are still empty, with edit permission (nobody else can delete an owner's notes).
   */
  async deleteNote(user: Account, id: number): Promise<void> {
    const resolved = await this.resolve(user.id, id);
    if (resolved.kind === "shared") {
      this.require(resolved, "edit");
      const note = resolved.note;
      const empty = isLongForm(note) && (note.detailsText !== undefined ? note.detailsText === "" : detailsPagesOf(note).every((page) => page === ""));
      if (!empty) throw new RequestError(403, `Only ${resolved.owner.displayName} can delete their notes.`);
    }
    await resolved.store.deleteNote(id);
  }

  /** Waiting, Archive and Reinstate need edit permission on a shared note; Move to bin needs edit-and-delete. */
  async setLifetime(user: Account, id: number, raw: unknown, rawTagsChanged: unknown): Promise<Note> {
    const resolved = await this.resolve(user.id, id);
    if (resolved.kind === "own") return resolved.store.setLifetime(id, raw, rawTagsChanged);
    this.require(resolved, raw === "Bin" ? "delete" : "edit");
    return this.viewAfter(user.id, await resolved.store.setLifetime(id, raw, rawTagsChanged));
  }

  /**
   * Undo (and Redo) on the notes page: undoes changes the user made together, in whichever notebooks
   * they're in (their own, or the owner's for notes shared with them, as their permission now allows).
   * Returns the changes the undo made.
   */
  async undo(user: Account, raw: unknown): Promise<string[]> {
    const ids = (raw as { changeIds?: unknown } | undefined)?.changeIds;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 10 || !ids.every((id) => Number.isInteger(id))) {
      throw new RequestError(400, '"changeIds" must be a list of change ids.');
    }
    // Moving a note between notebooks is undone by moving it back.
    const moves = await movesIn(this.db, ids as number[]);
    if (moves.length > 0) {
      if (moves.some((move) => (move.madeBy ?? move.userId) !== user.id)) {
        throw new RequestError(409, "A note went back to someone else's notebook, so that can't be undone here. Use History instead.");
      }
      for (const noteId of new Set(moves.map((move) => move.noteId))) await this.undoMove(user, noteId, moves.filter((move) => move.noteId === noteId));
      return [];
    }
    const owners = await changeOwners(this.db, ids as number[]);
    if (owners.size !== new Set(ids).size) throw new RequestError(404, "That change is no longer in the History (it may be over 30 days old).");
    const byOwner = new Map<number, number[]>();
    for (const [id, ownerId] of owners) byOwner.set(ownerId, [...(byOwner.get(ownerId) ?? []), id]);
    const summaries: string[] = [];
    for (const [ownerId, changeIds] of byOwner) {
      if (ownerId === user.id) {
        summaries.push(await (await this.notebooks.for(user.id)).undoChanges(changeIds, user.id));
        continue;
      }
      const { notebooks } = await this.sharedWith(user.id);
      const shared = notebooks.find((notebook) => notebook.owner.id === ownerId);
      if (!shared) throw new RequestError(403, "Those notes are no longer shared with you, so the change can't be undone.");
      const check = async (notes: { now?: Note; after?: Note }[]) => {
        for (const { now, after } of notes) {
          const views = [now, after].filter((note) => note !== undefined).map((note) => this.present(note, shared));
          if (views.some((view) => !view)) throw new RequestError(403, "That note is no longer shared with you, so the change can't be undone.");
          const binned = [now, after].some((note) => note && lifetimeOf(note) === LIFETIME_BIN);
          const needed: SharePermission = binned ? "delete" : "edit";
          if (!views.every((view) => allows(view!.shared!.permission, needed))) {
            throw new RequestError(403, `${shared.owner.displayName} no longer lets you make that change, so it can't be undone.`);
          }
        }
      };
      summaries.push(await shared.store.undoChanges(changeIds, user.id, check));
    }
    return summaries;
  }

  /**
   * Dragging a note onto another tab. A note shared with the user gets their own tags for the tab (saved in their
   * notebook, at any permission): its owner's tags and its Lifetime can't change, so a tab needing that is refused.
   */
  async moveToTab(user: Account, id: number, raw: unknown): Promise<Note> {
    const resolved = await this.resolve(user.id, id);
    if (resolved.kind === "shared") {
      const owner = resolved.owner;
      const { category } = await this.sharedWith(user.id);
      await (await this.notebooks.for(user.id)).moveSharedNoteToTab(
        resolved.view,
        raw,
        category,
        await this.sharedNoteIds(user.id),
        `You can't change the tags of ${owner.displayName}'s notes.`,
        (tabName) => `Moved ${owner.displayName}'s note ${label(resolved.view)} to tab "${tabName}"`,
      );
      return this.viewAfter(user.id, resolved.note);
    }
    await this.checkOwnParent(user, (raw as { parentId?: unknown } | undefined)?.parentId);
    return resolved.store.moveToTab(id, raw, await this.sharedNoteIds(user.id));
  }

  /** A parent sent for one of the user's own notes: it can't be someone else's note (a note's parent has the same owner). */
  private async checkOwnParent(user: Account, parentId: unknown) {
    if (!Number.isInteger(parentId)) return;
    const parent = await this.resolve(user.id, parentId as number).catch(() => undefined);
    if (parent?.kind === "shared") {
      throw new RequestError(400, `Your note can't go inside ${parent.owner.displayName}'s long note: a note's parent must belong to the same person.`);
    }
  }

  /**
   * Multi-select: tags (and parents) of the user's own notes, only inside their own long notes. Notes shared with
   * them get the user's own tags, saved in the user's notebook (at any permission), and can't be given a parent.
   */
  async bulkTags(user: Account, raw: unknown): Promise<Note[]> {
    const body = raw as { noteIds?: unknown; parentId?: unknown; addTagIds?: unknown; removeTagIds?: unknown } | undefined;
    const noteIds = body?.noteIds;
    const sharedIds = Array.isArray(noteIds) ? await this.sharedNoteIds(user.id) : new Set<number>();
    const shared = Array.isArray(noteIds) ? [...new Set((noteIds as unknown[]).filter((id): id is number => sharedIds.has(id as number)))] : [];
    const store = await this.notebooks.for(user.id);
    if (shared.length === 0) {
      await this.checkOwnParent(user, body?.parentId);
      return store.bulkTags(raw);
    }
    const first = await this.resolve(user.id, shared[0]!);
    if (body?.parentId !== undefined) {
      throw new RequestError(400, `Only ${first.kind === "shared" ? first.owner.displayName : "their owner"} can move their notes into or out of long notes.`);
    }
    const list = (value: unknown, name: string): number[] => {
      if (!Array.isArray(value) || !value.every((tagId) => Number.isInteger(tagId))) throw new RequestError(400, `"${name}" must be a list of ids.`);
      return [...new Set(value as number[])];
    };
    const add = list(body?.addTagIds ?? [], "addTagIds");
    const remove = list(body?.removeTagIds ?? [], "removeTagIds");
    const problem = bulkTagsProblem(add, remove, store.getAll().categories);
    if (problem) throw new RequestError(400, problem);
    const own = (noteIds as unknown[]).filter((id) => !sharedIds.has(id as number));
    const updated = own.length > 0 ? await store.bulkTags({ ...body, noteIds: own }) : [];
    const summary =
      shared.length === 1 && first.kind === "shared"
        ? Sharing.ownTagsSummary(first.owner, first.view)
        : `Changed your tags on ${shared.length} notes shared with you`;
    await store.changeSharedNoteTags(shared, (current, categories) => withBulkTags(current, add, remove, categories), summary);
    return [...updated, ...(await Promise.all(shared.map((id) => this.noteFor(user.id, id))))];
  }

  /** The user's note order: their own notes and the shared ones they can see. */
  async setNoteOrder(user: Account, raw: unknown): Promise<{ noteOrder: number[]; note?: Note }> {
    // With a new parent for a note (edit-order mode with Show in hierarchy): only the user's own notes, inside their own.
    const parent = (raw as { parent?: { noteId?: unknown; parentId?: unknown } } | undefined)?.parent;
    if (parent && Number.isInteger(parent.noteId)) {
      const resolved = await this.resolve(user.id, parent.noteId as number);
      if (resolved.kind === "shared") {
        throw new RequestError(400, `Only ${resolved.owner.displayName} can move their notes into or out of long notes.`);
      }
      await this.checkOwnParent(user, parent.parentId);
    }
    return (await this.notebooks.for(user.id)).setNoteOrder(raw, await this.sharedNoteIds(user.id));
  }

  /**
   * The bulk Lifetime buttons. Reset New covers the user's own notes and the shared ones they may edit.
   * With `noteIds` (edit-order mode), Waiting → Archive includes shared notes the user may edit, and
   * Archived → Bin those they may edit and delete. Without them (Settings), only the user's own notes.
   * Empty Bin is only ever the user's own. Returns how many notes changed, and whose notebooks did.
   */
  async bulkLifetime(user: Account, action: "reset-new" | "archived-to-bin" | "waiting-to-archived" | "empty-bin", rawNoteIds: unknown): Promise<number> {
    const store = await this.notebooks.for(user.id);
    if (action === "empty-bin") {
      // Notes away from their creators' notebooks go back to their creators' Bins rather than being deleted.
      const returned = store.awayBinNotes().length;
      await this.returnAwayBinNotes(user.id);
      return returned + (await store.emptyBin());
    }
    const noteIds = noteIdList(rawNoteIds);
    const own =
      action === "reset-new" ? await store.resetNew(noteIds) : action === "archived-to-bin" ? await store.archivedToBin(noteIds) : await store.waitingToArchived(noteIds);
    if (action !== "reset-new" && noteIds === undefined) return own;
    const needed: SharePermission = action === "archived-to-bin" ? "delete" : "edit";
    const from = action === "reset-new" ? LIFETIME_NEW : action === "archived-to-bin" ? LIFETIME_ARCHIVED : LIFETIME_WAITING;
    let count = own;
    const { notebooks } = await this.sharedWith(user.id);
    for (const shared of notebooks) {
      const ids = shared.store
        .getAll()
        .notes.filter((note) => lifetimeOf(note) === from && (noteIds === undefined || noteIds.includes(note.id)))
        .filter((note) => {
          const view = this.present(note, shared);
          return view !== undefined && allows(view.shared!.permission, needed);
        })
        .map((note) => note.id);
      if (ids.length === 0) continue;
      count +=
        action === "reset-new"
          ? await shared.store.resetNew(ids)
          : action === "archived-to-bin"
            ? await shared.store.archivedToBin(ids)
            : await shared.store.waitingToArchived(ids);
    }
    return count;
  }

  /** PUT /api/shared-tags: the user's own order and colours for the tags shared with them (every one, once). */
  async setSharedTagLayout(userId: number, raw: unknown): Promise<Category | undefined> {
    const { category } = await this.sharedWith(userId);
    const current = category?.tags.map((tag) => tag.id) ?? [];
    const tags = (raw as { tags?: unknown } | undefined)?.tags;
    if (!Array.isArray(tags)) throw new RequestError(400, '"tags" must be a list.');
    const parsed = tags.map((item) => {
      const tag = (typeof item === "object" && item !== null ? item : {}) as { id?: unknown; hue?: unknown };
      if (!Number.isInteger(tag.id)) throw new RequestError(400, "Each tag needs its id.");
      if (tag.hue !== undefined && tag.hue !== null && !(Number.isInteger(tag.hue) && (tag.hue as number) >= 0 && (tag.hue as number) < 360)) {
        throw new RequestError(400, "A tag's colour must be a hue from 0 to 359.");
      }
      return { id: tag.id as number, hue: typeof tag.hue === "number" ? tag.hue : undefined };
    });
    if (!sameSet(parsed.map((tag) => tag.id), current) || new Set(parsed.map((tag) => tag.id)).size !== parsed.length) {
      throw new RequestError(400, "List every tag shared with you exactly once.");
    }
    await this.db.transaction(async (query) => {
      for (const [position, tag] of parsed.entries()) {
        await query("UPDATE nwsnotes.shares SET position = $3, hue = $4 WHERE tag_id = $1 AND recipient_id = $2", [tag.id, userId, position, tag.hue ?? null]);
      }
    });
    for (const [position, tag] of parsed.entries()) {
      const row = this.rows.find((r) => r.tagId === tag.id && r.recipientId === userId)!;
      row.position = position;
      if (tag.hue === undefined) delete row.hue;
      else row.hue = tag.hue;
    }
    this.sharesChanged();
    return (await this.sharedWith(userId)).category;
  }

  // --- Sharing an owner's tags --------------------------------------------------------

  /** One of the owner's own tags, or 404. */
  private async ownTag(ownerId: number, tagId: number): Promise<Tag> {
    const tag = (await this.notebooks.for(ownerId))
      .getAll()
      .categories.filter((category) => !category.system)
      .flatMap((category) => category.tags)
      .find((t) => t.id === tagId);
    if (!tag) throw new RequestError(404, `There is no tag with id ${tagId}.`);
    return tag;
  }

  /** Who one of the owner's tags is shared with. */
  async sharesOfTag(ownerId: number, tagId: number): Promise<TagShare[]> {
    await this.ready();
    await this.ownTag(ownerId, tagId);
    return this.rows
      .filter((row) => row.tagId === tagId && row.ownerId === ownerId)
      .flatMap((row) => {
        const user = this.users.byId(row.recipientId);
        return user
          ? [{ userId: user.id, displayName: user.displayName, loginName: user.loginName, permission: row.permission, ...(row.pending && { pending: true }) }]
          : [];
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  /**
   * PUT /api/tags/:id/shares: replaces who one of the owner's tags is shared with, and at what level.
   * Someone new (not linked with the owner by sharing, either way) must accept first: with `askNewPeople`,
   * their share waits (`pending`) until they do. Returns the new list, every user whose view changed (to
   * tell their pages), and the people to email to ask (those with no other share of the owner's waiting).
   */
  async setSharesOfTag(
    owner: User,
    tagId: number,
    raw: unknown,
    askNewPeople: boolean,
  ): Promise<{ shares: TagShare[]; changed: number[]; toAsk: User[] }> {
    await this.ready();
    await this.ownTag(owner.id, tagId);
    const list = (raw as { shares?: unknown } | undefined)?.shares;
    if (!Array.isArray(list)) throw new RequestError(400, '"shares" must be a list.');
    const wanted = new Map<number, SharePermission>();
    for (const item of list as unknown[]) {
      const share = (typeof item === "object" && item !== null ? item : {}) as { loginName?: unknown; permission?: unknown };
      const loginName = typeof share.loginName === "string" ? share.loginName.trim() : "";
      if (!isValidLoginName(loginName)) throw new RequestError(400, "Give the email address of the person to share with.");
      const recipient = this.users.byLoginName(loginName);
      if (!recipient) throw new RequestError(400, `There's no nwsnotes account for ${loginName}.`);
      if (recipient.id === owner.id) throw new RequestError(400, "That's your own account: you can already see your notes.");
      if (wanted.has(recipient.id)) throw new RequestError(400, `${recipient.displayName} is in the list twice.`);
      if (!SHARE_PERMISSIONS.includes(share.permission as SharePermission)) {
        throw new RequestError(400, `Choose what ${recipient.displayName} may do: ${SHARE_PERMISSIONS.join(", ")}.`);
      }
      wanted.set(recipient.id, share.permission as SharePermission);
    }

    const existing = this.rows.filter((row) => row.tagId === tagId);
    const removed = existing.filter((row) => !wanted.has(row.recipientId));
    const added: ShareRow[] = [];
    const updated: ShareRow[] = [];
    const toAsk: User[] = [];
    for (const [recipientId, permission] of wanted) {
      const row = existing.find((r) => r.recipientId === recipientId);
      if (!row) {
        const last = Math.max(-1, ...this.rows.filter((r) => r.recipientId === recipientId).map((r) => r.position));
        const pending = askNewPeople && !this.linked(owner.id, recipientId);
        // Asked once: a second tag shared while the first still waits is accepted (or not) along with it.
        const asked = this.rows.some((r) => r.pending && r.ownerId === owner.id && r.recipientId === recipientId);
        if (pending && !asked) toAsk.push(this.users.byId(recipientId)!);
        added.push({ tagId, recipientId, ownerId: owner.id, permission, position: last + 1, pending });
      } else if (row.permission !== permission) {
        updated.push({ ...row, permission });
      }
    }
    await this.db.transaction(async (query) => {
      for (const row of removed) await query("DELETE FROM nwsnotes.shares WHERE tag_id = $1 AND recipient_id = $2", [tagId, row.recipientId]);
      for (const row of updated) {
        await query("UPDATE nwsnotes.shares SET permission = $3 WHERE tag_id = $1 AND recipient_id = $2", [tagId, row.recipientId, row.permission]);
      }
      for (const row of added) {
        await query("INSERT INTO nwsnotes.shares (tag_id, recipient_id, owner_id, permission, position, pending) VALUES ($1, $2, $3, $4, $5, $6)", [
          row.tagId,
          row.recipientId,
          row.ownerId,
          row.permission,
          row.position,
          row.pending,
        ]);
      }
    });
    this.rows = [
      ...this.rows.filter((row) => row.tagId !== tagId || (wanted.has(row.recipientId) && !updated.some((u) => u.recipientId === row.recipientId))),
      ...updated,
      ...added,
    ];
    this.sharesChanged();
    // A waiting share changes nothing the recipient sees.
    const changed = [...removed, ...updated, ...added].filter((row) => !row.pending).map((row) => row.recipientId);
    return { shares: await this.sharesOfTag(owner.id, tagId), changed: [...new Set(changed)], toAsk };
  }

  // --- Asking someone new first ---------------------------------------------------------

  /** The names of the owner's tags waiting for this recipient to accept them (empty if none are). */
  async waitingTagNames(ownerId: number, recipientId: number): Promise<string[]> {
    await this.ready();
    const waiting = this.rows.filter((row) => row.pending && row.ownerId === ownerId && row.recipientId === recipientId);
    if (waiting.length === 0) return [];
    const tags = (await this.notebooks.for(ownerId)).getAll().categories.flatMap((category) => category.tags);
    return waiting.flatMap((row) => tags.find((tag) => tag.id === row.tagId)?.name ?? []);
  }

  /**
   * The recipient's answer to an owner's request: accepting puts every share of the owner's waiting for them
   * into use; turning it down removes them. Returns how many there were (0: nothing was waiting).
   */
  async answerInvite(ownerId: number, recipientId: number, accept: boolean): Promise<number> {
    await this.ready();
    const waiting = this.rows.filter((row) => row.pending && row.ownerId === ownerId && row.recipientId === recipientId);
    if (waiting.length === 0) return 0;
    await this.db.transaction(async (query) => {
      if (accept) {
        await query("UPDATE nwsnotes.shares SET pending = false WHERE owner_id = $1 AND recipient_id = $2 AND pending", [ownerId, recipientId]);
      } else {
        await query("DELETE FROM nwsnotes.shares WHERE owner_id = $1 AND recipient_id = $2 AND pending", [ownerId, recipientId]);
      }
    });
    if (accept) for (const row of waiting) row.pending = false;
    else this.rows = this.rows.filter((row) => !waiting.includes(row));
    this.sharesChanged();
    return waiting.length;
  }

  /**
   * DELETE /api/shared-tags/:id: the recipient stops seeing a tag shared with them. Only its owner can
   * share it with them again. Returns the owner and the tag's name, to tell the owner.
   */
  async leaveSharedTag(userId: number, tagId: number): Promise<{ owner: User; tagName: string }> {
    const { category } = await this.sharedWith(userId);
    const tag = category?.tags.find((t) => t.id === tagId);
    const owner = tag?.ownerId === undefined ? undefined : this.users.byId(tag.ownerId);
    if (!tag || !owner) throw new RequestError(404, `There is no tag with id ${tagId} shared with you.`);
    await this.db.query("DELETE FROM nwsnotes.shares WHERE tag_id = $1 AND recipient_id = $2", [tagId, userId]);
    this.rows = this.rows.filter((row) => !(row.tagId === tagId && row.recipientId === userId));
    this.sharesChanged();
    return { owner, tagName: tag.name };
  }

  /**
   * Ends the shares of the owner's tags that no longer exist (deleted on the category page, or gone back
   * past in the History). Returns the users whose view changed.
   */
  async pruneDeletedTags(ownerId: number): Promise<number[]> {
    await this.ready();
    const tagIds = new Set(
      (await this.notebooks.for(ownerId))
        .getAll()
        .categories.flatMap((category) => category.tags)
        .map((tag) => tag.id),
    );
    const gone = this.rows.filter((row) => row.ownerId === ownerId && !tagIds.has(row.tagId));
    if (gone.length === 0) return [];
    await this.db.transaction(async (query) => {
      for (const row of gone) await query("DELETE FROM nwsnotes.shares WHERE tag_id = $1 AND recipient_id = $2", [row.tagId, row.recipientId]);
    });
    this.rows = this.rows.filter((row) => !gone.includes(row));
    if (gone.length > 0) this.sharesChanged();
    return [...new Set(gone.map((row) => row.recipientId))];
  }

  /** GET /api/shares/people: users the user has shared a tag with, and users who have shared one with them. */
  async people(userId: number): Promise<SharePerson[]> {
    await this.ready();
    const ids = new Set(
      // Someone whose share you haven't accepted yet isn't linked with you.
      this.rows.flatMap((row) => (row.ownerId === userId ? [row.recipientId] : row.recipientId === userId && !row.pending ? [row.ownerId] : [])),
    );
    return [...ids]
      .flatMap((id) => {
        const user = this.users.byId(id);
        return user ? [{ id: user.id, displayName: user.displayName, loginName: user.loginName }] : [];
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  /** End-to-end tests only: forgets every share (the reset removes every user but the admin). */
  async resetForTests(): Promise<void> {
    await this.db.query("DELETE FROM nwsnotes.shares");
    this.rows = [];
    this.loaded = Promise.resolve();
    this.sharesChanged();
  }
}
