import express, { type Router } from "express";
import type { UndoReply } from "@nwsnotes/shared";
import { actingUser } from "../context.js";
import { notebookOf, accountOf, forNotes, forTeamAdmins } from "../requestAccount.js";
import type { RouteContext } from "./context.js";

/** /api/history: the History page, going back, and Undo. */
export function historyRoutes({ sharing, loggedIn, withNotebook, notifyChanged, notifyUsers }: RouteContext): Router {
  const router = express.Router();
  // Undo is the notes page's (anyone in the team); the History page and going back are Settings (its team admins).
  router.use(loggedIn, withNotebook, forNotes);

  router.get("/", forTeamAdmins, async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await notebookOf(res).history(req.query.before, req.query.limit));
  });

  router.post("/revert", forTeamAdmins, async (req, res) => {
    const result = await notebookOf(res).revert(req.body);
    notifyChanged(req, res);
    // Going back past a tag's creation ends its shares, and notes left without a tag shared with their creators go back.
    notifyUsers(await sharing.pruneDeletedTags(accountOf(res).id));
    notifyUsers(await sharing.reconcileAway(accountOf(res).id));
    res.json(result);
  });

  // Undo and Redo on the notes page: undoes changes this user made together (see Specs/undo.md).
  router.post("/undo", async (req, res) => {
    await sharing.undo(accountOf(res), req.body);
    notifyChanged(req, res);
    const reply: UndoReply = { changes: actingUser.getStore()?.madeChanges ?? [] };
    res.json(reply);
  });

  return router;
}
