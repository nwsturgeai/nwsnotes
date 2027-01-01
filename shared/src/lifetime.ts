/* The built-in Lifetime category, custom Active states, and how long notes stay New or in the Bin (see Specs/lifetime.md). */

import type { Note } from "./notes";
import type { Category, Tag } from "./tags";
import { type Check, sameName, validateName } from "./validation";

/*
 * The built-in Lifetime category. It isn't stored; the server adds it to the categories it sends.
 * Negative ids can never clash with user categories and tags, whose ids start at 1.
 */
export const LIFETIME_CATEGORY_ID = -1;
export const LIFETIME_NEW = -1;
export const LIFETIME_ACTIVE = -2;
export const LIFETIME_ARCHIVED = -3;
export const LIFETIME_BIN = -4;
/** Added after the others, so its id can't follow the listed order (ids are stored on notes). */
export const LIFETIME_WAITING = -5;
export const LIFETIME_NAME = "Lifetime";

export const LIFETIME_CATEGORY: Category = {
  id: LIFETIME_CATEGORY_ID,
  name: LIFETIME_NAME,
  multiSelect: false,
  system: true,
  tags: [
    { id: LIFETIME_NEW, name: "New" },
    { id: LIFETIME_ACTIVE, name: "Active" },
    { id: LIFETIME_WAITING, name: "Waiting" },
    { id: LIFETIME_ARCHIVED, name: "Archived" },
    { id: LIFETIME_BIN, name: "Bin" },
  ],
};

/** The Lifetime values the note buttons can set (a note only becomes New by being created). */
export type LifetimeChange = "Active" | "Waiting" | "Archived" | "Bin";
export const LIFETIME_CHANGES: Record<LifetimeChange, number> = {
  Active: LIFETIME_ACTIVE,
  Waiting: LIFETIME_WAITING,
  Archived: LIFETIME_ARCHIVED,
  Bin: LIFETIME_BIN,
};

/**
 * The ids reserved for a Personal notebook's own custom Active states (see Specs/lifetime.md, "Custom Active states"):
 * Lifetime tags that behave exactly like Active. At most LIFETIME_STATES_MAX, each with one of these ids.
 */
export const LIFETIME_CUSTOM_IDS: readonly number[] = [-6, -7, -8, -9, -10];
export const LIFETIME_STATES_MAX = LIFETIME_CUSTOM_IDS.length;

/** Body of PUT /api/lifetime-states: every custom Active state, in order. A state without an id is new. */
export interface LifetimeStatesRequest {
  states: { id?: number; name: string; hue?: number }[];
}

/** Whether `id` is one of the ids reserved for custom Active states (whether or not the notebook has that state). */
export function isCustomLifetime(id: number): boolean {
  return LIFETIME_CUSTOM_IDS.includes(id);
}

/** Every Lifetime tag id: the built-in ones and the reserved custom ones. */
export function isLifetimeTag(id: number): boolean {
  return isCustomLifetime(id) || LIFETIME_CATEGORY.tags.some((tag) => tag.id === id);
}

/** Whether a Lifetime behaves as Active: Active itself, or a custom Active state. */
export function isActiveLifetime(id: number): boolean {
  return id === LIFETIME_ACTIVE || isCustomLifetime(id);
}

/** Whether a Lifetime is live (not Archived or Bin): New, Active (or a custom Active state) or Waiting. */
export function isLiveLifetime(id: number): boolean {
  return id === LIFETIME_NEW || id === LIFETIME_WAITING || isActiveLifetime(id);
}

/** A Lifetime as another notebook or person sees it: a custom Active state is only its notebook's own, so it's Active. */
export function portableLifetime(id: number): number {
  return isCustomLifetime(id) ? LIFETIME_ACTIVE : id;
}

/** Tag ids with a custom Active state replaced by Active (for a note going to, or seen from, another notebook). */
export function withPortableLifetime(tagIds: readonly number[]): number[] {
  return tagIds.some(isCustomLifetime) ? tagIds.map(portableLifetime) : [...tagIds];
}

/** The Lifetime category with a notebook's custom Active states: New, Active, the custom states, Waiting, Archived, Bin. */
export function lifetimeCategoryWith(states: readonly Tag[]): Category {
  if (states.length === 0) return LIFETIME_CATEGORY;
  const [newTag, active, ...rest] = LIFETIME_CATEGORY.tags;
  return { ...LIFETIME_CATEGORY, tags: [newTag!, active!, ...states, ...rest] };
}

/** A notebook's custom Active states, from its Lifetime category in `categories` (none if it has none). */
export function lifetimeStatesOf(categories: readonly Category[]): Tag[] {
  return categories.find((category) => category.id === LIFETIME_CATEGORY_ID)?.tags.filter((tag) => isCustomLifetime(tag.id)) ?? [];
}

/**
 * Whether Lifetime `lifetime` is one of a filter's Lifetime tags `ids`. Active stands for every kind of Active, so a
 * note in a custom Active state matches a filter that ticks (or crosses) Active, as well as one naming its own state.
 */
export function lifetimeIn(ids: readonly number[], lifetime: number): boolean {
  return ids.includes(lifetime) || (isCustomLifetime(lifetime) && ids.includes(LIFETIME_ACTIVE));
}

/** Whether a note with Lifetime `current` can be given a custom Active state (or Active) by editing: only New, Active or a custom state. */
export function takesLifetimeChoice(current: number): boolean {
  return current === LIFETIME_NEW || isActiveLifetime(current);
}

/** Why `raw` can't be chosen as a note's Lifetime by editing (undefined if it can): it must be Active or one of `states`. */
export function lifetimeChoiceProblem(raw: unknown, states: readonly Tag[]): string | undefined {
  if (raw === LIFETIME_ACTIVE || states.some((state) => state.id === raw)) return undefined;
  return `"lifetime" must be Active (${LIFETIME_ACTIVE}) or one of your custom Active states.`;
}

/**
 * Checks a new list of custom Active states against the notebook's current ones. New states get the lowest free
 * reserved ids. Names are trimmed, and can't clash with each other or with the built-in Lifetime tags.
 */
export function validateLifetimeStates(raw: unknown, existing: readonly Tag[]): Check<Tag[]> {
  const input = (typeof raw === "object" && raw !== null ? (raw as { states?: unknown }).states : undefined) as unknown;
  if (!Array.isArray(input)) return { ok: false, error: '"states" must be a list of states.' };
  if (input.length > LIFETIME_STATES_MAX) {
    return { ok: false, error: `You can have at most ${LIFETIME_STATES_MAX} custom Active states.` };
  }
  const kept: { id?: number; name: string; hue?: number }[] = [];
  for (const rawState of input as unknown[]) {
    const state = (typeof rawState === "object" && rawState !== null ? rawState : {}) as { id?: unknown; name?: unknown; hue?: unknown };
    if (state.hue !== undefined && state.hue !== null && !(Number.isInteger(state.hue) && (state.hue as number) >= 0 && (state.hue as number) < 360)) {
      return { ok: false, error: "A state's colour must be a hue from 0 to 359." };
    }
    const hue = typeof state.hue === "number" ? { hue: state.hue } : {};
    if (state.id !== undefined) {
      const current = existing.find((tag) => tag.id === state.id);
      if (!current) return { ok: false, error: `State ${String(state.id)} doesn't exist. It may have been deleted on another page.` };
      if (kept.some((other) => other.id === current.id)) return { ok: false, error: `The state "${current.name}" appears twice.` };
      const name = validateName(state.name, `The new name for "${current.name}"`);
      if (!name.ok) return name;
      kept.push({ id: current.id, name: name.value, ...hue });
    } else {
      const name = validateName(state.name, "A state's name");
      if (!name.ok) return name;
      kept.push({ name: name.value, ...hue });
    }
  }
  for (const [index, state] of kept.entries()) {
    const builtIn = LIFETIME_CATEGORY.tags.find((tag) => sameName(tag.name, state.name));
    if (builtIn) return { ok: false, error: `"${builtIn.name}" is a built-in Lifetime; choose another name.` };
    if (sameName(state.name, LIFETIME_NAME)) return { ok: false, error: `A state can't be called "${LIFETIME_NAME}".` };
    if (kept.slice(0, index).some((earlier) => sameName(earlier.name, state.name))) {
      return { ok: false, error: `There is more than one state called "${state.name}".` };
    }
  }
  const used = new Set(kept.flatMap((state) => (state.id === undefined ? [] : [state.id])));
  const free = LIFETIME_CUSTOM_IDS.filter((id) => !used.has(id));
  return { ok: true, value: kept.map((state) => ({ ...state, id: state.id ?? free.shift()! })) };
}

/** A note's Lifetime tag id. Every note has exactly one; Active is assumed if it's missing. */
export function lifetimeOf(note: Pick<Note, "tagIds">): number {
  return note.tagIds.find(isLifetimeTag) ?? LIFETIME_ACTIVE;
}

/** How many days notes stay in the Bin before they're deleted: each user's setting, from 1 to 90, 30 until they change it. */
export const BIN_DAYS_DEFAULT = 30;
export const BIN_DAYS_MIN = 1;
export const BIN_DAYS_MAX = 90;

/** A number of days for notes to stay in the Bin, if `raw` is valid (a whole number from BIN_DAYS_MIN to BIN_DAYS_MAX). */
export function validBinDays(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= BIN_DAYS_MIN && raw <= BIN_DAYS_MAX ? raw : undefined;
}

export const BIN_DAYS_RULE = `The number of days must be a whole number from ${BIN_DAYS_MIN} to ${BIN_DAYS_MAX}.`;

/**
 * `note` (as it's about to be saved) with its `binnedDateTime` brought up to date, given how it was before
 * (`before`, missing for a new note or one that comes back): a note that stays in the Bin keeps its time,
 * one that has just gone in (or comes back in it, e.g. from the History) gets `now`, and any other loses
 * it. Returns `note` itself when nothing changes.
 */
export function withBinnedTime(note: Note, before: Note | undefined, now: string): Note {
  if (lifetimeOf(note) !== LIFETIME_BIN) {
    if (note.binnedDateTime === undefined) return note;
    const { binnedDateTime: _binned, ...rest } = note;
    return rest;
  }
  const kept = before && lifetimeOf(before) === LIFETIME_BIN ? before.binnedDateTime : undefined;
  const binned = kept ?? now;
  return note.binnedDateTime === binned ? note : { ...note, binnedDateTime: binned };
}

/** How many days notes stay New before they become Active: each user's setting, from 1 to 30, 7 until they change it. */
export const NEW_DAYS_DEFAULT = 7;
export const NEW_DAYS_MIN = 1;
export const NEW_DAYS_MAX = 30;

/** A number of days for notes to stay New, if `raw` is valid (a whole number from NEW_DAYS_MIN to NEW_DAYS_MAX). */
export function validNewDays(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= NEW_DAYS_MIN && raw <= NEW_DAYS_MAX ? raw : undefined;
}

export const NEW_DAYS_RULE = `The number of days must be a whole number from ${NEW_DAYS_MIN} to ${NEW_DAYS_MAX}.`;

/**
 * Whether a New note has been New for `days` days or more by `now`. A note is only ever New from when it's
 * created (nothing else makes a note New), so that's counted from its created time.
 */
export function newExpired(note: Note, days: number, now: Date): boolean {
  if (lifetimeOf(note) !== LIFETIME_NEW) return false;
  const created = Date.parse(note.createdDateTime);
  return !Number.isNaN(created) && now.getTime() - created >= days * 24 * 60 * 60 * 1000;
}

/** Whether a Bin note has been in the Bin for `days` days or more by `now`. A note without its time isn't due yet. */
export function binExpired(note: Note, days: number, now: Date): boolean {
  if (lifetimeOf(note) !== LIFETIME_BIN || note.binnedDateTime === undefined) return false;
  const binned = Date.parse(note.binnedDateTime);
  return !Number.isNaN(binned) && now.getTime() - binned >= days * 24 * 60 * 60 * 1000;
}

/** Body of PUT /api/notes/:id/lifetime. tagsChangedDateTime: when it was changed offline (used if valid and not in the future). */
export interface LifetimeRequest {
  lifetime: LifetimeChange;
  tagsChangedDateTime?: string;
}
