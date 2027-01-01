import express, { type Request, type Router } from "express";
import { notebookOf, accountOf, forTeamAdmins } from "../requestAccount.js";
import { isTeam } from "../users.js";
import type { RouteContext } from "./context.js";

/** /api/categories: categories and their tags. */
export function categoriesRoutes({ sharing, loggedIn, withNotebook, notifyChanged, notifyUsers }: RouteContext): Router {
  const router = express.Router();
  router.use(loggedIn, withNotebook, forTeamAdmins);

  router.post("/", async (req, res) => {
    const category = await notebookOf(res).addCategory(req.body);
    notifyChanged(req, res);
    res.status(201).json((await sharing.withSharedOut(accountOf(res).id, [category]))[0]);
  });

  // The categories' order (the settings page's up and down buttons). Before "/:id", which would match it.
  router.put("/order", async (req, res) => {
    const categories = await notebookOf(res).reorderCategories(req.body);
    notifyChanged(req, res);
    // Shared tags keep their sharing icons.
    res.json(await sharing.withSharedOut(accountOf(res).id, categories));
  });

  // A Personal notebook's custom Active states (see Specs/lifetime.md): every one, in order. Returns the Lifetime category.
  router.put("/lifetime-states", async (req, res) => {
    if (isTeam(accountOf(res))) {
      res.status(403).json({ error: "Custom Active states are only for Personal notebooks." });
      return;
    }
    const lifetime = await notebookOf(res).setLifetimeStates(req.body);
    notifyChanged(req, res);
    res.json(lifetime);
  });

  router.put("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no category with id ${req.params.id}.` });
      return;
    }
    const category = await notebookOf(res).updateCategory(id, req.body);
    notifyChanged(req, res);
    // Deleted tags are no longer shared, and notes left without a tag shared with their creators go back to them.
    notifyUsers(await sharing.pruneDeletedTags(accountOf(res).id));
    notifyUsers(await sharing.reconcileAway(accountOf(res).id));
    res.json((await sharing.withSharedOut(accountOf(res).id, [category]))[0]);
  });

  // Deletes a category: its tags come off every note and out of every tab's filter, and their shares end.
  router.delete("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no category with id ${req.params.id}.` });
      return;
    }
    await notebookOf(res).deleteCategory(id);
    notifyChanged(req, res);
    // Its tags are no longer shared: the people they were shared with are told, and their pages reload.
    notifyUsers(await sharing.pruneDeletedTags(accountOf(res).id));
    notifyUsers(await sharing.reconcileAway(accountOf(res).id));
    res.json({ ok: true });
  });

  return router;
}
