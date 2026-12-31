import { existsSync } from "node:fs";
import path from "node:path";
import compression from "compression";
import express, { type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import {
  ACCOUNT_HEADER,
  CHANGES_HEADER,
  CHANGE_SOURCE_HEADER,
  CONNECTION_ID_HEADER,
  NOTES_CURSOR_HEADER,
  IMAGE_MAX_BYTES,
  imageIdsOf,
  validateDueDate,
  validateNoteDetails,
  validateNoteTitle,
  type LoginRequest,
  type NotesChanges,
  type NotesData,
  type UndoReply,
} from "@nwsnotes/shared";
import { RequestError } from "./errors.js";
import { MissingImagesError, readImage, saveImage } from "./images.js";
import { DEV_ADMIN_LOGIN_NAME, DEV_PASSWORD } from "./config.js";
import {
  SESSION_COOKIE,
  createSessionToken,
  hashPassword,
  readCookie,
  readSessionToken,
  refreshedSessionToken,
  requireSession,
  userOf,
  validSession,
} from "./auth.js";
import type { Config } from "./config.js";
import type { Db } from "./db.js";
import type { LiveUpdates } from "./live.js";
import type { PushReminders } from "./push.js";
import type { Notebooks } from "./notebooks.js";
import { accountConfirmedEmail } from "./accountEmail.js";
import { PasswordResets } from "./passwordReset.js";
import { EmailChanges } from "./emailChange.js";
import { ShareInvites } from "./shareInvite.js";
import type { Mailer } from "./email.js";
import type { SmsNotes } from "./sms.js";
import type { AlexaNotes } from "./alexa.js";
import type { DictatedCommands } from "./dictation.js";
import { ALEXA_TEST_CERTS, ALEXA_TEST_CERT_PATH } from "./fakeAlexa.js";
import type { GoogleCalendar } from "./google.js";
import type { FakeGoogle } from "./fakeGoogle.js";
import { actingUser, type ActingUser } from "./context.js";
import type { NoteStore } from "./store.js";
import type { Sharing } from "./sharing.js";
import { ADMIN_ID, binDaysOf, isTeam, newDaysOf, noteStatsOf, type Account, type User } from "./users.js";
import { TEAM_ADMINS_ONLY, Teams, type TeamAccess } from "./teams.js";
import { serverLog } from "./serverLog.js";

/** The notebook the request is for: the account's (after requireSession and withNotebook). */
function notebookOf(res: Response): NoteStore {
  return res.locals.notebook as NoteStore;
}

/**
 * The account whose notebook the request is for (after withAccount or withNotebook): the logged-in
 * person's own, or a team's they're in, named by the X-Account header (see Specs/teams.md). `userOf`
 * stays the person acting.
 */
function accountOf(res: Response): Account {
  return res.locals.account as Account;
}

/** How the person may use the account: their own, or as a team admin, member or the site admin (see TeamAccess). */
function accessOf(res: Response): "own" | TeamAccess {
  return res.locals.access as "own" | TeamAccess;
}

const NO_SUCH_TEAM = "There's no such team, or you're not in it.";

/** Routes about a team's notes: the site admin, when not in the team, is answered as if it weren't there. */
function forNotes(_req: Request, res: Response, next: NextFunction): void {
  if (accessOf(res) === "siteAdmin") throw new RequestError(404, NO_SUCH_TEAM);
  next();
}

/** Routes for a team's Settings: only its team admins (and the site admin). */
function forTeamAdmins(_req: Request, res: Response, next: NextFunction): void {
  if (accessOf(res) === "member") throw new RequestError(403, TEAM_ADMINS_ONLY);
  next();
}

/** The data as the site admin sees a team they're not in: its categories, tabs and settings, but none of its notes, its templates or what's written on its boards. */
function withoutNotes(data: NotesData): NotesData {
  return { ...data, notes: [], noteOrder: [], whiteboards: [], whiteboardLabels: [], templates: [] };
}

/** The main website + API app. */
export function createApp(
  config: Config,
  notebooks: Notebooks,
  live: LiveUpdates,
  push: PushReminders,
  db: Db,
  sharing: Sharing,
  sms?: SmsNotes,
  mailer?: Mailer,
  google?: GoogleCalendar,
  fakeGoogle?: FakeGoogle,
  alexa?: AlexaNotes,
  commands?: DictatedCommands,
) {
  const users = notebooks.users;
  const teams = new Teams(db, users, live, mailer, (req) => passwordResets.siteAddress(req));
  // A team's pages get its live updates only if the person may see its notes (the site admin, not in it, may not).
  live.canView = async (userId, accountId) => {
    const person = users.byId(userId);
    const access = person && (await teams.access(person, accountId));
    return access === "teamAdmin" || access === "member";
  };

  /**
   * Finds the account the request is for (after requireSession): the X-Account header's team, if the person
   * is in it (or is the site admin), else 404; without it, the person's own.
   */
  const resolveAccount = async (req: Request, res: Response): Promise<void> => {
    const person = userOf(res);
    // A plain link (Download backup) can't send a header, so a GET may name the account in its address instead.
    const raw = req.get(ACCOUNT_HEADER) ?? (req.method === "GET" && typeof req.query.account === "string" ? req.query.account : undefined);
    if (raw === undefined || raw === "" || raw === String(person.id)) {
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
  /** Tells the account's other pages to reload, after a change. */
  const notifyChanged = (req: { get(name: string): string | undefined }, res: Response) => live.notifyChanged(accountOf(res).id, req.get(CONNECTION_ID_HEADER));
  /** Tells these users' pages to reload (their view of someone else's notes changed). */
  const notifyUsers = (ids: number[]) => {
    for (const id of ids) live.notifyChanged(id, undefined);
  };
  // A change to a notebook reloads the pages of everyone it's shared with, and of its owner when someone
  // else made it. The person who made it has their own pages told by the route, as for any change.
  // The daily jobs' changes have nobody acting, so the owner's own pages are told here.
  notebooks.onDailyChange = (ownerId) => live.notifyChanged(ownerId, undefined);
  notebooks.onNotebookSaved = (ownerId) => {
    const acting = actingUser.getStore();
    const others = [...sharing.recipientsOf(ownerId), ownerId].filter((id) => id !== (acting?.userId ?? ownerId));
    for (const id of new Set(others)) live.notifyChanged(id, acting?.senderId);
  };

  const app = express();
  app.disable("x-powered-by");
  // Images pasted into long notes are shown from the browser's own copies (blob: addresses) too.
  app.use(helmet({ contentSecurityPolicy: { directives: { "img-src": ["'self'", "data:", "blob:"] } } }));
  app.use(redirectToSiteHost(config));
  // Compresses responses (brotli or gzip, whichever the browser accepts): GET /api/notes is mostly JSON
  // text and shrinks many times over. Images are already compressed, so they're sent as they are.
  app.use(compression());
  // --- Adding notes by Alexa (only when it's set up) ------------------------
  // Before the JSON parser: Alexa's signature is of the body exactly as it arrived.

  const alexaRouters = alexa?.routers();
  if (alexaRouters) app.use(alexaRouters.webhook);
  // Outside production, the fake Alexa's test certificates, which the tests' requests name.
  if (alexa && !config.production) {
    app.get(`${ALEXA_TEST_CERT_PATH}/:name`, (req, res) => {
      const pem = ALEXA_TEST_CERTS[req.params.name];
      if (pem === undefined) res.status(404).type("text").send("No such test certificate.");
      else res.type("application/x-pem-file").send(pem);
    });
  }

  // Large enough for a long note's handwritten details: up to 10 pages of up to 2 MB each.
  app.use(express.json({ limit: "24mb" }));

  const cookieOptions = {
    httpOnly: true,
    secure: config.production,
    sameSite: "strict" as const,
    path: "/",
  };

  // --- Login / logout -------------------------------------------------------

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    // The end-to-end tests log in many times; the limit still applies everywhere else.
    limit: config.testMode ? 1000 : 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many login attempts. Please wait 15 minutes and try again." },
  });

  /** Takes back a session cookie this response was already going to set (a refresh, before it's replaced or cleared). */
  const withoutSessionCookie = (res: Response) => {
    const set = res.getHeader("Set-Cookie");
    if (!Array.isArray(set)) return;
    const others = set.filter((cookie) => !cookie.startsWith(`${SESSION_COOKIE}=`));
    if (others.length) res.setHeader("Set-Cookie", others);
    else res.removeHeader("Set-Cookie");
  };

  /** Sets this browser's session cookie, kept by the browser until the session runs out. */
  const setSessionCookie = (res: Response, token: string) => {
    withoutSessionCookie(res);
    const expires = readSessionToken(token, config.sessionSecret)?.expires ?? Date.now();
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: Math.max(0, expires - Date.now()) });
  };

  const clearSessionCookie = (res: Response) => {
    withoutSessionCookie(res);
    res.clearCookie(SESSION_COOKIE, cookieOptions);
  };

  /**
   * Gives this browser a new session for the user, after logging in or changing the password: either way the
   * password was just typed, so the absolute limit starts again.
   */
  const startSession = (res: Response, user: User) =>
    setSessionCookie(res, createSessionToken(config.sessionSecret, user.id, user.sessionVersion));

  // Using the app extends the session (up to the absolute limit): once its cookie is a day old, any request
  // with it gets a fresh one. See "Sessions" in auth.ts.
  app.use("/api", (req, res, next) => {
    if (users.isReady()) {
      const valid = validSession(req, users, config.sessionSecret);
      const fresh = valid && refreshedSessionToken(valid.session, config.sessionSecret);
      if (fresh) setSessionCookie(res, fresh);
    }
    next();
  });

  app.post("/api/login", loginLimiter, async (req: Request<object, object, Partial<LoginRequest>>, res) => {
    const result = users.checkLogin(req.body?.loginName, req.body?.password);
    if (result === "incorrect") {
      res.status(401).json({ error: "Incorrect email or password." });
      return;
    }
    if (result === "disabled") {
      res.status(403).json({ error: "This account is turned off." });
      return;
    }
    if (result === "waiting") {
      res.status(403).json({ error: "Your account is waiting to be confirmed. You can log in once it has been." });
      return;
    }
    await users.recordLogin(result.id);
    // This browser's other tabs were on the old cookie (maybe someone else's): they check who they're logged in as now.
    live.sessionEnded(readCookie(req, SESSION_COOKIE), req.get(CONNECTION_ID_HEADER));
    startSession(res, result);
    res.json({ ok: true });
  });

  // --- Forgotten passwords (public: an emailed link to choose a new one) ------

  const passwordResets = new PasswordResets(config, users, live, mailer);
  app.use("/api/password-reset", passwordResets.router(loginLimiter));
  const emailChanges = new EmailChanges(config, users, live, mailer, (req) => passwordResets.siteAddress(req));
  app.use("/api/email-change", emailChanges.router(loginLimiter));
  const shareInvites = new ShareInvites(config, users, sharing, live, mailer, (req) => passwordResets.siteAddress(req));
  app.use("/api/share-invite", shareInvites.router(loginLimiter));

  // --- Asking for an account (the public sign-up page) ------------------------

  const signUpLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: config.testMode ? 1000 : 5,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many requests from here. Please wait an hour and try again." },
  });

  /** Tells the admins' open pages, so the "accounts waiting" icon comes and goes without a reload. */
  const notifyAdmins = () => {
    for (const id of users.adminIds()) live.notifyChanged(id, undefined);
  };

  app.post("/api/account-requests", signUpLimiter, async (req, res) => {
    const request = await users.requestAccount(req.body);
    console.log(`Account request ${request.id} made; waiting to be confirmed.`);
    notifyAdmins();
    res.status(201).json({ ok: true });
  });

  app.post("/api/logout", (req, res) => {
    // This browser's other tabs are logged out too, so they show the login page straight away.
    live.sessionEnded(readCookie(req, SESSION_COOKIE), req.get(CONNECTION_ID_HEADER));
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // --- Adding notes by text message (only when it's set up) -----------------

  if (sms) {
    const { webhook, me } = sms.routers();
    app.use(webhook);
    app.use("/api/me/sms", me);
  }
  if (alexaRouters) app.use("/api/me/alexa", alexaRouters.me);

  // --- Google Calendar (only when it's set up) ------------------------------

  if (google) app.use("/api/google", google.router(requireSession(users, config.sessionSecret)));
  // Outside production, a fake Google, so connecting works without a Google account (see fakeGoogle.ts).
  if (fakeGoogle && !config.production) app.use("/api/test/google", fakeGoogle.router());

  // --- The logged-in user ---------------------------------------------------

  const meRouter = express.Router();
  meRouter.use(requireSession(users, config.sessionSecret));

  meRouter.get("/", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ ...users.me(userOf(res)), teams: await teams.teamsOf(userOf(res).id) });
  });

  // Your number of notes and the space they take, for the top of Settings (or a team's, for its team admins).
  meRouter.get("/stats", withAccount, forTeamAdmins, async (_req, res) => {
    const id = accountOf(res).id;
    res.set("Cache-Control", "no-store");
    res.json(noteStatsOf(accountOf(res), (await users.noteStats(id)).get(id)));
  });

  /** The answer to changing a Lifetime setting: the person's `Me`, or the team's summary. */
  const settingsAnswer = async (res: Response, account: Account) =>
    isTeam(account) ? (await teams.list(userOf(res), userOf(res).admin)).find((team) => team.id === account.id) : users.me(account);

  // Changing your own password: this browser gets a fresh cookie and stays logged in; the others are logged out.
  meRouter.put("/password", async (req, res) => {
    const user = await users.changeOwnPassword(userOf(res).id, req.body);
    startSession(res, user);
    live.logOut(user.id, req.get(CONNECTION_ID_HEADER));
    res.json({ ok: true });
    passwordResets.passwordChanged(req, user, "settings");
  });

  // Changing your own display name or initials: your other pages, and the pages of everyone you share with, show them without a reload.
  meRouter.put("/account", async (req, res) => {
    const user = await users.changeOwnAccount(userOf(res).id, req.body);
    live.notifyChanged(user.id, req.get(CONNECTION_ID_HEADER));
    notifyUsers(sharing.recipientsOf(user.id));
    res.json(users.me(user));
  });

  // How many days your notes stay in the Bin before they're deleted (the daily clear-out uses it).
  meRouter.put("/bin-days", withAccount, forTeamAdmins, async (req, res) => {
    const account = await users.changeOwnBinDays(accountOf(res).id, req.body);
    live.notifyChanged(account.id, req.get(CONNECTION_ID_HEADER));
    res.json(await settingsAnswer(res, account));
  });

  // How many days your new notes stay New before they become Active (the daily check uses it).
  meRouter.put("/new-days", withAccount, forTeamAdmins, async (req, res) => {
    const account = await users.changeOwnNewDays(accountOf(res).id, req.body);
    live.notifyChanged(account.id, req.get(CONNECTION_ID_HEADER));
    res.json(await settingsAnswer(res, account));
  });

  // How many hours back your "Created recently" and "Modified recently" filters look.
  meRouter.put("/recent-hours", withAccount, forTeamAdmins, async (req, res) => {
    const account = await users.changeOwnRecentHours(accountOf(res).id, req.body);
    live.notifyChanged(account.id, req.get(CONNECTION_ID_HEADER));
    res.json(await settingsAnswer(res, account));
  });

  // Asking to change your own login email: a link is emailed to the new one, and nothing changes until it's opened.
  meRouter.post("/email", emailChanges.askLimiter(), async (req, res) => {
    const loginName = await emailChanges.ask(req, userOf(res));
    res.json({ loginName });
  });

  app.use("/api/me", meRouter);

  // --- Teams (see Specs/teams.md) ------------------------------------------------

  app.use("/api/teams", requireSession(users, config.sessionSecret), teams.router());

  // --- The server's recent errors (admins only) ------------------------------

  const serverLogRouter = express.Router();
  serverLogRouter.use(requireSession(users, config.sessionSecret), (_req, res, next) => {
    if (!userOf(res).admin) throw new RequestError(403, "Only an admin can see the server's errors.");
    next();
  });
  serverLogRouter.get("/", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(serverLog.list());
  });
  serverLogRouter.delete("/", (_req, res) => {
    serverLog.clear();
    console.log(`Server log cleared by user ${userOf(res).id}.`);
    res.json({ ok: true });
  });
  app.use("/api/server-log", serverLogRouter);

  // --- Users (the admin only) ---------------------------------------------

  const usersRouter = express.Router();
  usersRouter.use(requireSession(users, config.sessionSecret), (_req, res, next) => {
    if (!userOf(res).admin) throw new RequestError(403, "Only the admin can manage users.");
    next();
  });

  // `changesSince`: where "today and the 6 days before" starts in the admin's time zone (their midnight 6 days
  // ago). Without it (or if it isn't a date), the last 7 days from now.
  usersRouter.get("/", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const asked = typeof req.query.changesSince === "string" ? new Date(req.query.changesSince) : undefined;
    const since = asked && !Number.isNaN(asked.getTime()) ? asked : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    res.json(await users.summaries(since));
  });

  // The whole database's size, for the users page.
  usersRouter.get("/database-size", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ bytes: await users.databaseBytes() });
  });

  // Account requests from the sign-up page, waiting to be confirmed or declined.
  usersRouter.get("/requests", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(users.accountRequests());
  });

  const requestIdOf = (req: Request<{ id: string }>): number => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new RequestError(404, "That account request isn't waiting any more.");
    return id;
  };

  // Confirming makes the user, then emails them that it's ready (if email is set up). The account is made
  // either way; `emailed` says whether they were told, so the admin can tell them otherwise.
  usersRouter.post("/requests/:id/confirm", async (req: Request<{ id: string }>, res) => {
    const user = await users.confirmRequest(requestIdOf(req));
    notifyAdmins();
    let emailed = false;
    if (mailer?.enabled) {
      // The address the admin is using, which is the site's own (https://nwsnotes.com in production).
      const loginUrl = `${req.protocol}://${req.get("host") ?? config.siteHost ?? "nwsnotes.com"}/`;
      try {
        await mailer.send(accountConfirmedEmail({ email: user.loginName, name: user.displayName }, loginUrl));
        emailed = true;
      } catch (error) {
        console.error(`Couldn't email user ${user.id} that their account is confirmed:`, error);
      }
    }
    res.status(201).json({ user: users.summary(user), emailed });
  });

  usersRouter.delete("/requests/:id", async (req: Request<{ id: string }>, res) => {
    await users.declineRequest(requestIdOf(req));
    notifyAdmins();
    res.json({ ok: true });
  });

  usersRouter.post("/", async (req, res) => {
    const { user, password } = await users.create(req.body);
    res.status(201).json({ user: users.summary(user), password });
  });

  /** The user id in the address, which must be a user. */
  const userIdOf = (req: Request<{ id: string }>): number => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || !users.byId(id)) throw new RequestError(404, `There is no user with id ${req.params.id}.`);
    return id;
  };

  usersRouter.put("/:id", async (req: Request<{ id: string }>, res) => {
    const id = userIdOf(req);
    if (id === userOf(res).id && (req.body as { disabled?: unknown } | undefined)?.disabled === true) {
      throw new RequestError(400, "You can't turn off your own account.");
    }
    const { user, loggedOut } = await users.update(id, req.body);
    if (loggedOut) live.logOut(id);
    res.json(users.summary(user, (await users.noteStats(id)).get(id)));
  });

  usersRouter.post("/:id/reset-password", async (req: Request<{ id: string }>, res) => {
    const id = userIdOf(req);
    if (id === userOf(res).id) throw new RequestError(400, "Change your own password from Settings instead.");
    const password = await users.resetPassword(id);
    live.logOut(id);
    res.json({ password });
  });

  app.use("/api/users", usersRouter);

  // --- Notes ----------------------------------------------------------------

  const notesRouter = express.Router();
  notesRouter.use(requireSession(users, config.sessionSecret), withNotebook, (req, res, next) => {
    // The site admin, not in a team, may load its categories and tabs (for its Settings), but nothing about its notes.
    // (So may it ask what changed, which always says to load everything again.)
    if (req.method === "GET" && (req.path === "/" || req.path === "/changes")) next();
    else forNotes(req, res, next);
  });

  notesRouter.get("/", async (_req, res) => {
    // Read first, so a change saved while the data is put together is sent again rather than missed.
    const cursor = notebooks.changes.cursor();
    const data = await sharing.dataFor(accountOf(res).id);
    res.set(NOTES_CURSOR_HEADER, cursor);
    res.json(accessOf(res) === "siteAdmin" ? withoutNotes(data) : data);
  });

  // Only what changed since a cursor from GET /api/notes (or an earlier answer), or `{ full: true }` when that can't be
  // told (see Specs/offline-and-updates.md, "Only what changed").
  notesRouter.get("/changes", async (req, res) => {
    const since = req.query.since;
    if (typeof since !== "string" || since === "") throw new RequestError(400, '"since" must be a cursor from GET /api/notes.');
    res.set("Cache-Control", "no-store");
    const changes: NotesChanges = accessOf(res) === "siteAdmin" ? { full: true } : await sharing.changesFor(accountOf(res).id, since);
    res.json(changes);
  });

  // A small request the app sends while offline, to find out when the server can be reached again
  // (and whether the session is still valid) without downloading every note.
  notesRouter.get("/ping", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ ok: true });
  });

  // One note, as GET /api/notes has it: a long note is always opened from the server's latest version
  // (Specs/long-form.md, "Long notes and going offline"). Only a number is a note id: other paths, such as
  // "/download" further down, are left to their own routes.
  notesRouter.get("/:id", async (req: Request<{ id: string }>, res, next) => {
    if (!/^\d+$/.test(req.params.id)) {
      next();
      return;
    }
    const id = Number(req.params.id);
    res.set("Cache-Control", "no-store");
    res.json(await sharing.noteFor(accountOf(res).id, id));
  });

  notesRouter.post(
    "/",
    async (
      req: Request<
        object,
        object,
        { tagIds?: unknown; parentId?: unknown; clientId?: unknown; createdDateTime?: unknown; tagsChangedDateTime?: unknown } | undefined
      >,
      res,
    ) => {
      const check = validateNoteTitle(req.body);
      const details = validateNoteDetails(req.body);
      const due = validateDueDate(req.body);
      if (!check.ok || !details.ok || !due.ok) {
        res.status(400).json({ error: !check.ok ? check.error : !details.ok ? details.error : !due.ok ? due.error : "" });
        return;
      }
      const { note, created } = await sharing.addNote(accountOf(res), check.title, req.body?.tagIds, details.details, req.body?.parentId, {
        dueDateTime: due.dueDateTime,
        noReminder: due.noReminder,
        returnWhenDue: due.returnWhenDue,
        waitNow: due.waitNow,
        clientId: req.body?.clientId,
        createdDateTime: req.body?.createdDateTime,
        tagsChangedDateTime: req.body?.tagsChangedDateTime,
      });
      // An add sent again (its reply was lost) changes nothing, so there's nothing to tell other pages.
      if (created) notifyChanged(req, res);
      res.status(created ? 201 : 200).json(note);
    },
  );

  // Multi-select: add and remove tags on several notes at once. (Before "/:id", which would match it.)
  // The shared note order (moving notes in edit-order mode, or adding at the top). Before "/:id".
  notesRouter.put("/order", async (req, res) => {
    const saved = await sharing.setNoteOrder(accountOf(res), req.body);
    notifyChanged(req, res);
    res.json(saved);
  });

  notesRouter.put("/bulk-tags", async (req, res) => {
    const notes = await sharing.bulkTags(accountOf(res), req.body);
    notifyChanged(req, res);
    res.json(notes);
  });

  notesRouter.put(
    "/:id",
    async (
      req: Request<{ id: string }, object, { tagIds?: unknown; tagsChangedDateTime?: unknown; baseModifiedDateTime?: unknown; parentId?: unknown; lifetime?: unknown } | undefined>,
      res,
    ) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no note with id ${req.params.id}.` });
      return;
    }
    const check = validateNoteTitle(req.body);
    const details = validateNoteDetails(req.body);
    const due = validateDueDate(req.body);
    if (!check.ok || !details.ok || !due.ok) {
      res.status(400).json({ error: !check.ok ? check.error : !details.ok ? details.error : !due.ok ? due.error : "" });
      return;
    }
    // A long note's id makes it that note's child, null takes it out of its parent, and leaving it out keeps it.
    const parentId = req.body?.parentId;
    if (parentId !== undefined && parentId !== null && !Number.isInteger(parentId)) {
      res.status(400).json({ error: '"parentId" must be a note id or null.' });
      return;
    }
    const note = await sharing.updateNote(accountOf(res), id, check.title, req.body?.tagIds, details.details, {
      dueDateTime: due.dueDateTime,
      noReminder: due.noReminder,
      returnWhenDue: due.returnWhenDue,
      waitNow: due.waitNow,
      tagsChangedDateTime: req.body?.tagsChangedDateTime,
      baseModifiedDateTime: req.body?.baseModifiedDateTime,
      parentId: parentId as number | null | undefined,
      lifetime: req.body?.lifetime,
    });
    notifyChanged(req, res);
    res.json(note);
    },
  );

  // Delete a note (used when cancelling a new long note).
  notesRouter.delete("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no note with id ${req.params.id}.` });
      return;
    }
    await sharing.deleteNote(accountOf(res), id);
    notifyChanged(req, res);
    res.json({ ok: true });
  });

  // Edit-order mode: a note dragged onto another tab gets that tab's tags.
  notesRouter.put("/:id/tab-move", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no note with id ${req.params.id}.` });
      return;
    }
    const note = await sharing.moveToTab(accountOf(res), id, req.body);
    notifyChanged(req, res);
    res.json(note);
  });

  // Archive, reinstate or bin a note.
  notesRouter.put(
    "/:id/lifetime",
    async (req: Request<{ id: string }, object, { lifetime?: unknown; tagsChangedDateTime?: unknown } | undefined>, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(404).json({ error: `There is no note with id ${req.params.id}.` });
        return;
      }
      const note = await sharing.setLifetime(accountOf(res), id, req.body?.lifetime, req.body?.tagsChangedDateTime);
      notifyChanged(req, res);
      res.json(note);
    },
  );

  // The Settings page's Lifetime buttons, and edit-order mode's (which send `noteIds`: only the notes
  // listed). Each returns how many notes it changed or deleted. (Shared notes are included as the
  // user's permissions allow: see Sharing.bulkLifetime.)
  for (const action of ["reset-new", "archived-to-bin", "waiting-to-archived", "empty-bin"] as const) {
    notesRouter.post(`/${action}`, async (req: Request<object, object, { noteIds?: unknown } | undefined>, res) => {
      // Without noteIds, it's the Settings button: only a team's admins.
      if (req.body?.noteIds === undefined && accessOf(res) === "member") throw new RequestError(403, TEAM_ADMINS_ONLY);
      const count = await sharing.bulkLifetime(accountOf(res), action, req.body?.noteIds);
      if (count > 0) notifyChanged(req, res);
      res.json({ count });
    });
  }

  // Everything, in the save-file format, as a download (for manual backups).
  notesRouter.get("/download", forTeamAdmins, async (_req, res) => {
    const file = await notebookOf(res).backup();
    res.set("Cache-Control", "no-store");
    res.attachment(file.name);
    res.type("application/json").send(file.content);
  });

  app.use("/api/notes", notesRouter);

  // --- Images pasted into typed long details (images.ts) ---------------------

  const imagesRouter = express.Router();
  imagesRouter.use(requireSession(users, config.sessionSecret), withNotebook, forNotes);

  // Uploads an image (a JPEG, its id the start of its SHA-256 hash) into the user's own notebook. A note
  // saved with it in someone else's notebook (one shared with the user) has it copied there.
  imagesRouter.put("/:id", express.raw({ type: "image/jpeg", limit: IMAGE_MAX_BYTES + 1024 }), async (req: Request<{ id: string }>, res) => {
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    await saveImage(db, accountOf(res).id, req.params.id, bytes);
    res.json({ ok: true });
  });

  // An image. With `note` (a note the user can see whose details name it): from that note's notebook, which
  // may be someone else's; otherwise from the user's own. It never changes, so the browser keeps it.
  imagesRouter.get("/:id", async (req: Request<{ id: string }, unknown, unknown, { note?: string }>, res) => {
    const id = req.params.id;
    let ownerId = accountOf(res).id;
    if (req.query.note !== undefined) {
      const noteId = Number(req.query.note);
      if (!Number.isInteger(noteId)) throw new RequestError(404, "There is no such image.");
      const resolved = await sharing.resolve(accountOf(res).id, noteId);
      if (!imageIdsOf(resolved.note.detailsText).includes(id)) throw new RequestError(404, "There is no such image.");
      if (resolved.kind === "shared") ownerId = resolved.owner.id;
    }
    const bytes = await readImage(db, ownerId, id);
    if (!bytes) throw new RequestError(404, "There is no such image.");
    res.set("Cache-Control", "private, max-age=31536000, immutable");
    res.type("image/jpeg").send(bytes);
  });

  app.use("/api/images", imagesRouter);

  // --- Categories (and their tags) ------------------------------------------

  const categoriesRouter = express.Router();
  categoriesRouter.use(requireSession(users, config.sessionSecret), withNotebook, forTeamAdmins);

  categoriesRouter.post("/", async (req, res) => {
    const category = await notebookOf(res).addCategory(req.body);
    notifyChanged(req, res);
    res.status(201).json((await sharing.withSharedOut(accountOf(res).id, [category]))[0]);
  });

  // The categories' order (the settings page's up and down buttons). Before "/:id", which would match it.
  categoriesRouter.put("/order", async (req, res) => {
    const categories = await notebookOf(res).reorderCategories(req.body);
    notifyChanged(req, res);
    // Shared tags keep their sharing icons.
    res.json(await sharing.withSharedOut(accountOf(res).id, categories));
  });

  // A Personal notebook's custom Active states (see Specs/lifetime.md): every one, in order. Returns the Lifetime category.
  categoriesRouter.put("/lifetime-states", async (req, res) => {
    if (isTeam(accountOf(res))) {
      res.status(403).json({ error: "Custom Active states are only for Personal notebooks." });
      return;
    }
    const lifetime = await notebookOf(res).setLifetimeStates(req.body);
    notifyChanged(req, res);
    res.json(lifetime);
  });

  categoriesRouter.put("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no category with id ${req.params.id}.` });
      return;
    }
    const category = await notebookOf(res).updateCategory(id, req.body);
    notifyChanged(req, res);
    // Deleted tags are no longer shared, and notes left without a tag shared with their creators go back to them.
    notifyUsers(await sharing.pruneDeletedTags(accountOf(res).id));
    notifyUsers(await sharing.reconcileAway(accountOf(res).id));
    res.json((await sharing.withSharedOut(accountOf(res).id, [category]))[0]);
  });

  // Deletes a category: its tags come off every note and out of every tab's filter, and their shares end.
  categoriesRouter.delete("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no category with id ${req.params.id}.` });
      return;
    }
    await notebookOf(res).deleteCategory(id);
    notifyChanged(req, res);
    // Its tags are no longer shared: the people they were shared with are told, and their pages reload.
    notifyUsers(await sharing.pruneDeletedTags(accountOf(res).id));
    notifyUsers(await sharing.reconcileAway(accountOf(res).id));
    res.json({ ok: true });
  });

  app.use("/api/categories", categoriesRouter);

  // --- Sharing tags ---------------------------------------------------------------

  // Mounted at /api, so the session check is on each route (a router-wide one would catch every /api request).
  const sharingRouter = express.Router();
  const signedIn = [
    requireSession(users, config.sessionSecret),
    withNotebook,
    (_req: Request, res: Response, next: NextFunction) => {
      if (accessOf(res) !== "own") throw new RequestError(400, "Teams can't share tags yet.");
      next();
    },
  ];

  /** The tag id in the address. */
  const tagIdOf = (req: Request<{ id: string }>): number => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new RequestError(404, `There is no tag with id ${req.params.id}.`);
    return id;
  };

  // Who one of your tags is shared with.
  sharingRouter.get("/tags/:id/shares", ...signedIn, async (req: Request<{ id: string }>, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await sharing.sharesOfTag(userOf(res).id, tagIdOf(req)));
  });

  // Replaces who one of your tags is shared with. Their pages reload to show the change, and so do all
  // of yours (this one too), for the sharing icons on the tag's pills. Someone new is emailed to ask first.
  sharingRouter.put("/tags/:id/shares", ...signedIn, async (req: Request<{ id: string }>, res) => {
    const { shares, changed, toAsk } = await sharing.setSharesOfTag(userOf(res), tagIdOf(req), req.body, shareInvites.asksNewPeople);
    // Notes whose creators no longer have the tag lose it, and go back to them if it was their last.
    const moved = await sharing.reconcileAway(userOf(res).id, [tagIdOf(req)]);
    notifyUsers([...new Set([...changed, ...moved, userOf(res).id])]);
    const asked = new Set(shareInvites.asksNewPeople ? toAsk.map((user) => user.id) : []);
    res.json(shares.map((share) => (asked.has(share.userId) ? { ...share, asked: true } : share)));
    shareInvites.ask(req, userOf(res), toAsk).catch((error: unknown) => console.error("Couldn't ask about sharing:", error));
  });

  // People you're linked with by sharing (either way), for choosing who to share with.
  sharingRouter.get("/shares/people", ...signedIn, async (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await sharing.people(userOf(res).id));
  });

  // Your own order and colours for the tags shared with you.
  sharingRouter.put("/shared-tags", ...signedIn, async (req, res) => {
    const category = await sharing.setSharedTagLayout(userOf(res).id, req.body);
    notifyChanged(req, res);
    res.json(category ?? null);
  });

  // Stops seeing a tag shared with you; its owner is emailed. All your pages reload (this one too), and theirs.
  sharingRouter.delete("/shared-tags/:id", ...signedIn, async (req: Request<{ id: string }>, res) => {
    const { owner, tagName } = await sharing.leaveSharedTag(userOf(res).id, tagIdOf(req));
    // The user's notes with the tag lose it, and come back if it was their last.
    await sharing.reconcileAway(owner.id, [tagIdOf(req)]);
    notifyUsers([userOf(res).id, owner.id]);
    res.json({ ok: true });
    shareInvites.tellOwnerLeft(owner, userOf(res), tagName);
  });

  app.use("/api", sharingRouter);

  // --- Tabs (saved filters) -------------------------------------------------

  const tabsRouter = express.Router();
  tabsRouter.use(requireSession(users, config.sessionSecret), withNotebook, (req, res, next) => {
    // Placing notes on a whiteboard, and its labels and rectangles, are part of the notes page: anyone in the team.
    // The tabs themselves are Settings: only its team admins.
    if (/^\/[^/]+\/whiteboard/.test(req.path)) forNotes(req, res, next);
    else forTeamAdmins(req, res, next);
  });

  tabsRouter.post("/", async (req, res) => {
    const tab = await notebookOf(res).addTab(
      req.body,
      await sharing.sharedCategories(accountOf(res).id),
      await sharing.sharedNoteIds(accountOf(res).id, true),
    );
    notifyChanged(req, res);
    res.status(201).json(tab);
  });

  // Where the built-in "All" tab shows. Before "/:id", which would match it.
  tabsRouter.put("/all", async (req, res) => {
    const settings = await notebookOf(res).setAllTab(req.body);
    notifyChanged(req, res);
    res.json(settings);
  });

  // The tabs' order (the settings page's up and down buttons). Before "/:id", which would match it.
  tabsRouter.put("/order", async (req, res) => {
    const tabs = await notebookOf(res).reorderTabs(req.body);
    notifyChanged(req, res);
    res.json(tabs);
  });

  tabsRouter.put("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no tab with id ${req.params.id}.` });
      return;
    }
    const tab = await notebookOf(res).updateTab(
      id,
      req.body,
      await sharing.sharedCategories(accountOf(res).id),
      await sharing.sharedNoteIds(accountOf(res).id, true),
    );
    notifyChanged(req, res);
    res.json(tab);
  });


  // Whiteboard tabs (Specs/whiteboard.md): placing or moving a note on the board, and benching it.
  // Neither is in the History.
  const whiteboardIds = (req: Request<{ id: string; noteId: string }>, res: Response): { tabId: number; noteId: number } | undefined => {
    const tabId = Number(req.params.id);
    const noteId = Number(req.params.noteId);
    if (!/^\d+$/.test(req.params.id)) res.status(404).json({ error: `There is no tab with id ${req.params.id}.` });
    else if (!/^\d+$/.test(req.params.noteId)) res.status(404).json({ error: `There is no note with id ${req.params.noteId}.` });
    else return { tabId, noteId };
    return undefined;
  };

  tabsRouter.put("/:id/whiteboard/:noteId", async (req: Request<{ id: string; noteId: string }>, res) => {
    const ids = whiteboardIds(req, res);
    if (!ids) return;
    const placed = await notebookOf(res).placeOnWhiteboard(ids.tabId, ids.noteId, req.body, await sharing.sharedNoteIds(accountOf(res).id));
    notifyChanged(req, res);
    res.json(placed);
  });

  tabsRouter.delete("/:id/whiteboard/:noteId", async (req: Request<{ id: string; noteId: string }>, res) => {
    const ids = whiteboardIds(req, res);
    if (!ids) return;
    await notebookOf(res).benchFromWhiteboard(ids.tabId, ids.noteId);
    notifyChanged(req, res);
    res.json({ ok: true });
  });

  // Text labels on a whiteboard tab's board: added or changed (the whole label), and deleted. Not in the History.
  // (The tab's id is read the same way for its rectangles, below.)
  const labelTabId = (req: Request<{ id: string }>, res: Response): number | undefined => {
    if (/^\d+$/.test(req.params.id)) return Number(req.params.id);
    res.status(404).json({ error: `There is no tab with id ${req.params.id}.` });
    return undefined;
  };

  tabsRouter.put("/:id/whiteboard-labels/:labelId", async (req: Request<{ id: string; labelId: string }>, res) => {
    const tabId = labelTabId(req, res);
    if (tabId === undefined) return;
    const label = await notebookOf(res).saveWhiteboardLabel(tabId, req.params.labelId, req.body);
    notifyChanged(req, res);
    res.json(label);
  });

  tabsRouter.delete("/:id/whiteboard-labels/:labelId", async (req: Request<{ id: string; labelId: string }>, res) => {
    const tabId = labelTabId(req, res);
    if (tabId === undefined) return;
    await notebookOf(res).deleteWhiteboardLabel(tabId, req.params.labelId);
    notifyChanged(req, res);
    res.json({ ok: true });
  });

  // Rectangles on a whiteboard tab's board: added or changed (the whole rectangle), and deleted. Not in the History.
  tabsRouter.put("/:id/whiteboard-rects/:rectId", async (req: Request<{ id: string; rectId: string }>, res) => {
    const tabId = labelTabId(req, res);
    if (tabId === undefined) return;
    const rect = await notebookOf(res).saveWhiteboardRect(tabId, req.params.rectId, req.body);
    notifyChanged(req, res);
    res.json(rect);
  });

  tabsRouter.delete("/:id/whiteboard-rects/:rectId", async (req: Request<{ id: string; rectId: string }>, res) => {
    const tabId = labelTabId(req, res);
    if (tabId === undefined) return;
    await notebookOf(res).deleteWhiteboardRect(tabId, req.params.rectId);
    notifyChanged(req, res);
    res.json({ ok: true });
  });

  tabsRouter.delete("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no tab with id ${req.params.id}.` });
      return;
    }
    await notebookOf(res).deleteTab(id);
    notifyChanged(req, res);
    res.json({ ok: true });
  });

  app.use("/api/tabs", tabsRouter);

  // --- Templates (Specs/templates.md) -------------------------------------------

  const templatesRouter = express.Router();
  // Managing templates is Settings: only a team's team admins.
  templatesRouter.use(requireSession(users, config.sessionSecret), withNotebook, forTeamAdmins);

  templatesRouter.post("/", async (req, res) => {
    const template = await notebookOf(res).addTemplate(req.body);
    notifyChanged(req, res);
    res.status(201).json(template);
  });

  templatesRouter.put("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new RequestError(404, `There is no template with id ${req.params.id}.`);
    const template = await notebookOf(res).updateTemplate(id, req.body);
    notifyChanged(req, res);
    res.json(template);
  });

  templatesRouter.delete("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new RequestError(404, `There is no template with id ${req.params.id}.`);
    await notebookOf(res).deleteTemplate(id);
    notifyChanged(req, res);
    res.json({ ok: true });
  });

  app.use("/api/templates", templatesRouter);

  // --- Reminders (Web Push) ---------------------------------------------------

  const pushRouter = express.Router();
  pushRouter.use(requireSession(users, config.sessionSecret));

  // The server's public key, which the browser needs to subscribe.
  pushRouter.get("/key", (_req, res) => {
    res.json({ publicKey: push.publicKey() });
  });

  pushRouter.post("/subscribe", async (req, res) => {
    await push.subscribe(userOf(res).id, req.body);
    res.json({ ok: true });
  });

  pushRouter.post("/unsubscribe", async (req, res) => {
    await push.unsubscribe(userOf(res).id, req.body);
    res.json({ ok: true });
  });

  // The settings page's "Send test": replies with how many devices it reached.
  pushRouter.post("/test", async (_req, res) => {
    res.json({ count: await push.sendTest(userOf(res).id) });
  });

  app.use("/api/push", pushRouter);

  // --- History ----------------------------------------------------------------

  const historyRouter = express.Router();
  // Undo is the notes page's (anyone in the team); the History page and going back are Settings (its team admins).
  historyRouter.use(requireSession(users, config.sessionSecret), withNotebook, forNotes);

  historyRouter.get("/", forTeamAdmins, async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await notebookOf(res).history(req.query.before, req.query.limit));
  });

  historyRouter.post("/revert", forTeamAdmins, async (req, res) => {
    const result = await notebookOf(res).revert(req.body);
    notifyChanged(req, res);
    // Going back past a tag's creation ends its shares, and notes left without a tag shared with their creators go back.
    notifyUsers(await sharing.pruneDeletedTags(accountOf(res).id));
    notifyUsers(await sharing.reconcileAway(accountOf(res).id));
    res.json(result);
  });

  // Undo and Redo on the notes page: undoes changes this user made together (see Specs/undo.md).
  historyRouter.post("/undo", async (req, res) => {
    await sharing.undo(accountOf(res), req.body);
    notifyChanged(req, res);
    const reply: UndoReply = { changes: actingUser.getStore()?.madeChanges ?? [] };
    res.json(reply);
  });

  app.use("/api/history", historyRouter);

  // --- End-to-end tests only -------------------------------------------------

  // Puts the data back to the seed the tests send. Only exists when the tests start the server
  // (NWSNOTES_TEST=1, never in production), so it can't be called on the live site.
  // The test endpoints work on the logged-in user's notebook, apart from the reset (which goes back to
  // only user 1, so it's always theirs).
  if (config.testMode && !config.production) {
    const testSession = [requireSession(users, config.sessionSecret), withNotebook];
    app.post("/api/test/reset", async (req, res) => {
      db.simulateOutage = false;
      await notebooks.resetForTests(config.adminLoginName ?? DEV_ADMIN_LOGIN_NAME, hashPassword(DEV_PASSWORD));
      await sharing.resetForTests();
      teams.resetForTests();
      await (await notebooks.for(ADMIN_ID)).resetTo(JSON.stringify(req.body));
      await push.forgetAllDevices();
      sms?.resetForTests();
      await alexa?.resetForTests();
      commands?.resetForTests();
      mailer?.resetForTests();
      await google?.resetForTests();
      fakeGoogle?.reset();
      passwordResets.resetForTests();
      serverLog.clear();
      res.json({ ok: true });
    });
    // Writes an error or warning to the server's log, as if something had gone wrong; with `fail`, the
    // request itself fails (a 500), as a bug in a route would.
    app.post("/api/test/server-log", (req: Request<object, object, { level?: unknown; message?: unknown; fail?: unknown }>, res) => {
      const message = typeof req.body?.message === "string" ? req.body.message : "Test error";
      if (req.body?.fail === true) throw new Error(message);
      if (req.body?.level === "warning") console.warn(message);
      else console.error(message);
      res.json({ ok: true });
    });
    // The emails that would have been sent to the logged-in user's login email (Brevo isn't reached from the
    // tests), or with `?to=`, to any address (e.g. one with no account, which should have been sent none).
    app.get("/api/test/emails", (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (typeof req.query.to === "string") res.json(mailer?.emailsForTests(req.query.to) ?? []);
      else next();
    });
    app.get("/api/test/emails", requireSession(users, config.sessionSecret), (_req, res) => {
      res.json(mailer?.emailsForTests(userOf(res).loginName) ?? []);
    });
    // A forgotten-password link's token, with any expiry (`expires`, ms since 1970), to test one that has expired.
    app.post("/api/test/password-reset-token", (req: Request<object, object, { loginName?: unknown; expires?: unknown } | undefined>, res) => {
      res.json({ token: passwordResets.tokenForTests(req.body?.loginName, req.body?.expires) });
    });
    // Replaces the logged-in browser's session cookie with one made at `issuedAt` (ms since 1970), for a login
    // at `loginAt` (default: the current cookie's), to test sessions that have gone unused or are near the
    // absolute limit. The browser is told to keep it for long enough that the server is what refuses it.
    app.post(
      "/api/test/session-cookie",
      requireSession(users, config.sessionSecret),
      (req: Request<object, object, { issuedAt?: unknown; loginAt?: unknown } | undefined>, res) => {
        const current = readSessionToken(readCookie(req, SESSION_COOKIE), config.sessionSecret)!;
        const issuedAt = Number(req.body?.issuedAt);
        const loginAt = req.body?.loginAt === undefined ? current.loginAt : Number(req.body.loginAt);
        if (!Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(loginAt)) {
          res.status(400).json({ error: "issuedAt and loginAt must be times in ms." });
          return;
        }
        const user = userOf(res);
        withoutSessionCookie(res);
        res.cookie(SESSION_COOKIE, createSessionToken(config.sessionSecret, user.id, user.sessionVersion, issuedAt, loginAt), {
          ...cookieOptions,
          maxAge: 365 * 24 * 60 * 60 * 1000,
        });
        res.json({ loginAt });
      },
    );
    // The notifications that would have been sent to the logged-in user (push services can't be reached from the tests).
    app.get("/api/test/notifications", requireSession(users, config.sessionSecret), (_req, res) => {
      res.set("Cache-Control", "no-store");
      res.json(push.notificationsForTests(userOf(res).id));
    });
    // Loads the data again from the database, as a restart would.
    app.post("/api/test/reload", ...testSession, async (_req, res) => {
      await notebookOf(res).reloadForTests();
      res.json({ ok: true });
    });
    // The daily clear-out of the logged-in user's Bin, now, as if it were `now` (an ISO time; default: really now).
    app.post("/api/test/empty-expired-bin", ...testSession, async (req: Request<object, object, { now?: unknown } | undefined>, res) => {
      const now = typeof req.body?.now === "string" ? new Date(req.body.now) : new Date();
      const count = await notebookOf(res).emptyExpiredBin(binDaysOf(accountOf(res)), now);
      if (count > 0) notebooks.onDailyChange?.(accountOf(res).id);
      res.json({ count });
    });
    // The daily check of the logged-in user's New notes, now, as if it were `now` (an ISO time; default: really now).
    app.post("/api/test/new-to-active", ...testSession, async (req: Request<object, object, { now?: unknown } | undefined>, res) => {
      const now = typeof req.body?.now === "string" ? new Date(req.body.now) : new Date();
      const count = await notebookOf(res).newToActive(newDaysOf(accountOf(res)), now);
      if (count > 0) notebooks.onDailyChange?.(accountOf(res).id);
      res.json({ count });
    });
    // Sends the reminders of notes that have fallen due now, rather than at the next minute's check.
    app.post("/api/test/check-reminders", async (_req, res) => {
      await push.checkDueForTests();
      res.json({ ok: true });
    });
    // Google Calendar: syncs the logged-in user now (as the 5-minute check would), and waits until no sync is running.
    app.post("/api/test/google-sync", ...testSession, async (_req, res) => {
      await google?.syncNowForTests(userOf(res).id);
      res.json({ ok: true });
    });
    app.post("/api/test/google-idle", async (_req, res) => {
      await google?.idle();
      res.json({ ok: true });
    });
    // Makes the database unreachable (or reachable again), to test what the app does then.
    app.post("/api/test/database", (req: Request<object, object, { reachable?: unknown }>, res) => {
      db.simulateOutage = req.body?.reachable === false;
      res.json({ ok: true });
    });
  }

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Unknown API address." });
  });

  // --- Website --------------------------------------------------------------

  const indexFile = path.join(config.publicDir, "index.html");
  if (existsSync(indexFile)) {
    app.use(express.static(config.publicDir, { index: "index.html" }));
    // A help page that doesn't exist gets a "page not found" help page, not the app.
    const docsNotFound = path.join(config.publicDir, "docs", "404.html");
    app.get(["/docs", "/docs/{*path}"], (_req, res) => res.status(404).sendFile(docsNotFound));
    // Any other page address gets the website, which decides what to show.
    app.get("/{*path}", (_req, res) => res.sendFile(indexFile));
  } else {
    app.get("/", (_req, res) => {
      res.type("text").send("API is running. In development, open the website via Vite (npm run dev).");
    });
  }

  // --- Errors ---------------------------------------------------------------

  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    const status =
      typeof error === "object" && error !== null && "status" in error && typeof error.status === "number"
        ? error.status
        : 500;
    // The server's own failures are kept for the admin's "Server errors" page; refused requests (4xx) aren't.
    if (status >= 500) {
      const user = res.locals.user as User | undefined;
      serverLog.error({ request: `${req.method} ${req.originalUrl.split("?")[0]}`, userId: user?.id }, error);
    } else {
      serverLog.printOnly(error);
    }
    const message = error instanceof Error ? error.message : String(error);
    // A save naming images the server doesn't have says which, so the app can upload them and try again.
    if (error instanceof MissingImagesError) {
      res.status(status).json(error.body());
      return;
    }
    res.status(status).json({ error: status === 500 ? `Server error: ${message}` : message });
  });

  return app;
}

/**
 * The port-80 app: answers Let's Encrypt certificate checks and sends everything else to HTTPS.
 * If there is no certificate yet, it says so instead of redirecting.
 */
export function createHttpApp(config: Config, hasCertificate: boolean) {
  const app = express();
  app.disable("x-powered-by");
  if (config.acmeDir) {
    app.use("/.well-known/acme-challenge", express.static(path.join(config.acmeDir, ".well-known/acme-challenge")));
  }
  app.use((req, res) => {
    if (!hasCertificate) {
      res.status(503).type("text").send("nwsnotes is running, but the HTTPS certificate hasn't been set up yet.");
      return;
    }
    // Straight to the site's own address where redirectToSiteHost() would send the page anyway.
    const host = shouldMoveToSiteHost(config, req) ? config.siteHost! : (req.headers.host ?? "").replace(/:\d+$/, "");
    const port = config.httpsPort === 443 ? "" : `:${config.httpsPort}`;
    res.redirect(301, `https://${host}${port}${req.originalUrl}`);
  });
  return app;
}

/** True for a page (not the API) asked for under a name other than the site's own, e.g. the old nwsnotes.duckdns.org. */
function shouldMoveToSiteHost(config: Config, req: Request) {
  if (!config.siteHost) return false;
  const host = (req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
  // Only pages: the API (Twilio's webhook, an app installed from the old address) keeps working under any name.
  return host !== config.siteHost && (req.method === "GET" || req.method === "HEAD") && !req.path.startsWith("/api/");
}

/** Sends pages asked for under another name (www., the old duckdns address) to the site's own address. */
function redirectToSiteHost(config: Config) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!shouldMoveToSiteHost(config, req)) return next();
    const port = config.httpsPort === 443 ? "" : `:${config.httpsPort}`;
    res.redirect(301, `https://${config.siteHost}${port}${req.originalUrl}`);
  };
}
