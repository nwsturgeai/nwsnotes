import express, { type Response, type Router } from "express";
import { CONNECTION_ID_HEADER } from "@nwsnotes/shared";
import { userOf } from "../auth.js";
import { accountOf, forTeamAdmins } from "../requestAccount.js";
import { isTeam, noteStatsOf, type Account } from "../users.js";
import type { RouteContext } from "./context.js";

/** /api/me: the logged-in user, and their own settings (or, for some, a team's). */
export function meRoutes({
  users,
  teams,
  live,
  sharing,
  passwordResets,
  emailChanges,
  sessionCookies,
  loggedIn,
  withAccount,
  notifyUsers,
}: RouteContext): Router {
  const router = express.Router();
  router.use(loggedIn);

  router.get("/", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ ...users.me(userOf(res)), teams: await teams.teamsOf(userOf(res).id) });
  });

  // Your number of notes and the space they take, for the top of Settings (or a team's, for its team admins).
  router.get("/stats", withAccount, forTeamAdmins, async (_req, res) => {
    const id = accountOf(res).id;
    res.set("Cache-Control", "no-store");
    res.json(noteStatsOf(accountOf(res), (await users.noteStats(id)).get(id)));
  });

  /** The answer to changing a Lifetime setting: the person's `Me`, or the team's summary. */
  const settingsAnswer = async (res: Response, account: Account) =>
    isTeam(account) ? (await teams.list(userOf(res), userOf(res).admin)).find((team) => team.id === account.id) : users.me(account);

  // Changing your own password: this browser gets a fresh cookie and stays logged in; the others are logged out.
  router.put("/password", async (req, res) => {
    const user = await users.changeOwnPassword(userOf(res).id, req.body);
    sessionCookies.startSession(res, user);
    live.logOut(user.id, req.get(CONNECTION_ID_HEADER));
    res.json({ ok: true });
    passwordResets.passwordChanged(req, user, "settings");
  });

  // Changing your own display name or initials: your other pages, and the pages of everyone you share with, show them without a reload.
  router.put("/account", async (req, res) => {
    const user = await users.changeOwnAccount(userOf(res).id, req.body);
    live.notifyChanged(user.id, req.get(CONNECTION_ID_HEADER));
    notifyUsers(sharing.recipientsOf(user.id));
    res.json(users.me(user));
  });

  // How many days your notes stay in the Bin before they're deleted (the daily clear-out uses it).
  router.put("/bin-days", withAccount, forTeamAdmins, async (req, res) => {
    const account = await users.changeOwnBinDays(accountOf(res).id, req.body);
    live.notifyChanged(account.id, req.get(CONNECTION_ID_HEADER));
    res.json(await settingsAnswer(res, account));
  });

  // How many days your new notes stay New before they become Active (the daily check uses it).
  router.put("/new-days", withAccount, forTeamAdmins, async (req, res) => {
    const account = await users.changeOwnNewDays(accountOf(res).id, req.body);
    live.notifyChanged(account.id, req.get(CONNECTION_ID_HEADER));
    res.json(await settingsAnswer(res, account));
  });

  // How many hours back your "Created recently" and "Modified recently" filters look.
  router.put("/recent-hours", withAccount, forTeamAdmins, async (req, res) => {
    const account = await users.changeOwnRecentHours(accountOf(res).id, req.body);
    live.notifyChanged(account.id, req.get(CONNECTION_ID_HEADER));
    res.json(await settingsAnswer(res, account));
  });

  // Asking to change your own login email: a link is emailed to the new one, and nothing changes until it's opened.
  router.post("/email", emailChanges.askLimiter(), async (req, res) => {
    const loginName = await emailChanges.ask(req, userOf(res));
    res.json({ loginName });
  });

  return router;
}
