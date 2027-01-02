import { existsSync } from "node:fs";
import path from "node:path";
import compression from "compression";
import express, { type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { CONNECTION_ID_HEADER } from "@nwsnotes/shared";
import { ALEXA_TEST_CERTS, ALEXA_TEST_CERT_PATH } from "./fakeAlexa.js";
import { ApiNotes } from "./apiNotes.js";
import type { AppDependencies } from "./appDependencies.js";
import { SESSION_COOKIE, readCookie, refreshedSessionToken, requireSession, sessionMaxMsOf, validSession } from "./auth.js";
import type { Config } from "./config.js";
import { actingUser } from "./context.js";
import { EmailChanges } from "./emailChange.js";
import { RequestError } from "./errors.js";
import { MissingImagesError } from "./images.js";
import { LoginLinks } from "./loginLinks.js";
import { PasswordResets } from "./passwordReset.js";
import { accountOf, guestsOnlyWhereAllowed, makeAccountMiddleware } from "./requestAccount.js";
import { addAccountRequestRoutes } from "./routes/accountRequests.js";
import { categoriesRoutes } from "./routes/categories.js";
import type { RouteContext } from "./routes/context.js";
import { historyRoutes } from "./routes/history.js";
import { imagesRoutes } from "./routes/images.js";
import { addLoginRoutes } from "./routes/login.js";
import { meRoutes } from "./routes/me.js";
import { notesRoutes } from "./routes/notes.js";
import { pushRoutes } from "./routes/push.js";
import { serverLogRoutes } from "./routes/serverLog.js";
import { tabsRoutes } from "./routes/tabs.js";
import { tagSharingRoutes } from "./routes/tagSharing.js";
import { templatesRoutes } from "./routes/templates.js";
import { addTestRoutes } from "./routes/test.js";
import { usersRoutes } from "./routes/users.js";
import { serverLog } from "./serverLog.js";
import { makeSessionCookies } from "./sessionCookies.js";
import { ShareInvites } from "./shareInvite.js";
import { Teams } from "./teams.js";
import type { User } from "./users.js";

/** The main website + API app. */
export function createApp(dependencies: AppDependencies) {
  const { config, notebooks, live, db, sharing, sms, mailer, google, fakeGoogle, alexa, push } = dependencies;
  const users = notebooks.users;
  const passwordResets = new PasswordResets(config, users, live, mailer);
  const teams = new Teams(db, users, live, mailer, (req) => passwordResets.siteAddress(req), config.sessionSecret);
  const emailChanges = new EmailChanges(config, users, live, mailer, (req) => passwordResets.siteAddress(req));
  const shareInvites = new ShareInvites(config, users, sharing, live, mailer, (req) => passwordResets.siteAddress(req));
  const sessionCookies = makeSessionCookies(config);
  const logInAs: RouteContext["logInAs"] = async (req, res, user) => {
    await users.recordLogin(user.id);
    // This browser's other tabs were on the old cookie (maybe someone else's): they check who they're logged in as now.
    live.sessionEnded(readCookie(req, SESSION_COOKIE), req.get(CONNECTION_ID_HEADER));
    sessionCookies.startSession(res, user);
  };
  const loginLinks = new LoginLinks(
    config,
    users,
    mailer,
    (req) => passwordResets.siteAddress(req),
    logInAs,
    sessionCookies.cookieOptions,
  );
  loginLinks.guestCanLogIn = (user) => teams.isInAnyTeam(user.id);
  const loggedIn = requireSession(users, config.sessionSecret);
  const { withAccount, withNotebook } = makeAccountMiddleware(notebooks, users, teams);
  // A team's pages get its live updates only if the person may see its notes (the site admin, not in it, may not).
  live.canView = async (userId, accountId) => {
    const person = users.byId(userId);
    const access = person && (await teams.access(person, accountId));
    return access === "teamAdmin" || access === "member" || access === "guest";
  };

  /** Tells the account's other pages to reload, after a change. */
  const notifyChanged = (req: { get(name: string): string | undefined }, res: Response) => live.notifyChanged(accountOf(res).id, req.get(CONNECTION_ID_HEADER));
  /** Tells these users' pages to reload (their view of someone else's notes changed). */
  const notifyUsers = (ids: number[]) => {
    for (const id of ids) live.notifyChanged(id, undefined);
  };
  /** Tells the admins' open pages, so the "accounts waiting" icon comes and goes without a reload. */
  const notifyAdmins = () => {
    for (const id of users.adminIds()) live.notifyChanged(id, undefined);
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

  const context: RouteContext = {
    ...dependencies,
    users,
    teams,
    passwordResets,
    loginLinks,
    emailChanges,
    shareInvites,
    sessionCookies,
    logInAs,
    loggedIn,
    withAccount,
    withNotebook,
    notifyChanged,
    notifyUsers,
    notifyAdmins,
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

  // --- Adding notes from other apps, with an API token (see Specs/api.md) -----
  // Before the JSON parser, as it reads its own: even a request it refuses gets an answer pages on other
  // sites (an Outlook add-in) can read.

  const apiNotes = new ApiNotes(notebooks, sharing, live, push, config.sessionSecret, config.testMode);
  const apiRouters = apiNotes.routers();
  app.use(apiRouters.ingest);

  // Large enough for a long note's handwritten details: up to 10 pages of up to 2 MB each.
  app.use(express.json({ limit: "24mb" }));

  // --- Login / logout -------------------------------------------------------

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    // The end-to-end tests log in many times; the limit still applies everywhere else.
    limit: config.testMode ? 1000 : 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many login attempts. Please wait 15 minutes and try again." },
  });

  // Using the app extends the session (up to the absolute limit): once its cookie is a day old, any request
  // with it gets a fresh one. See "Sessions" in auth.ts.
  app.use("/api", (req, res, next) => {
    if (users.isReady()) {
      const valid = validSession(req, users, config.sessionSecret);
      const fresh = valid && refreshedSessionToken(valid.session, config.sessionSecret, Date.now(), sessionMaxMsOf(valid.user));
      if (fresh) sessionCookies.setSessionCookie(res, fresh);
    }
    next();
  });

  addLoginRoutes(app, loginLimiter, context);

  // --- Emailed links (public: a new password, logging in, and confirming things) ---

  app.use("/api/password-reset", passwordResets.router(loginLimiter));
  app.use("/api/login-link", loginLinks.router(loginLimiter));
  app.use("/api/email-change", emailChanges.router(loginLimiter));
  app.use("/api/share-invite", shareInvites.router(loginLimiter));
  app.use("/api/guest-invite", teams.joinRouter(loginLimiter, logInAs));

  // --- Asking for an account (the public sign-up page) ------------------------

  addAccountRequestRoutes(app, context);

  // --- Guests: only their teams' notes, the Teams page and their name (see "Guests" in Specs/teams.md) ---

  app.use("/api", guestsOnlyWhereAllowed(users, config.sessionSecret));

  // --- Adding notes by text message (only when it's set up) -----------------

  if (sms) {
    const { webhook, me } = sms.routers();
    app.use(webhook);
    app.use("/api/me/sms", me);
  }
  if (alexaRouters) app.use("/api/me/alexa", alexaRouters.me);
  app.use("/api/me/api-tokens", apiRouters.me);

  // --- Google Calendar (only when it's set up) ------------------------------

  if (google) app.use("/api/google", google.router(loggedIn));
  // Outside production, a fake Google, so connecting works without a Google account (see fakeGoogle.ts).
  if (fakeGoogle && !config.production) app.use("/api/test/google", fakeGoogle.router());

  // --- The app's own routes (each in its own file, in routes/) ----------------

  app.use("/api/me", meRoutes(context));
  app.use("/api/teams", loggedIn, teams.router());
  app.use("/api/server-log", serverLogRoutes(context));
  app.use("/api/users", usersRoutes(context));
  app.use("/api/notes", notesRoutes(context));
  app.use("/api/images", imagesRoutes(context));
  app.use("/api/categories", categoriesRoutes(context));
  app.use("/api", tagSharingRoutes(context));
  app.use("/api/tabs", tabsRoutes(context));
  app.use("/api/templates", templatesRoutes(context));
  app.use("/api/push", pushRoutes(context));
  app.use("/api/history", historyRoutes(context));
  // End-to-end tests only: never in production.
  if (config.testMode && !config.production) addTestRoutes(app, context);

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
    const extra = error instanceof RequestError ? error.extra : undefined;
    res.status(status).json({ ...extra, error: status === 500 ? `Server error: ${message}` : message });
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
