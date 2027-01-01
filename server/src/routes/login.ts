import type { Request, RequestHandler, Express } from "express";
import { CONNECTION_ID_HEADER, type LoginRequest } from "@nwsnotes/shared";
import { SESSION_COOKIE, readCookie } from "../auth.js";
import type { RouteContext } from "./context.js";

/** Adds /api/login and /api/logout. */
export function addLoginRoutes(app: Express, loginLimiter: RequestHandler, { users, live, sessionCookies }: RouteContext): void {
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
    sessionCookies.startSession(res, result);
    res.json({ ok: true });
  });

  app.post("/api/logout", (req, res) => {
    // This browser's other tabs are logged out too, so they show the login page straight away.
    live.sessionEnded(readCookie(req, SESSION_COOKIE), req.get(CONNECTION_ID_HEADER));
    sessionCookies.clearSessionCookie(res);
    res.json({ ok: true });
  });
}
