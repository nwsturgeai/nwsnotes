/* Tags and the categories they're in, and changing the tags on notes. */

import { isLifetimeTag, LIFETIME_NAME } from "./lifetime";
import { SHARED_CATEGORY_NAME, type SharePermission } from "./sharing";
import { type Check, sameName, validateName } from "./validation";

/** A tag within a category. */
export interface Tag {
  /** Unique across all categories, assigned by the server, starting at 1. */
  id: number;
  name: string;
  /** The tag's colour, as a hue in whole degrees (0-359); notes with the tag are tinted with it. */
  hue?: number;
  /** Only in "Shared with me": the owner's display name (in full), and what the user may do with its notes. */
  ownerName?: string;
  ownerId?: number;
  permission?: SharePermission;
  /**
   * Only on the user's own tags that they've shared, as the server sends them (never stored): the most
   * any of the people it's shared with may do. Shown as icons on the tag's pills on notes.
   */
  sharedOut?: SharePermission;
  /**
   * Only on the user's own tags, as the server sends them (never stored): true while one of its shares is
   * waiting for the person to accept it. Shown as an hourglass in Settings, in place of the sharing icon.
   */
  sharePending?: boolean;
}

/** A group of tags. Tags can be added and renamed, but not deleted. */
export interface Category {
  /** Unique id assigned by the server, starting at 1. */
  id: number;
  name: string;
  /** True: a note can have several tags from this category. False: at most one. */
  multiSelect: boolean;
  /** In the category's tag order: the order set with the arrows on the category page. */
  tags: Tag[];
  /** True for the built-in Lifetime category, which can't be edited and has no new-note dropdown. */
  system?: boolean;
  /** True for the built-in "Shared with me" category: only its tags' order and colours can be changed, by the user. */
  shared?: boolean;
}

/**
 * Body of PUT /api/notes/bulk-tags: tags to add to and remove from every listed note (multi-select), and
 * optionally a new parent for them all: a long note's id, or null to take them out of their parents.
 * Left out, each note keeps its own parent.
 */
export interface BulkTagsRequest {
  noteIds: number[];
  addTagIds: number[];
  removeTagIds: number[];
  parentId?: number | null;
  /**
   * Active or one of the notebook's custom Active states: given to each of the notebook's own selected notes that
   * is New, Active or in a custom Active state (others keep their Lifetime). Left out, every Lifetime stays.
   */
  lifetime?: number;
}

/** Whether two notes' tag lists hold the same tags, in any order. */
export function sameTags(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/**
 * Why a multi-select tag change can't be made, or undefined if it can: `add` and `remove` must be tags of the
 * user's own `categories` (not Lifetime, not "Shared with me"), none in both, and at most one added from each
 * single-select category.
 */
export function bulkTagsProblem(add: readonly number[], remove: readonly number[], categories: readonly Category[]): string | undefined {
  const own = categories.filter((category) => !category.system && !category.shared);
  const unknown = [...add, ...remove].find((id) => !own.some((category) => category.tags.some((tag) => tag.id === id)));
  if (unknown !== undefined) return `Tag ${unknown} doesn't exist or can't be changed this way.`;
  if (add.some((id) => remove.includes(id))) return "A tag can't be both added and removed.";
  const single = own.find((category) => !category.multiSelect && add.filter((id) => category.tags.some((tag) => tag.id === id)).length > 1);
  return single ? `Only one tag can be chosen from "${single.name}".` : undefined;
}

/**
 * A note's tags after a multi-select change (already checked by `bulkTagsProblem`): `remove` taken off, then
 * each of `add` put on, an added tag of a single-select category replacing that category's other tags. A
 * Lifetime tag, if there is one, stays last.
 */
export function withBulkTags(tagIds: readonly number[], add: readonly number[], remove: readonly number[], categories: readonly Category[]): number[] {
  let result = tagIds.filter((id) => !remove.includes(id));
  for (const tagId of add) {
    const category = categories.find((c) => c.tags.some((t) => t.id === tagId));
    if (category && !category.multiSelect) result = result.filter((id) => id === tagId || !category.tags.some((t) => t.id === id));
    if (!result.includes(tagId)) result.push(tagId);
  }
  const lifetime = result.find(isLifetimeTag);
  return lifetime === undefined ? result : [...result.filter((id) => id !== lifetime), lifetime];
}

/** Body of POST /api/categories and PUT /api/categories/:id. Tags without an id are new. */
export interface CategoryRequest {
  name: string;
  multiSelect: boolean;
  tags: { id?: number; name: string; hue?: number }[];
}

/** The most categories (not counting the built-in one), tags in a category, and tabs (not counting "All") a user can have. */
export const CATEGORIES_MAX = 20;
export const TAGS_PER_CATEGORY_MAX = 40;

/**
 * Checks a category being added (`existing` undefined) or edited, against all current categories.
 * Returns the cleaned request: names trimmed and empty new tag rows dropped.
 */
export function validateCategory(
  raw: unknown,
  categories: Category[],
  existing?: Category,
): { ok: true; category: CategoryRequest } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "The category is missing." };
  }
  if (!existing && categories.filter((category) => !category.system).length >= CATEGORIES_MAX) {
    return { ok: false, error: `You can have at most ${CATEGORIES_MAX} categories.` };
  }
  const input = raw as Partial<Record<keyof CategoryRequest, unknown>>;

  const name = validateName(input.name, "The category name");
  if (!name.ok) return name;
  for (const builtIn of [LIFETIME_NAME, SHARED_CATEGORY_NAME]) {
    if (sameName(name.value, builtIn)) return { ok: false, error: `The name "${builtIn}" is used by a built-in category.` };
  }
  const clash = categories.find((other) => other.id !== existing?.id && sameName(other.name, name.value));
  if (clash) {
    return { ok: false, error: `There is already a category called "${clash.name}".` };
  }

  if (typeof input.multiSelect !== "boolean") {
    return { ok: false, error: "Multi-select must be true or false." };
  }

  if (!Array.isArray(input.tags)) {
    return { ok: false, error: "The category's tags are missing." };
  }
  const tags: CategoryRequest["tags"] = [];
  for (const rawTag of input.tags as unknown[]) {
    const tag = (typeof rawTag === "object" && rawTag !== null ? rawTag : {}) as { id?: unknown; name?: unknown; hue?: unknown };
    if (tag.hue !== undefined && tag.hue !== null && !(Number.isInteger(tag.hue) && (tag.hue as number) >= 0 && (tag.hue as number) < 360)) {
      return { ok: false, error: "A tag's colour must be a hue from 0 to 359." };
    }
    const hue = typeof tag.hue === "number" ? { hue: tag.hue } : {};
    if (tag.id === undefined) {
      // A new tag row left empty is ignored.
      if (typeof tag.name === "string" && tag.name.trim() === "") continue;
      const tagName = validateName(tag.name, "A tag name");
      if (!tagName.ok) return tagName;
      tags.push({ name: tagName.value, ...hue });
    } else {
      const current = existing?.tags.find((t) => t.id === tag.id);
      if (!current) {
        return { ok: false, error: `Tag ${String(tag.id)} isn't in this category.` };
      }
      if (tags.some((t) => t.id === current.id)) {
        return { ok: false, error: `The tag "${current.name}" appears twice.` };
      }
      const tagName = validateName(tag.name, `The new name for "${current.name}"`);
      if (!tagName.ok) {
        return typeof tag.name === "string" && tag.name.trim() === ""
          ? { ok: false, error: `The tag "${current.name}" can't be given an empty name; use its bin button to delete it.` }
          : tagName;
      }
      tags.push({ id: current.id, name: tagName.value, ...hue });
    }
  }
  // Existing tags left out are deleted (the server removes them from notes and tabs).
  for (const [index, tag] of tags.entries()) {
    if (tags.slice(0, index).some((earlier) => sameName(earlier.name, tag.name))) {
      return { ok: false, error: `There is more than one tag called "${tag.name}".` };
    }
    // An unset dropdown shows the category name, so a tag with that name would look the same.
    if (sameName(tag.name, name.value)) {
      return {
        ok: false,
        error: `The tag "${tag.name}" has the same name as the category. Rename the tag or the category.`,
      };
    }
  }
  if (tags.length === 0) {
    return { ok: false, error: "A category needs at least one tag." };
  }
  if (tags.length > TAGS_PER_CATEGORY_MAX) {
    return { ok: false, error: `A category can have at most ${TAGS_PER_CATEGORY_MAX} tags; this one has ${tags.length}.` };
  }

  return { ok: true, category: { name: name.value, multiSelect: input.multiSelect, tags } };
}

/** Checks a new note's tag ids: each must exist, with at most one from each single-select category. */
export function validateTagIds(raw: unknown, categories: Category[]): Check<number[]> {
  if (raw === undefined) return { ok: true, value: [] };
  if (!Array.isArray(raw) || !raw.every((id) => Number.isInteger(id))) {
    return { ok: false, error: "The note's tags must be a list of tag ids." };
  }
  const tagIds = raw as number[];
  for (const [index, id] of tagIds.entries()) {
    if (tagIds.indexOf(id) !== index) {
      return { ok: false, error: `Tag ${id} appears twice.` };
    }
    if (!categories.some((category) => category.tags.some((tag) => tag.id === id))) {
      return { ok: false, error: `Tag ${id} doesn't exist.` };
    }
  }
  for (const category of categories) {
    const chosen = category.tags.filter((tag) => tagIds.includes(tag.id));
    if (!category.multiSelect && chosen.length > 1) {
      return { ok: false, error: `Only one tag can be chosen from "${category.name}".` };
    }
  }
  return { ok: true, value: tagIds };
}
