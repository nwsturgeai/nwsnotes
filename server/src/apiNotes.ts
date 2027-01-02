import { createHash } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import {
  API_INGEST_PATH,
  API_NOTES_PER_MINUTE,
  apiTagNames,
  isFilterTab,
  isLongForm,
  matchSpokenTab,
  mergeTagIds,
  readIngestRequest,
  readSpokenDue,
  resolveTagNames,
  tagNamesOf,
  validateNoteDetails,
  type IngestInfo,
  type IngestResponse,
  type Tab,
} from "@nwsnotes/shared";
import { requireSession, userOf } from "./auth.js";
import { actingUser } from "./context.js";
import { tabParentFor, tabTagIds } from "./dictation.js";
import { RequestError } from "./errors.js";
import type { LiveUpdates } from "./live.js";
import type { Notebooks } from "./notebooks.js";
import type { PushReminders } from "./push.js";
import type { Sharing } from "./sharing.js";
import { apiTokenSummary, isGuest, type StoredApiToken, type User } from "./users.js";

const MINUTE_MS = 60 * 1000;

/** An ISO 8601 date and time with a time zone ("Z" or "+01:00"), which needs no reading as words. */
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i;

/**
 * Lets pages on other sites (an Outlook add-in, say) send notes: the token is the only proof of who's
 * sending, never a cookie, so any site may ask. The answers to OPTIONS (the browser's check first) are
 * kept for a day.
 */
function allowOtherSites(req: Request, res: Response, next: NextFunction): void {
  res.set({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    // helmet says "same-origin"; a page elsewhere reading the answer needs this.
    "Cross-Origin-Resource-Policy": "cross-origin",
    "Cache-Control": "no-store",
  });
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
}

/** The line in the server's log for each request (never the note itself). */
function logApi(token: StoredApiToken | undefined, user: User | undefined, outcome: string): void {
  console.log(`API${token ? ` token ${token.id}` : ""}${user ? ` (user ${user.id})` : ""}: ${outcome}`);
}

/**
 * Adding notes from other apps (see Specs/api.md). A person makes tokens in Settings; their apps send
 * notes to POST /api/ingest with one, from anywhere (a macro, a script, or a page on another site).
 */
export class ApiNotes {
  /** Each token's notes' times in the last minute. Memory only. */
  private readonly recent = new Map<string, number[]>();

  constructor(
    private readonly notebooks: Notebooks,
    private readonly sharing: Sharing,
    private readonly live: LiveUpdates,
    private readonly push: PushReminders,
    private readonly sessionSecret: string,
    private readonly testMode: boolean,
  ) {}

  /**
   * The ingest routes (with their own JSON reading, so even a body that isn't JSON gets an answer other
   * sites can read: put them before the app's own) and the logged-in person's tokens, under /api/me/api-tokens.
   */
  routers(): { ingest: express.Router; me: express.Router } {
    const users = this.notebooks.users;

    const ingest = express.Router();
    // Wrong tokens, at most 20 in 15 minutes from one address, so tokens can't be guessed.
    const wrongTokens = rateLimit({
      windowMs: 15 * MINUTE_MS,
      limit: this.testMode ? 1000 : 20,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      requestWasSuccessful: (_req, res) => res.statusCode !== 401,
      message: { error: "Too many wrong API tokens. Please wait 15 minutes and try again." },
    });
    ingest.use(API_INGEST_PATH, allowOtherSites, wrongTokens, express.json({ limit: "1mb" }));
    ingest.get(API_INGEST_PATH, async (req, res) => {
      const { user, token } = this.authorised(req);
      const data = (await this.notebooks.for(user.id)).getAll();
      const info: IngestInfo = {
        token: token.name,
        displayName: user.displayName,
        tabs: data.tabs.filter(isFilterTab).map((tab) => tab.name),
        tags: apiTagNames(data.categories),
      };
      res.json(info);
    });
    ingest.post(API_INGEST_PATH, async (req, res) => {
      const { user, token } = this.authorised(req);
      const wait = this.countNote(token);
      if (wait !== undefined) {
        res.set("Retry-After", String(wait));
        throw new RequestError(429, `Too many notes: at most ${API_NOTES_PER_MINUTE} a minute. Try again in ${wait} seconds.`);
      }
      const { status, body } = await this.add(user, token, req.body);
      res.status(status).json(body);
    });

    const me = express.Router();
    me.use(requireSession(users, this.sessionSecret));
    me.get("/", (_req, res) => {
      res.set("Cache-Control", "no-store");
      res.json((userOf(res).apiTokens ?? []).map(apiTokenSummary));
    });
    me.post("/", async (req: Request<object, object, { name?: unknown } | undefined>, res) => {
      res.set("Cache-Control", "no-store");
      const created = await users.addApiToken(userOf(res).id, req.body?.name);
      logApi(undefined, userOf(res), `made token ${created.summary.id}.`);
      res.status(201).json(created);
    });
    me.delete("/:id", async (req: Request<{ id: string }>, res) => {
      await users.deleteApiToken(userOf(res).id, req.params.id);
      logApi(undefined, userOf(res), `deleted token ${req.params.id}.`);
      res.json((users.byId(userOf(res).id)?.apiTokens ?? []).map(apiTokenSummary));
    });
    return { ingest, me };
  }

  /** The person and token a request is from, or a refusal saying why not. */
  private authorised(req: Request): { user: User; token: StoredApiToken } {
    const users = this.notebooks.users;
    if (!users.isReady()) throw new RequestError(503, "nwsnotes can't save right now. Please try again in a minute.");
    const sent = /^Bearer\s+(\S+)\s*$/i.exec(req.get("Authorization") ?? "")?.[1];
    if (!sent) {
      throw new RequestError(401, 'Send your API token in the header "Authorization: Bearer nws_...". Make one in nwsnotes, in Settings → Connected apps.');
    }
    const found = users.byApiToken(sent);
    if (!found) {
      logApi(undefined, undefined, "refused (401): a token that isn't one (deleted, or mistyped).");
      throw new RequestError(401, "That API token doesn't work: it may have been deleted, or copied wrongly. Make a new one in Settings → Connected apps.");
    }
    const { user, token } = found;
    if (user.disabled || isGuest(user)) {
      logApi(token, user, "refused (403): the account is turned off.");
      throw new RequestError(403, "Your nwsnotes account is turned off.");
    }
    return found;
  }

  /**
   * Counts a note sent with this token. Past API_NOTES_PER_MINUTE in a minute, it isn't counted, and the
   * answer is how many seconds to wait.
   */
  private countNote(token: StoredApiToken): number | undefined {
    const now = Date.now();
    const times = (this.recent.get(token.id) ?? []).filter((time) => time > now - MINUTE_MS);
    this.recent.set(token.id, times);
    if (times.length >= API_NOTES_PER_MINUTE) return Math.max(1, Math.ceil((times[0]! + MINUTE_MS - now) / 1000));
    times.push(now);
    return undefined;
  }

  /** Adds the note a request describes: its status and answer. */
  private async add(user: User, token: StoredApiToken, body: unknown): Promise<{ status: number; body: IngestResponse }> {
    const read = readIngestRequest(body);
    if (!read.ok) throw new RequestError(400, read.error);
    const { title, details, tags, due, clientId, notify, cut } = read.value;
    const detailsCheck = validateNoteDetails(details === undefined ? {} : { detailsText: details });
    if (!detailsCheck.ok) throw new RequestError(400, detailsCheck.error);

    const data = (await this.notebooks.for(user.id)).getAll();
    let tab: Tab | undefined;
    if (read.value.tab !== undefined && read.value.tab.toLowerCase() !== "all") {
      const tabs = data.tabs.filter(isFilterTab);
      const matched = matchSpokenTab<Tab>(read.value.tab, tabs);
      if (!matched.tab || matched.title !== "") {
        throw new RequestError(400, `No tab called "${read.value.tab}". Your tabs are: ${["All", ...tabs.map((t) => t.name)].join(", ")}.`);
      }
      tab = matched.tab;
    }
    const named = resolveTagNames(tags, data.categories);
    if (!named.ok) throw new RequestError(400, named.error);
    const { sharedTagIds, ownTagIds } = tab ? tabTagIds(tab) : { sharedTagIds: [], ownTagIds: [] };
    if (sharedTagIds.length > 1) {
      throw new RequestError(400, `The tab "${tab!.name}" has several tags shared with you, so the note can't be put in it. Add it in the app.`);
    }
    const tagIds = [...sharedTagIds, ...mergeTagIds(ownTagIds, named.tagIds, data.categories)];

    let dueDateTime: string | undefined;
    if (due !== undefined) {
      if (ISO_DATE_TIME.test(due) && !Number.isNaN(Date.parse(due))) {
        dueDateTime = new Date(Date.parse(due)).toISOString();
      } else {
        const spoken = readSpokenDue(due, new Date());
        if (!spoken.ok) {
          throw new RequestError(
            400,
            spoken.reason === "past"
              ? `"due" is in the past: ${due}.`
              : `"due" wasn't understood: "${due}". Send a date and time such as "2027-01-05T15:00:00Z", or words such as "tomorrow 3pm".`,
          );
        }
        dueDateTime = spoken.dueDateTime;
      }
    }

    const parentId = tab ? await tabParentFor(this.sharing, user, tab, sharedTagIds[0]) : undefined;
    // Kept shortened: an app's ids (an email's, say) can be longer than a note's client id may be.
    const storedClientId = clientId === undefined ? undefined : `api:${createHash("sha256").update(clientId, "utf8").digest("base64url")}`;
    const { note, created } = await actingUser.run({ userId: user.id, displayName: user.displayName }, () =>
      this.sharing.addNote(user, { titleText: title }, tagIds, details === undefined ? undefined : { detailsText: details }, parentId, {
        dueDateTime,
        clientId: storedClientId,
        source: { app: token.name },
      }),
    );
    if (created) this.live.notifyChanged(user.id, undefined);
    logApi(token, user, created ? `saved note ${note.id}, ${tab ? `in tab ${tab.id}` : "with no tab"}.` : `note ${note.id} was already added (same clientId).`);

    await this.notebooks.users.touchApiToken(user.id, token.id).catch((error: unknown) => console.error("Couldn't note a token's use:", error));
    if (created && notify) {
      await this.push
        .notify(user.id, { title: `Saved to ${tab?.name ?? "All"}`, body: `${title}\n\nFrom "${token.name}"`, tag: `api-note-${note.id}` })
        .catch((error: unknown) => console.error("Couldn't send a notification:", error));
    }

    return {
      status: created ? 201 : 200,
      body: {
        id: note.id,
        title: note.titleText ?? title,
        long: isLongForm(note),
        ...(tab && { tab: tab.name }),
        tags: tagNamesOf(note.tagIds, data.categories),
        ...(note.dueDateTime !== undefined && { dueDateTime: note.dueDateTime }),
        cut,
        created,
      },
    };
  }
}
