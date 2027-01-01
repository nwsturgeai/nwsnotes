import type { Express } from "express";
import rateLimit from "express-rate-limit";
import type { RouteContext } from "./context.js";

/** Adds /api/account-requests: asking for an account (the public sign-up page). */
export function addAccountRequestRoutes(app: Express, { config, users, notifyAdmins }: RouteContext): void {
  const signUpLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: config.testMode ? 1000 : 5,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many requests from here. Please wait an hour and try again." },
  });

  app.post("/api/account-requests", signUpLimiter, async (req, res) => {
    const request = await users.requestAccount(req.body);
    console.log(`Account request ${request.id} made; waiting to be confirmed.`);
    notifyAdmins();
    res.status(201).json({ ok: true });
  });
}
