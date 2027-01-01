import express, { type Router } from "express";
import { RequestError } from "../errors.js";
import { userOf } from "../auth.js";
import { serverLog } from "../serverLog.js";
import type { RouteContext } from "./context.js";

/** /api/server-log: the server's recent errors (admins only). */
export function serverLogRoutes({ loggedIn }: RouteContext): Router {
  const router = express.Router();
  router.use(loggedIn, (_req, res, next) => {
    if (!userOf(res).admin) throw new RequestError(403, "Only an admin can see the server's errors.");
    next();
  });
  router.get("/", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(serverLog.list());
  });
  router.delete("/", (_req, res) => {
    serverLog.clear();
    console.log(`Server log cleared by user ${userOf(res).id}.`);
    res.json({ ok: true });
  });

  return router;
}
