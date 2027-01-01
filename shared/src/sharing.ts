/* Sharing tags with other people: permissions, the "Shared with me" category and sharing requests (see Specs/sharing.md). */

import { isLifetimeTag } from "./lifetime";
import type { Category, Tag } from "./tags";

/** What a recipient may do with notes that have a tag shared with them. Each level includes the ones before it. */
export type SharePermission = "read" | "edit" | "delete";
export const SHARE_PERMISSIONS: SharePermission[] = ["read", "edit", "delete"];
export const SHARE_PERMISSION_NAMES: Record<SharePermission, string> = {
  read: "Read-only",
  edit: "Edit",
  delete: "Edit and delete",
};

/** Whether `permission` includes `needed`. */
export function allows(permission: SharePermission, needed: SharePermission): boolean {
  return SHARE_PERMISSIONS.indexOf(permission) >= SHARE_PERMISSIONS.indexOf(needed);
}

/** The higher of two permission levels. */
export function higherPermission(a: SharePermission, b: SharePermission): SharePermission {
  return allows(a, b) ? a : b;
}

/** On a note shared with the logged-in user: whose it is, and the most they may do with it (from its shared tags). */
export interface NoteShare {
  ownerId: number;
  ownerName: string;
  permission: SharePermission;
  /**
   * The logged-in user created the note, which they moved (or added) into the owner's notebook: they can change its
   * shared tags, and take it back by taking off the last one (see Specs/sharing.md, "Moving your own notes into a shared tag").
   */
  yours?: true;
}

/** The built-in "Shared with me" category, holding every tag shared with the user (only when there are any). */
export const SHARED_CATEGORY_ID = -2;
export const SHARED_CATEGORY_NAME = "Shared with me";

/** Owners' display names are shortened to this many characters (then "…") beside shared tags. */
export const OWNER_NAME_SHOWN = 10;

/** An owner's display name as shown beside their shared tags: "Christophe…" for "Christopher". */
export function shortOwnerName(name: string): string {
  return name.length > OWNER_NAME_SHOWN ? `${name.slice(0, OWNER_NAME_SHOWN)}…` : name;
}

/** A tag's name with its owner's, for a shared tag ("Shopping (Pat)"); other tags' names as they are. */
export function tagLabel(tag: Tag): string {
  return tag.ownerName === undefined ? tag.name : `${tag.name} (${shortOwnerName(tag.ownerName)})`;
}

/** A tag shared with the user, as the share dialog lists who it's shared with. */
export interface TagShare {
  userId: number;
  displayName: string;
  loginName: string;
  permission: SharePermission;
  /**
   * True while the share waits for the person to accept it: they hadn't been linked with the owner by
   * sharing (either way), so they were emailed to ask. Until they accept, they see nothing of it.
   */
  pending?: boolean;
  /** Only in the answer to PUT /api/tags/:id/shares: this save emailed them to ask. */
  asked?: boolean;
}

/** Body of PUT /api/tags/:id/shares: everyone the tag is shared with (a person by login email), replacing the list. */
export interface TagSharesRequest {
  shares: { loginName: string; permission: SharePermission }[];
}

/** GET /api/shares/people: users the logged-in user is already linked with by sharing, either way. */
export interface SharePerson {
  id: number;
  displayName: string;
  loginName: string;
}

/** Body of PUT /api/shared-tags: the recipient's own order and colours for the tags shared with them (every one, once). */
export interface SharedTagsRequest {
  tags: { id: number; hue?: number }[];
}

/**
 * A recipient's own tags on one of another user's notes shared with them (see Specs/sharing.md, "Recipients'
 * own tags on shared notes"). Kept in the recipient's notebook: the owner's note never changes. Only the
 * recipient's own tags: never tags shared with them, nor Lifetime.
 */
export interface SharedNoteTags {
  noteId: number;
  tagIds: number[];
  /** When the recipient last changed them (ISO 8601, UTC), or the time of a change made offline. */
  tagsChangedDateTime: string;
}

/**
 * A note's tags split three ways, as someone it's shared with sees them: `shared`, the tags shared with them
 * ("Shared with me"); `lifetime`, its Lifetime tag (if any); and `own`, the rest (the recipient's own tags).
 * `sharedTagIds`: the ids of every tag in "Shared with me".
 */
export function splitSharedNoteTags(tagIds: readonly number[], sharedTagIds: ReadonlySet<number>): { shared: number[]; own: number[]; lifetime?: number } {
  const lifetime = tagIds.find(isLifetimeTag);
  return {
    shared: tagIds.filter((id) => sharedTagIds.has(id)),
    own: tagIds.filter((id) => !sharedTagIds.has(id) && !isLifetimeTag(id)),
    ...(lifetime !== undefined && { lifetime }),
  };
}

/**
 * Why a change to the tags of a note that's away from its creator's notebook can't be made, or undefined if it can (see
 * Specs/sharing.md, "Which shared tags a moved note can have"). `before` and `after` are the note's tags (its Lifetime is
 * ignored); `sharedOut` holds the owner's tags shared with anyone (waiting shares included) and `withCreator` those shared
 * with the note's creator, in use, among the tags that exist after the change; `byCreator` says whether the creator is
 * making it. A tag shared with someone can only be added if it's shared with the creator too, and only the creator can
 * take off the last tag shared with them (which takes the note back: done elsewhere, not by this change).
 */
export function awayNoteTagsProblem(change: {
  before: readonly number[];
  after: readonly number[];
  sharedOut: ReadonlySet<number>;
  withCreator: ReadonlySet<number>;
  byCreator: boolean;
  creatorName: string;
  tagName: (tagId: number) => string;
}): string | undefined {
  const { before, after, sharedOut, withCreator, creatorName, tagName } = change;
  const notTheirs = after.find((id) => !before.includes(id) && !isLifetimeTag(id) && sharedOut.has(id) && !withCreator.has(id));
  if (notTheirs !== undefined) return `"${tagName(notTheirs)}" isn't shared with ${creatorName}, so it can't go on ${creatorName}'s note.`;
  const last = before.find((id) => withCreator.has(id) && !after.includes(id));
  if (!change.byCreator && last !== undefined && !after.some((id) => withCreator.has(id))) {
    return `Only ${creatorName} can remove "${tagName(last)}", as it's ${creatorName}'s note.`;
  }
  return undefined;
}

/** The ids of every tag in the user's "Shared with me" category (none if they have none). */
export function sharedTagIdsOf(categories: readonly Category[]): Set<number> {
  return new Set(categories.filter((category) => category.shared).flatMap((category) => category.tags.map((tag) => tag.id)));
}

/** The public page a sharing request's emailed link opens, to accept or turn down notes shared by someone new. */
export const SHARE_INVITE_PATH = "/share-invite";

/** What a working sharing-request link is for (POST /api/share-invite/check). */
export interface ShareInviteLink {
  /** Who is sharing, and the email they log in with. */
  ownerName: string;
  ownerLoginName: string;
  /** The names of their tags waiting to be shared with the person the link is for. */
  tagNames: string[];
}

/** A sharing-request link that has already been answered, or whose sharing the owner has since stopped. */
export const SHARE_INVITE_NOT_WORKING = "This sharing request has already been answered, or is no longer waiting.";
