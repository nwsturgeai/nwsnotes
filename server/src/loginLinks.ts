import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import express, { type Request, type RequestHandler, type Response } from "express";
import rateLimit from "express-rate-limit";
import {
  LOGIN_CODE_EXPIRED,
  LOGIN_CODE_LENGTH,
  LOGIN_CODE_TOO_MANY,
  LOGIN_CODE_WRONG,
  LOGIN_LINK_MINUTES,
  LOGIN_LINK_PATH,
  LOGIN_LINKS_UNAVAILABLE,
  PASSWORD_LINK_NOT_WORKING,
  isValidLoginName,
  type LoginLinkRequest,
} from "@nwsnotes/shared";
import { loginLinkEmail } from "./accountEmail.js";
import { readCookie } from "./auth.js";
import type { Config } from "./config.js";
import { databaseUnreachable } from "./db.js";
import type { Mailer } from "./email.js";
import { RequestError } from "./errors.js";
import { TEST_CLIENT_HEADER } from "./passwordReset.js";
import { isGuest, type User, type Users } from "./users.js";

/** The cookie that says which ask this browser made, so a code only works in the browser that asked for it. */
export const LOGIN_ASK_COOKIE = "nwsnotes_login_ask";

const LINK_MS = LOGIN_LINK_MINUTES * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** At most this many emails to each account in an hour, and at least this long between two. */
const EMAILS_AN_HOUR = 5;
const EMAIL_GAP_MS = 60 * 1000;
/** The wrong code that ends an ask. */
const WRONG_CODES_ALLOWED = 5;

/** One account's waiting login link and code. Kept in memory only, so a restart forgets them. */
interface Ask {
  id: string;
  /** What this browser's LOGIN_ASK_COOKIE refers to. */
  ref: string;
  userId: number;
  /** The user's session version when asked: raising it (a password reset, say) ends the ask. */
  sessionVersion: number;
  code: string;
  expires: number;
  wrongCodes: number;
}

/** The parts of a request the site's address comes from. */
type AddressedRequest = Pick<Request, "protocol" | "get">;

/** Logs the request's browser in as this user (a new login), as POST /api/login does. */
export type LogIn = (req: Request<object, object, unknown>, res: Response, user: User) => Promise<void>;

function sign(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function same(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Logging in with an emailed link (see "Logging in with an emailed link" in Specs/users.md): the public
 * routes that email someone a link and a code, and log in with either. The link is
 * "<ask id>.<code>.<signature>", signed over "login-link.<ask id>.<code>.<user id>"; the browser that asked
 * gets a cookie, "login-ask.<ref>.<signature>", which the code must come with.
 */
export class LoginLinks {
  /** Whether a guest may log in (they're still in a team): set by createApp. */
  guestCanLogIn: (user: User) => Promise<boolean> = async () => true;
  /** Each account's waiting ask, by user id: a newer ask replaces an older one. */
  private asks = new Map<number, Ask>();
  /** When each account was emailed a link in the last hour, by user id. */
  private emailed = new Map<number, number[]>();

  constructor(
    private readonly config: Config,
    private readonly users: Users,
    private readonly mailer: Mailer | undefined,
    private readonly siteAddress: (req: AddressedRequest) => string,
    private readonly logIn: LogIn,
    private readonly cookieOptions: { httpOnly: boolean; secure: boolean; sameSite: "strict"; path: string },
  ) {}

  /** The routes, under /api/login-link. `loginLimiter` is the login page's, whose count these share. */
  router(loginLimiter: RequestHandler): express.Router {
    const router = express.Router();
    const testMode = this.config.testMode;
    const askLimiter = rateLimit({
      windowMs: HOUR_MS,
      // As for forgotten passwords: the tests ask many times from one address; one with a test client id gets the real limit.
      limit: (req) => (testMode && !req.get(TEST_CLIENT_HEADER) ? 1000 : 5),
      keyGenerator: (req) => (testMode && req.get(TEST_CLIENT_HEADER) ? `test:${req.get(TEST_CLIENT_HEADER)}` : (req.ip ?? "")),
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: { error: "Too many requests from here. Please wait an hour and try again." },
    });

    // The answer (and the cookie) is the same whether or not there's an account, so the page can't be used
    // to find out who has one.
    router.post("/", askLimiter, async (req: Request<object, object, Partial<LoginLinkRequest> | undefined>, res) => {
      if (!this.users.isReady()) throw databaseUnreachable();
      const raw = req.body?.loginName;
      const loginName = typeof raw === "string" ? raw.trim() : "";
      if (!isValidLoginName(loginName)) throw new RequestError(400, "Please enter your email address, e.g. pat@example.com.");
      if (!this.mailer?.enabled) throw new RequestError(503, LOGIN_LINKS_UNAVAILABLE);
      const user = this.users.byLoginName(loginName);
      // A guest in no team can't use the app, so isn't sent a link (asked for everyone, so the time taken is the same).
      const guestInTeam = user ? await this.guestCanLogIn(user) : false;
      const ask = user && this.canBeEmailed(user) && (!isGuest(user) || guestInTeam) ? this.newAsk(user, this.askRef(req)) : undefined;
      if (ask !== "kept") this.setAskCookie(res, ask?.ref ?? randomBytes(16).toString("base64url"));
      res.status(204).end();
      // Sent once the answer has gone, so how long it takes doesn't show whether there's an account.
      if (ask && ask !== "kept") this.emailLink(req, user!, ask);
    });

    // Whether a link works, before its page shows "Log in".
    router.post("/check", loginLimiter, (req: Request<object, object, { token?: unknown } | undefined>, res) => {
      res.set("Cache-Control", "no-store");
      res.json({ loginName: this.linked(req.body?.token).user.loginName });
    });

    router.post("/use", loginLimiter, async (req: Request<object, object, { token?: unknown } | undefined>, res) => {
      const { ask, user } = this.linked(req.body?.token);
      this.asks.delete(ask.userId);
      res.clearCookie(LOGIN_ASK_COOKIE, this.cookieOptions);
      await this.logIn(req, res, user);
      console.log(`User ${user.id} logged in with an emailed link.`);
      res.json({ ok: true });
    });

    router.post("/code", loginLimiter, async (req: Request<object, object, { code?: unknown } | undefined>, res) => {
      if (!this.users.isReady()) throw databaseUnreachable();
      const ref = this.askRef(req);
      const ask = ref === undefined ? undefined : [...this.asks.values()].find((waiting) => same(waiting.ref, ref));
      const user = ask && this.stillWaiting(ask);
      if (!ask || !user) throw new RequestError(400, LOGIN_CODE_EXPIRED);
      const code = typeof req.body?.code === "string" ? req.body.code.replace(/\s/g, "") : "";
      if (!same(code, ask.code)) {
        ask.wrongCodes += 1;
        if (ask.wrongCodes >= WRONG_CODES_ALLOWED) {
          this.asks.delete(ask.userId);
          throw new RequestError(400, LOGIN_CODE_TOO_MANY);
        }
        throw new RequestError(400, LOGIN_CODE_WRONG);
      }
      this.asks.delete(ask.userId);
      res.clearCookie(LOGIN_ASK_COOKIE, this.cookieOptions);
      await this.logIn(req, res, user);
      console.log(`User ${user.id} logged in with an emailed code.`);
      res.json({ ok: true });
    });

    return router;
  }

  /** Whether someone can be sent a login link: an account with an email as its login name, turned on. */
  private canBeEmailed(user: User): boolean {
    return !user.disabled && isValidLoginName(user.loginName);
  }

  /**
   * A new ask for this account, replacing any earlier one, if they can be emailed again yet. If not, and
   * this browser made their current ask, "kept" (its cookie still works with the code already sent);
   * otherwise nothing.
   */
  private newAsk(user: User, browserRef: string | undefined): Ask | "kept" | undefined {
    const now = Date.now();
    const times = (this.emailed.get(user.id) ?? []).filter((time) => now - time < HOUR_MS);
    this.emailed.set(user.id, times);
    if (times.length >= EMAILS_AN_HOUR || (times.length > 0 && now - times.at(-1)! < EMAIL_GAP_MS)) {
      const current = this.asks.get(user.id);
      return current && browserRef !== undefined && same(current.ref, browserRef) && this.stillWaiting(current) ? "kept" : undefined;
    }
    times.push(now);
    const ask: Ask = {
      id: randomBytes(16).toString("base64url"),
      ref: randomBytes(16).toString("base64url"),
      userId: user.id,
      sessionVersion: user.sessionVersion,
      code: String(randomInt(10 ** LOGIN_CODE_LENGTH)).padStart(LOGIN_CODE_LENGTH, "0"),
      expires: now + LINK_MS,
      wrongCodes: 0,
    };
    this.asks.set(user.id, ask);
    return ask;
  }

  /** The ask's user, if it's still their current ask, hasn't run out, and the account can still log in this way. */
  private stillWaiting(ask: Ask): User | undefined {
    const user = this.users.byId(ask.userId);
    const fine = this.asks.get(ask.userId) === ask && ask.expires > Date.now() && user && this.canBeEmailed(user) && user.sessionVersion === ask.sessionVersion;
    if (!fine) {
      if (this.asks.get(ask.userId) === ask) this.asks.delete(ask.userId);
      return undefined;
    }
    return user;
  }

  private linkToken(ask: Ask): string {
    return `${ask.id}.${ask.code}.${sign(`login-link.${ask.id}.${ask.code}.${ask.userId}`, this.config.sessionSecret)}`;
  }

  /** The waiting ask an emailed link is for, and its user, or 400 if it doesn't work. */
  private linked(token: unknown): { ask: Ask; user: User } {
    if (!this.users.isReady()) throw databaseUnreachable();
    const parts = typeof token === "string" ? token.split(".") : [];
    const ask = parts.length === 3 ? [...this.asks.values()].find((waiting) => same(waiting.id, parts[0]!)) : undefined;
    const user = ask && same(this.linkToken(ask), token as string) ? this.stillWaiting(ask) : undefined;
    if (!ask || !user) throw new RequestError(400, PASSWORD_LINK_NOT_WORKING);
    return { ask, user };
  }

  private setAskCookie(res: Response, ref: string): void {
    const value = `login-ask.${ref}`;
    res.cookie(LOGIN_ASK_COOKIE, `${value}.${sign(value, this.config.sessionSecret)}`, { ...this.cookieOptions, maxAge: LINK_MS });
  }

  /** The ask this browser's cookie refers to, if it's signed right. */
  private askRef(req: Request<object, object, unknown>): string | undefined {
    const parts = readCookie(req, LOGIN_ASK_COOKIE)?.split(".") ?? [];
    if (parts.length !== 3 || parts[0] !== "login-ask") return undefined;
    return same(sign(`login-ask.${parts[1]}`, this.config.sessionSecret), parts[2]!) ? parts[1] : undefined;
  }

  private emailLink(req: AddressedRequest, user: User, ask: Ask): void {
    const link = `${this.siteAddress(req)}${LOGIN_LINK_PATH.slice(1)}#${this.linkToken(ask)}`;
    this.mailer!.send(loginLinkEmail({ email: user.loginName, name: user.displayName }, link, ask.code, LOGIN_LINK_MINUTES)).then(
      () => console.log(`Emailed user ${user.id} a login link.`),
      (error: unknown) => console.error(`Couldn't email user ${user.id} a login link:`, error),
    );
  }

  /**
   * End-to-end tests only: makes this account's waiting ask, and the times it was emailed, `byMs` older:
   * e.g. past the ask's 15 minutes, or past the minute before it can be emailed again.
   */
  ageForTests(loginName: unknown, byMs: unknown): void {
    const user = typeof loginName === "string" ? this.users.byLoginName(loginName) : undefined;
    if (!user || typeof byMs !== "number") throw new RequestError(404, "There's no user with that login name.");
    const ask = this.asks.get(user.id);
    if (ask) ask.expires -= byMs;
    this.emailed.set(user.id, (this.emailed.get(user.id) ?? []).map((time) => time - byMs));
  }

  resetForTests(): void {
    this.asks.clear();
    this.emailed.clear();
  }
}
