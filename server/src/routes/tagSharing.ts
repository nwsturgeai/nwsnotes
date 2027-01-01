import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { RequestError } from "../errors.js";
import { userOf } from "../auth.js";
import { accessOf } from "../requestAccount.js";
import type { RouteContext } from "./context.js";

/** /api/tags/:id/shares, /api/shares and /api/shared-tags: sharing tags with other people. */
export function tagSharingRoutes({ sharing, shareInvites, loggedIn, withNotebook, notifyChanged, notifyUsers }: RouteContext): Router {
  // Mounted at /api, so the session check is on each route (a router-wide one would catch every /api request).
  const router = express.Router();
  const signedIn = [
    loggedIn,
    withNotebook,
    (_req: Request, res: Response, next: NextFunction) => {
      if (accessOf(res) !== "own") throw new RequestError(400, "Teams can't share tags yet.");
      next();
    },
  ];

  /** The tag id in the address. */
  const tagIdOf = (req: Request<{ id: string }>): number => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new RequestError(404, `There is no tag with id ${req.params.id}.`);
    return id;
  };

  // Who one of your tags is shared with.
  router.get("/tags/:id/shares", ...signedIn, async (req: Request<{ id: string }>, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await sharing.sharesOfTag(userOf(res).id, tagIdOf(req)));
  });

  // Replaces who one of your tags is shared with. Their pages reload to show the change, and so do all
  // of yours (this one too), for the sharing icons on the tag's pills. Someone new is emailed to ask first.
  router.put("/tags/:id/shares", ...signedIn, async (req: Request<{ id: string }>, res) => {
    const { shares, changed, toAsk } = await sharing.setSharesOfTag(userOf(res), tagIdOf(req), req.body, shareInvites.asksNewPeople);
    // Notes whose creators no longer have the tag lose it, and go back to them if it was their last.
    const moved = await sharing.reconcileAway(userOf(res).id, [tagIdOf(req)]);
    notifyUsers([...new Set([...changed, ...moved, userOf(res).id])]);
    const asked = new Set(shareInvites.asksNewPeople ? toAsk.map((user) => user.id) : []);
    res.json(shares.map((share) => (asked.has(share.userId) ? { ...share, asked: true } : share)));
    shareInvites.ask(req, userOf(res), toAsk).catch((error: unknown) => console.error("Couldn't ask about sharing:", error));
  });

  // People you're linked with by sharing (either way), for choosing who to share with.
  router.get("/shares/people", ...signedIn, async (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await sharing.people(userOf(res).id));
  });

  // Your own order and colours for the tags shared with you.
  router.put("/shared-tags", ...signedIn, async (req, res) => {
    const category = await sharing.setSharedTagLayout(userOf(res).id, req.body);
    notifyChanged(req, res);
    res.json(category ?? null);
  });

  // Stops seeing a tag shared with you; its owner is emailed. All your pages reload (this one too), and theirs.
  router.delete("/shared-tags/:id", ...signedIn, async (req: Request<{ id: string }>, res) => {
    const { owner, tagName } = await sharing.leaveSharedTag(userOf(res).id, tagIdOf(req));
    // The user's notes with the tag lose it, and come back if it was their last.
    await sharing.reconcileAway(owner.id, [tagIdOf(req)]);
    notifyUsers([userOf(res).id, owner.id]);
    res.json({ ok: true });
    shareInvites.tellOwnerLeft(owner, userOf(res), tagName);
  });

  return router;
}
