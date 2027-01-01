import type { Request, Express } from "express";
import { DEV_ADMIN_LOGIN_NAME, DEV_PASSWORD } from "../config.js";
import { SESSION_COOKIE, createSessionToken, hashPassword, readCookie, readSessionToken, userOf } from "../auth.js";
import { notebookOf, accountOf } from "../requestAccount.js";
import { ADMIN_ID, binDaysOf, newDaysOf } from "../users.js";
import { serverLog } from "../serverLog.js";
import type { RouteContext } from "./context.js";

/**
 * Adds the /api/test/* endpoints, for the end-to-end tests only: the caller adds them only when the tests
 * start the server (NWSNOTES_TEST=1, never in production), so they can't be called on the live site.
 *
 * /api/test/reset puts the data back to the seed the tests send. The others work on the logged-in user's
 * notebook, apart from the reset (which goes back to only user 1, so it's always theirs).
 */
export function addTestRoutes(
  app: Express,
  {
    config,
    db,
    notebooks,
    teams,
    push,
    sharing,
    mailer,
    sms,
    google,
    fakeGoogle,
    alexa,
    commands,
    passwordResets,
    loginLinks,
    sessionCookies,
    loggedIn,
    withNotebook,
  }: RouteContext,
): void {
  const testSession = [loggedIn, withNotebook];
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
    loginLinks.resetForTests();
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
  app.get("/api/test/emails", loggedIn, (_req, res) => {
    res.json(mailer?.emailsForTests(userOf(res).loginName) ?? []);
  });
  // A forgotten-password link's token, with any expiry (`expires`, ms since 1970), to test one that has expired.
  app.post("/api/test/password-reset-token", (req: Request<object, object, { loginName?: unknown; expires?: unknown } | undefined>, res) => {
    res.json({ token: passwordResets.tokenForTests(req.body?.loginName, req.body?.expires) });
  });
  // Makes an account's waiting login link and code `byMs` older (ms), to test one that has run out.
  app.post("/api/test/login-link-age", (req: Request<object, object, { loginName?: unknown; byMs?: unknown } | undefined>, res) => {
    loginLinks.ageForTests(req.body?.loginName, req.body?.byMs);
    res.json({ ok: true });
  });
  // Makes a guest invite `byMs` older (ms), to test one that has run out, or Resend after its hour.
  app.post("/api/test/guest-invite-age", async (req: Request<object, object, { inviteId?: unknown; byMs?: unknown } | undefined>, res) => {
    await teams.ageInviteForTests(req.body?.inviteId, req.body?.byMs);
    res.json({ ok: true });
  });
  // Replaces the logged-in browser's session cookie with one made at `issuedAt` (ms since 1970), for a login
  // at `loginAt` (default: the current cookie's), to test sessions that have gone unused or are near the
  // absolute limit. The browser is told to keep it for long enough that the server is what refuses it.
  app.post(
    "/api/test/session-cookie",
    loggedIn,
    (req: Request<object, object, { issuedAt?: unknown; loginAt?: unknown } | undefined>, res) => {
      const current = readSessionToken(readCookie(req, SESSION_COOKIE), config.sessionSecret)!;
      const issuedAt = Number(req.body?.issuedAt);
      const loginAt = req.body?.loginAt === undefined ? current.loginAt : Number(req.body.loginAt);
      if (!Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(loginAt)) {
        res.status(400).json({ error: "issuedAt and loginAt must be times in ms." });
        return;
      }
      const user = userOf(res);
      sessionCookies.withoutSessionCookie(res);
      res.cookie(SESSION_COOKIE, createSessionToken(config.sessionSecret, user.id, user.sessionVersion, issuedAt, loginAt), {
        ...sessionCookies.cookieOptions,
        maxAge: 365 * 24 * 60 * 60 * 1000,
      });
      res.json({ loginAt });
    },
  );
  // The notifications that would have been sent to the logged-in user (push services can't be reached from the tests).
  app.get("/api/test/notifications", loggedIn, (_req, res) => {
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
