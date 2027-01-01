import type { Request, RequestHandler, Response } from "express";
import type { AlexaNotes } from "../alexa.js";
import type { Config } from "../config.js";
import type { Db } from "../db.js";
import type { DictatedCommands } from "../dictation.js";
import type { Mailer } from "../email.js";
import type { EmailChanges } from "../emailChange.js";
import type { FakeGoogle } from "../fakeGoogle.js";
import type { GoogleCalendar } from "../google.js";
import type { LiveUpdates } from "../live.js";
import type { Notebooks } from "../notebooks.js";
import type { PasswordResets } from "../passwordReset.js";
import type { PushReminders } from "../push.js";
import type { SessionCookies } from "../sessionCookies.js";
import type { ShareInvites } from "../shareInvite.js";
import type { Sharing } from "../sharing.js";
import type { SmsNotes } from "../sms.js";
import type { Teams } from "../teams.js";
import type { Users } from "../users.js";

/** What createApp gives the route files in this folder: each takes the parts it uses. */
export interface RouteContext {
  config: Config;
  db: Db;
  notebooks: Notebooks;
  users: Users;
  teams: Teams;
  live: LiveUpdates;
  push: PushReminders;
  sharing: Sharing;
  sms?: SmsNotes;
  mailer?: Mailer;
  google?: GoogleCalendar;
  fakeGoogle?: FakeGoogle;
  alexa?: AlexaNotes;
  commands?: DictatedCommands;
  passwordResets: PasswordResets;
  emailChanges: EmailChanges;
  shareInvites: ShareInvites;
  sessionCookies: SessionCookies;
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
