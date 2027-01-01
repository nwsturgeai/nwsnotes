import express, { type Router } from "express";
import { userOf } from "../auth.js";
import type { RouteContext } from "./context.js";

/** /api/push: reminders (Web Push). */
export function pushRoutes({ push, loggedIn }: RouteContext): Router {
  const router = express.Router();
  router.use(loggedIn);

  // The server's public key, which the browser needs to subscribe.
  router.get("/key", (_req, res) => {
    res.json({ publicKey: push.publicKey() });
  });

  router.post("/subscribe", async (req, res) => {
    await push.subscribe(userOf(res).id, req.body);
    res.json({ ok: true });
  });

  router.post("/unsubscribe", async (req, res) => {
    await push.unsubscribe(userOf(res).id, req.body);
    res.json({ ok: true });
  });

  // The settings page's "Send test": replies with how many devices it reached.
  router.post("/test", async (_req, res) => {
    res.json({ count: await push.sendTest(userOf(res).id) });
  });

  return router;
}
