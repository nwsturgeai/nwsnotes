import type { NextFunction, Request, Response } from "express";
import { ACCOUNT_HEADER, CHANGES_HEADER, CHANGE_SOURCE_HEADER, CONNECTION_ID_HEADER, GUESTS_NO_OWN_NOTES } from "@nwsnotes/shared";
import { RequestError } from "./errors.js";
import { sessionUser, userOf } from "./auth.js";
import { actingUser, type ActingUser } from "./context.js";
import type { NoteStore } from "./store.js";
import type { Notebooks } from "./notebooks.js";
import { GUESTS_CANT, isGuest, type Account, type Users } from "./users.js";
import { TEAM_ADMINS_ONLY, type Teams, type TeamAccess } from "./teams.js";

/** The notebook the request is for: the account's (after requireSession and withNotebook). */
export function notebookOf(res: Response): NoteStore {
  return res.locals.notebook as NoteStore;
}

/**
 * The account whose notebook the request is for (after withAccount or withNotebook): the logged-in
 * person's own, or a team's they're in, named by the X-Account header (see Specs/teams.md). `userOf`
 * stays the person acting.
 */
export function accountOf(res: Response): Account {
  return res.locals.account as Account;
}

/** How the person may use the account: their own, or as a team admin, member or the site admin (see TeamAccess). */
export function accessOf(res: Response): "own" | TeamAccess {
  return res.locals.access as "own" | TeamAccess;
}

const NO_SUCH_TEAM = "There's no such team, or you're not in it.";

/** Routes about a team's notes: the site admin, when not in the team, is answered as if it weren't there. */
export function forNotes(_req: Request, res: Response, next: NextFunction): void {
  if (accessOf(res) === "siteAdmin") throw new RequestError(404, NO_SUCH_TEAM);
  next();
}

/** Routes for a team's Settings: only its team admins (and the site admin), not its members or guests. */
export function forTeamAdmins(_req: Request, res: Response, next: NextFunction): void {
  if (accessOf(res) === "member" || accessOf(res) === "guest") throw new RequestError(403, TEAM_ADMINS_ONLY);
  next();
}

/** The API paths a guest may use (see "Guests" in Specs/teams.md): their teams' notebooks, the Teams page, and logging out. */
const GUEST_PATHS = /^\/api\/(notes|images|categories|tabs|templates|history|teams|test|logout)(\/|$)/;

/**
 * Refuses a guest (403) anything that's a person's own: their Settings, password, email, linked phone, Alexa and
 * Google Calendar, reminders, sharing, and the admin's pages. What they may use is listed rather than what they
 * may not, so a new route is a person's own until it's added here. `GET /api/me` and changing their name are theirs too.
 */
export function guestsOnlyWhereAllowed(users: Users, secret: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const user = users.isReady() ? sessionUser(req, users, secret) : undefined;
    if (!user || !isGuest(user)) {
      next();
      return;
    }
    const path = req.originalUrl.split("?")[0]!;
    const allowed = GUEST_PATHS.test(path) || (path === "/api/me" && req.method === "GET") || (path === "/api/me/account" && req.method === "PUT");
    if (!allowed) throw new RequestError(403, GUESTS_CANT);
    next();
  };
}

/** Finds the account (and loads the notebook) each request is for. */
export function makeAccountMiddleware(notebooks: Notebooks, users: Users, teams: Teams) {
  /**
   * Finds the account the request is for (after requireSession): the X-Account header's team, if the person
   * is in it (or is the site admin), else 404; without it, the person's own.
   */
  const resolveAccount = async (req: Request, res: Response): Promise<void> => {
    const person = userOf(res);
    // A plain link (Download backup) can't send a header, so a GET may name the account in its address instead.
    const raw = req.get(ACCOUNT_HEADER) ?? (req.method === "GET" && typeof req.query.account === "string" ? req.query.account : undefined);
    if (raw === undefined || raw === "" || raw === String(person.id)) {
      // A guest has only their teams' notebooks.
      if (isGuest(person)) throw new RequestError(403, GUESTS_NO_OWN_NOTES);
      res.locals.account = person;
      res.locals.access = "own";
      return;
    }
    const id = /^\d+$/.test(raw) ? Number(raw) : undefined;
    const access = id === undefined ? undefined : await teams.access(person, id);
    if (id === undefined || !access) throw new RequestError(404, NO_SUCH_TEAM);
    res.locals.account = users.teamById(id);
    res.locals.access = access;
  };
  const withAccount = async (req: Request, res: Response, next: NextFunction) => {
    await resolveAccount(req, res);
    next();
  };

  /**
   * Loads the logged-in user's notebook (after requireSession): every data route works on it, or (for
   * notes shared with them) on their owners'. Everything the request does runs as this user, so a change
   * they make in someone else's notebook says so in its History.
   */
  const withNotebook = async (req: Request, res: Response, next: NextFunction) => {
    await resolveAccount(req, res);
    res.locals.notebook = await notebooks.for(accountOf(res).id);
    const user = userOf(res);
    const acting: ActingUser = {
      userId: user.id,
      displayName: user.displayName,
      senderId: req.get(CONNECTION_ID_HEADER),
      madeChanges: [],
      ...(req.get(CHANGE_SOURCE_HEADER) === "voice" && { source: "voice" as const }),
    };
    // The reply says which History changes the request made, for the notes page's Undo.
    const json = res.json.bind(res);
    res.json = (body) => {
      if (acting.madeChanges!.length > 0) res.set(CHANGES_HEADER, encodeURIComponent(JSON.stringify(acting.madeChanges)));
      return json(body);
    };
    actingUser.run(acting, next);
  };

  return { withAccount, withNotebook };
}
