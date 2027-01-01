import express, { type Request, type Router } from "express";
import { RequestError } from "../errors.js";
import { notebookOf, forTeamAdmins } from "../requestAccount.js";
import type { RouteContext } from "./context.js";

/** /api/templates: see Specs/templates.md. */
export function templatesRoutes({ loggedIn, withNotebook, notifyChanged }: RouteContext): Router {
  const router = express.Router();
  // Managing templates is Settings: only a team's team admins.
  router.use(loggedIn, withNotebook, forTeamAdmins);

  router.post("/", async (req, res) => {
    const template = await notebookOf(res).addTemplate(req.body);
    notifyChanged(req, res);
    res.status(201).json(template);
  });

  router.put("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new RequestError(404, `There is no template with id ${req.params.id}.`);
    const template = await notebookOf(res).updateTemplate(id, req.body);
    notifyChanged(req, res);
    res.json(template);
  });

  router.delete("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new RequestError(404, `There is no template with id ${req.params.id}.`);
    await notebookOf(res).deleteTemplate(id);
    notifyChanged(req, res);
    res.json({ ok: true });
  });

  return router;
}
