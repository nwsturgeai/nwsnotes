import express, { type Request, type Response, type Router } from "express";
import { notebookOf, accountOf, forNotes, forTeamAdmins } from "../requestAccount.js";
import type { RouteContext } from "./context.js";

/** /api/tabs: tabs (saved filters), and what's on their whiteboards. */
export function tabsRoutes({ sharing, loggedIn, withNotebook, notifyChanged }: RouteContext): Router {
  const router = express.Router();
  router.use(loggedIn, withNotebook, (req, res, next) => {
    // Placing notes on a whiteboard, and its labels and rectangles, are part of the notes page: anyone in the team.
    // The tabs themselves are Settings: only its team admins.
    if (/^\/[^/]+\/whiteboard/.test(req.path)) forNotes(req, res, next);
    else forTeamAdmins(req, res, next);
  });

  router.post("/", async (req, res) => {
    const tab = await notebookOf(res).addTab(
      req.body,
      await sharing.sharedCategories(accountOf(res).id),
      await sharing.sharedNoteIds(accountOf(res).id, true),
    );
    notifyChanged(req, res);
    res.status(201).json(tab);
  });

  // Where the built-in "All" tab shows. Before "/:id", which would match it.
  router.put("/all", async (req, res) => {
    const settings = await notebookOf(res).setAllTab(req.body);
    notifyChanged(req, res);
    res.json(settings);
  });

  // The tabs' order (the settings page's up and down buttons). Before "/:id", which would match it.
  router.put("/order", async (req, res) => {
    const tabs = await notebookOf(res).reorderTabs(req.body);
    notifyChanged(req, res);
    res.json(tabs);
  });

  router.put("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no tab with id ${req.params.id}.` });
      return;
    }
    const tab = await notebookOf(res).updateTab(
      id,
      req.body,
      await sharing.sharedCategories(accountOf(res).id),
      await sharing.sharedNoteIds(accountOf(res).id, true),
    );
    notifyChanged(req, res);
    res.json(tab);
  });


  // Whiteboard tabs (Specs/whiteboard.md): placing or moving a note on the board, and benching it.
  // Neither is in the History.
  const whiteboardIds = (req: Request<{ id: string; noteId: string }>, res: Response): { tabId: number; noteId: number } | undefined => {
    const tabId = Number(req.params.id);
    const noteId = Number(req.params.noteId);
    if (!/^\d+$/.test(req.params.id)) res.status(404).json({ error: `There is no tab with id ${req.params.id}.` });
    else if (!/^\d+$/.test(req.params.noteId)) res.status(404).json({ error: `There is no note with id ${req.params.noteId}.` });
    else return { tabId, noteId };
    return undefined;
  };

  router.put("/:id/whiteboard/:noteId", async (req: Request<{ id: string; noteId: string }>, res) => {
    const ids = whiteboardIds(req, res);
    if (!ids) return;
    const placed = await notebookOf(res).placeOnWhiteboard(ids.tabId, ids.noteId, req.body, await sharing.sharedNoteIds(accountOf(res).id));
    notifyChanged(req, res);
    res.json(placed);
  });

  router.delete("/:id/whiteboard/:noteId", async (req: Request<{ id: string; noteId: string }>, res) => {
    const ids = whiteboardIds(req, res);
    if (!ids) return;
    await notebookOf(res).benchFromWhiteboard(ids.tabId, ids.noteId);
    notifyChanged(req, res);
    res.json({ ok: true });
  });

  // Text labels on a whiteboard tab's board: added or changed (the whole label), and deleted. Not in the History.
  // (The tab's id is read the same way for its rectangles, below.)
  const labelTabId = (req: Request<{ id: string }>, res: Response): number | undefined => {
    if (/^\d+$/.test(req.params.id)) return Number(req.params.id);
    res.status(404).json({ error: `There is no tab with id ${req.params.id}.` });
    return undefined;
  };

  router.put("/:id/whiteboard-labels/:labelId", async (req: Request<{ id: string; labelId: string }>, res) => {
    const tabId = labelTabId(req, res);
    if (tabId === undefined) return;
    const label = await notebookOf(res).saveWhiteboardLabel(tabId, req.params.labelId, req.body);
    notifyChanged(req, res);
    res.json(label);
  });

  router.delete("/:id/whiteboard-labels/:labelId", async (req: Request<{ id: string; labelId: string }>, res) => {
    const tabId = labelTabId(req, res);
    if (tabId === undefined) return;
    await notebookOf(res).deleteWhiteboardLabel(tabId, req.params.labelId);
    notifyChanged(req, res);
    res.json({ ok: true });
  });

  // Rectangles on a whiteboard tab's board: added or changed (the whole rectangle), and deleted. Not in the History.
  router.put("/:id/whiteboard-rects/:rectId", async (req: Request<{ id: string; rectId: string }>, res) => {
    const tabId = labelTabId(req, res);
    if (tabId === undefined) return;
    const rect = await notebookOf(res).saveWhiteboardRect(tabId, req.params.rectId, req.body);
    notifyChanged(req, res);
    res.json(rect);
  });

  router.delete("/:id/whiteboard-rects/:rectId", async (req: Request<{ id: string; rectId: string }>, res) => {
    const tabId = labelTabId(req, res);
    if (tabId === undefined) return;
    await notebookOf(res).deleteWhiteboardRect(tabId, req.params.rectId);
    notifyChanged(req, res);
    res.json({ ok: true });
  });

  router.delete("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no tab with id ${req.params.id}.` });
      return;
    }
    await notebookOf(res).deleteTab(id);
    notifyChanged(req, res);
    res.json({ ok: true });
  });

  return router;
}
