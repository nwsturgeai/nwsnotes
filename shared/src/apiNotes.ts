import { DETAILS_TEXT_MAX_LENGTH, TITLE_MAX_LENGTH } from "./notes";
import { LIFETIME_CATEGORY_ID } from "./lifetime";
import { SHARED_CATEGORY_ID } from "./sharing";
import type { Category } from "./tags";

/**
 * Adding notes from other apps (see Specs/api.md): a person makes an API token in Settings, and their own
 * programs (an Outlook macro, a script, an Office add-in) send notes to POST /api/ingest with it.
 */

/** Where other apps send notes. */
export const API_INGEST_PATH = "/api/ingest";

/** Every token starts with this, so it's easy to spot (and for secret scanners to find). */
export const API_TOKEN_PREFIX = "nws_";

/** The most tokens one person can have at once. */
export const API_TOKENS_MAX = 10;

/** The longest name a token can be given. */
export const API_TOKEN_NAME_MAX_LENGTH = 60;

/** The longest `clientId` an app can send (it's stored shortened, so it can be longer than the app's own). */
export const API_CLIENT_ID_MAX_LENGTH = 500;

/** At most this many notes a minute with one token. */
export const API_NOTES_PER_MINUTE = 60;

/** A token as Settings lists it: never the token itself, which is shown only once, when it's made. */
export interface ApiTokenSummary {
  id: string;
  name: string;
  /** The token's last 4 characters, to tell tokens apart. */
  hint: string;
  createdDateTime: string;
  /** When it last added a note (to the nearest hour or so). Missing: never. */
  lastUsedDateTime?: string;
}

/** Body of POST /api/me/api-tokens. */
export interface CreateApiTokenRequest {
  name: string;
}

/** What POST /api/me/api-tokens answers: the new token (the only time it's ever shown) and its summary. */
export interface CreatedApiToken {
  token: string;
  summary: ApiTokenSummary;
}

/** Body of POST /api/ingest, as checked by readIngestRequest. */
export interface IngestRequest {
  /** The note's title. Missing or empty: the first line of the details. */
  title?: string;
  /** Typed details: given and not empty, the note is a long note. */
  details?: string;
  /** True: a long note even with no details. */
  long?: boolean;
  /** A tab's name or spoken name: the note gets the tab's tags (and its parent note), as a texted note does. */
  tab?: string;
  /** Tags' names, each either "Tag" or "Category: Tag" (needed when two categories have a tag of that name). */
  tags?: string[];
  /** When it's due: an ISO 8601 date and time with a time zone, or words such as "tomorrow 3pm". */
  due?: string;
  /** Any text that's the same each time the same note is sent: sent again, it adds nothing. */
  clientId?: string;
  /** True: the person's devices with reminders on get a notification saying it was saved. */
  notify?: boolean;
}

/** What POST /api/ingest answers: 201 when it added the note, 200 when the clientId had already added it. */
export interface IngestResponse {
  id: number;
  title: string;
  long: boolean;
  /** The tab it was put in. Missing: no tab was asked for. */
  tab?: string;
  /** Its tags' names (as "Category: Tag"), Lifetime and shared tags left out. */
  tags: string[];
  dueDateTime?: string;
  /** The title or the details were too long and have been cut short. */
  cut: boolean;
  /** False: the clientId had already added this note, so nothing new was added. */
  created: boolean;
}

/** What GET /api/ingest answers: a check that a token works, and the names it can use. */
export interface IngestInfo {
  /** The token's name, as given in Settings. */
  token: string;
  /** Whose notebook the notes go to. */
  displayName: string;
  /** The tabs' names, for "tab". */
  tabs: string[];
  /** The tags' names, as "Category: Tag", for "tags". */
  tags: string[];
}

/** A request's fields, checked and tidied: the title and details cut to fit, line ends made "\n". */
export interface ReadIngest {
  title: string;
  /** Undefined: a regular note. */
  details?: string;
  tab?: string;
  tags: string[];
  due?: string;
  clientId?: string;
  notify: boolean;
  cut: boolean;
}

/** Cuts text to at most `max` characters, at the last space if there's one in the second half, with "…". */
function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = text.slice(0, max - 1);
  const space = room.lastIndexOf(" ");
  return `${(space > max / 2 ? room.slice(0, space) : room).trimEnd()}…`;
}

/** Checks POST /api/ingest's body. Titles and details that are too long are cut short, not refused. */
export function readIngestRequest(body: unknown): { ok: true; value: ReadIngest } | { ok: false; error: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, error: 'Send a JSON object, e.g. {"title": "Buy milk"}, with the header "Content-Type: application/json".' };
  }
  const raw = body as Record<string, unknown>;
  const known = new Set(["title", "details", "long", "tab", "tags", "due", "clientId", "notify"]);
  const unknown = Object.keys(raw).filter((key) => !known.has(key));
  if (unknown.length > 0) return { ok: false, error: `Unknown field "${unknown[0]}". The fields are: ${[...known].join(", ")}.` };

  for (const key of ["title", "details", "tab", "due", "clientId"] as const) {
    if (raw[key] !== undefined && raw[key] !== null && typeof raw[key] !== "string") return { ok: false, error: `"${key}" must be text.` };
  }
  for (const key of ["long", "notify"] as const) {
    if (raw[key] !== undefined && raw[key] !== null && typeof raw[key] !== "boolean") return { ok: false, error: `"${key}" must be true or false.` };
  }
  const text = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string) : "");

  // Windows sends line ends as "\r\n"; notes use "\n". Control characters other than tabs become spaces.
  const rawDetails = text("details")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
    .replace(/^\s*\n/, "")
    .trimEnd();
  let cut = false;
  let details: string | undefined;
  if (rawDetails !== "" || raw.long === true) {
    details = rawDetails;
    if (details.length > DETAILS_TEXT_MAX_LENGTH) {
      details = details.slice(0, DETAILS_TEXT_MAX_LENGTH);
      cut = true;
    }
  }

  let title = text("title").replace(/\s+/g, " ").trim();
  if (title === "") title = rawDetails.split("\n").find((line) => line.trim() !== "")?.replace(/\s+/g, " ").trim() ?? "";
  if (title === "") return { ok: false, error: 'A note needs a "title" (or "details" to take one from).' };
  if (title.length > TITLE_MAX_LENGTH) {
    title = cutAtWord(title, TITLE_MAX_LENGTH);
    cut = true;
  }

  let tags: string[] = [];
  if (raw.tags !== undefined && raw.tags !== null) {
    const list = typeof raw.tags === "string" ? [raw.tags] : raw.tags;
    if (!Array.isArray(list) || list.some((tag) => typeof tag !== "string")) return { ok: false, error: '"tags" must be a list of tag names.' };
    tags = (list as string[]).map((tag) => tag.trim()).filter((tag) => tag !== "");
  }

  const clientId = text("clientId");
  if (clientId.length > API_CLIENT_ID_MAX_LENGTH) {
    return { ok: false, error: `"clientId" is ${clientId.length} characters long; the maximum is ${API_CLIENT_ID_MAX_LENGTH}.` };
  }

  const tab = text("tab").trim();
  const due = text("due").trim();
  return {
    ok: true,
    value: {
      title,
      ...(details !== undefined && { details }),
      ...(tab !== "" && { tab }),
      tags,
      ...(due !== "" && { due }),
      ...(clientId !== "" && { clientId }),
      notify: raw.notify === true,
      cut,
    },
  };
}

/** Checks a new token's name: trimmed, 1 to API_TOKEN_NAME_MAX_LENGTH characters. */
export function readApiTokenName(raw: unknown): { ok: true; name: string } | { ok: false; error: string } {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (name === "") return { ok: false, error: "Give the token a name, e.g. the app that will use it." };
  if (name.length > API_TOKEN_NAME_MAX_LENGTH) {
    return { ok: false, error: `The name is ${name.length} characters long; the maximum is ${API_TOKEN_NAME_MAX_LENGTH}.` };
  }
  return { ok: true, name };
}

/** The categories whose tags an app can name: the person's own, not Lifetime or "Shared with me". */
function ownCategories(categories: Category[]): Category[] {
  return categories.filter((category) => category.id !== LIFETIME_CATEGORY_ID && category.id !== SHARED_CATEGORY_ID && !category.system && !category.shared);
}

const same = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

/** Every tag an app can name, as "Category: Tag". */
export function apiTagNames(categories: Category[]): string[] {
  return ownCategories(categories).flatMap((category) => category.tags.map((tag) => `${category.name}: ${tag.name}`));
}

/**
 * Finds the tags named, by name (ignoring case), or as "Category: Tag". Returns their ids, or an error
 * naming the first that's unknown or could be more than one tag.
 */
export function resolveTagNames(names: string[], categories: Category[]): { ok: true; tagIds: number[] } | { ok: false; error: string } {
  const own = ownCategories(categories);
  const tagIds: number[] = [];
  for (const name of names) {
    const colon = name.indexOf(":");
    const inCategory = colon > 0 ? own.find((category) => same(category.name, name.slice(0, colon))) : undefined;
    const matches = inCategory
      ? inCategory.tags.filter((tag) => same(tag.name, name.slice(colon + 1)))
      : own.flatMap((category) => category.tags.filter((tag) => same(tag.name, name)));
    if (matches.length === 0) return { ok: false, error: `No tag called "${name}".` };
    if (matches.length > 1) return { ok: false, error: `Several categories have a tag called "${name}": say which, e.g. "Category: ${name}".` };
    if (!tagIds.includes(matches[0]!.id)) tagIds.push(matches[0]!.id);
  }
  return { ok: true, tagIds };
}

/**
 * The tag ids a note gets from its tab's tags and the tags named: a named tag replaces the tab's tag in
 * a category that allows only one.
 */
export function mergeTagIds(tabTagIds: number[], namedTagIds: number[], categories: Category[]): number[] {
  const categoryOf = (id: number) => categories.find((category) => category.tags.some((tag) => tag.id === id));
  const replaced = tabTagIds.filter((id) => {
    const category = categoryOf(id);
    return !(category && !category.multiSelect && namedTagIds.some((named) => categoryOf(named) === category));
  });
  return [...new Set([...replaced, ...namedTagIds])];
}

/** The tag names a note's tag ids stand for, as "Category: Tag" (its Lifetime and shared tags left out). */
export function tagNamesOf(tagIds: number[], categories: Category[]): string[] {
  return ownCategories(categories).flatMap((category) => category.tags.filter((tag) => tagIds.includes(tag.id)).map((tag) => `${category.name}: ${tag.name}`));
}
