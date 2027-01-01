import express, { type Request, type Router } from "express";
import { RequestError } from "../errors.js";
import { userOf } from "../auth.js";
import { accountConfirmedEmail } from "../accountEmail.js";
import type { RouteContext } from "./context.js";

/** /api/users: managing users and account requests (the admin only). */
export function usersRoutes({ config, users, teams, live, mailer, loggedIn, notifyAdmins }: RouteContext): Router {
  const router = express.Router();
  router.use(loggedIn, (_req, res, next) => {
    if (!userOf(res).admin) throw new RequestError(403, "Only the admin can manage users.");
    next();
  });

  // `changesSince`: where "today and the 6 days before" starts in the admin's time zone (their midnight 6 days
  // ago). Without it (or if it isn't a date), the last 7 days from now.
  router.get("/", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const asked = typeof req.query.changesSince === "string" ? new Date(req.query.changesSince) : undefined;
    const since = asked && !Number.isNaN(asked.getTime()) ? asked : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    // A guest's teams are shown with them (see "Guests" in Specs/teams.md).
    const summaries = await users.summaries(since);
    res.json(await Promise.all(summaries.map(async (summary) => (summary.guest ? { ...summary, guestTeams: (await teams.teamsOf(summary.id)).map((team) => team.displayName) } : summary))));
  });

  // The whole database's size, for the users page.
  router.get("/database-size", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ bytes: await users.databaseBytes() });
  });

  // Account requests from the sign-up page, waiting to be confirmed or declined.
  router.get("/requests", (_req, res) => {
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
  router.post("/requests/:id/confirm", async (req: Request<{ id: string }>, res) => {
    // A guest's request makes them a full account, and a member of their teams (see "Guests" in Specs/teams.md).
    const { user, teamIds } = await teams.confirmAccountRequest(requestIdOf(req));
    notifyAdmins();
    // Their own pages, and the pages of everyone in the teams they joined, show the change.
    const told = new Set([user.id]);
    for (const teamId of teamIds) for (const id of await teams.memberIds(teamId)) told.add(id);
    for (const id of told) live.notifyChanged(id, undefined);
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

  router.delete("/requests/:id", async (req: Request<{ id: string }>, res) => {
    await users.declineRequest(requestIdOf(req));
    notifyAdmins();
    res.json({ ok: true });
  });

  router.post("/", async (req, res) => {
    const { user, password } = await users.create(req.body);
    res.status(201).json({ user: users.summary(user), password });
  });

  /** The user id in the address, which must be a user. */
  const userIdOf = (req: Request<{ id: string }>): number => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || !users.byId(id)) throw new RequestError(404, `There is no user with id ${req.params.id}.`);
    return id;
  };

  router.put("/:id", async (req: Request<{ id: string }>, res) => {
    const id = userIdOf(req);
    if (id === userOf(res).id && (req.body as { disabled?: unknown } | undefined)?.disabled === true) {
      throw new RequestError(400, "You can't turn off your own account.");
    }
    const { user, loggedOut } = await users.update(id, req.body);
    if (loggedOut) live.logOut(id);
    res.json(users.summary(user, (await users.noteStats(id)).get(id)));
  });

  router.post("/:id/reset-password", async (req: Request<{ id: string }>, res) => {
    const id = userIdOf(req);
    if (id === userOf(res).id) throw new RequestError(400, "Change your own password from Settings instead.");
    const password = await users.resetPassword(id);
    live.logOut(id);
    res.json({ password });
  });

  return router;
}
