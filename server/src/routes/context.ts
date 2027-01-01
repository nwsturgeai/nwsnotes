import type { Request, RequestHandler, Response } from "express";
import type { AppDependencies } from "../appDependencies.js";
import type { EmailChanges } from "../emailChange.js";
import type { LogIn, LoginLinks } from "../loginLinks.js";
import type { PasswordResets } from "../passwordReset.js";
import type { SessionCookies } from "../sessionCookies.js";
import type { ShareInvites } from "../shareInvite.js";
import type { Teams } from "../teams.js";
import type { Users } from "../users.js";

/** What createApp gives the route files in this folder (its own dependencies, and what it makes from them): each takes the parts it uses. */
export interface RouteContext extends AppDependencies {
  users: Users;
  teams: Teams;
  passwordResets: PasswordResets;
  loginLinks: LoginLinks;
  emailChanges: EmailChanges;
  shareInvites: ShareInvites;
  sessionCookies: SessionCookies;
  /** Logs this browser in as the user, a new login (by password, or an emailed link or code). */
  logInAs: LogIn;
  /** Refuses the request unless someone is logged in (see requireSession). */
  loggedIn: RequestHandler;
  /** Finds the account the request is for (after loggedIn). */
  withAccount: RequestHandler;
  /** Finds the account the request is for and loads its notebook (after loggedIn). */
  withNotebook: RequestHandler;
  /** Tells the account's other pages to reload, after a change. */
  notifyChanged: (req: Pick<Request, "get">, res: Response) => void;
  /** Tells these users' pages to reload (their view of someone else's notes changed). */
  notifyUsers: (ids: number[]) => void;
  /** Tells the admins' open pages, so the "accounts waiting" icon comes and goes without a reload. */
  notifyAdmins: () => void;
}
