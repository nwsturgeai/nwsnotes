import express, { type Request, type Router } from "express";
import { NOTES_CURSOR_HEADER, validateDueDate, validateNoteDetails, validateNoteTitle, type NotesChanges, type NotesData } from "@nwsnotes/shared";
import { RequestError } from "../errors.js";
import { notebookOf, accountOf, accessOf, forNotes, forTeamAdmins } from "../requestAccount.js";
import { TEAM_ADMINS_ONLY } from "../teams.js";
import type { RouteContext } from "./context.js";

/** The data as the site admin sees a team they're not in: its categories, tabs and settings, but none of its notes, its templates or what's written on its boards. */
function withoutNotes(data: NotesData): NotesData {
  return { ...data, notes: [], noteOrder: [], whiteboards: [], whiteboardLabels: [], templates: [] };
}

/** /api/notes: the notes themselves, their order, and the download of everything. */
export function notesRoutes({ notebooks, sharing, loggedIn, withNotebook, notifyChanged }: RouteContext): Router {
  const router = express.Router();
  router.use(loggedIn, withNotebook, (req, res, next) => {
    // The site admin, not in a team, may load its categories and tabs (for its Settings), but nothing about its notes.
    // (So may it ask what changed, which always says to load everything again.)
    if (req.method === "GET" && (req.path === "/" || req.path === "/changes")) next();
    else forNotes(req, res, next);
  });

  router.get("/", async (_req, res) => {
    // Read first, so a change saved while the data is put together is sent again rather than missed.
    const cursor = notebooks.changes.cursor();
    const data = await sharing.dataFor(accountOf(res).id);
    res.set(NOTES_CURSOR_HEADER, cursor);
    res.json(accessOf(res) === "siteAdmin" ? withoutNotes(data) : data);
  });

  // Only what changed since a cursor from GET /api/notes (or an earlier answer), or `{ full: true }` when that can't be
  // told (see Specs/offline-and-updates.md, "Only what changed").
  router.get("/changes", async (req, res) => {
    const since = req.query.since;
    if (typeof since !== "string" || since === "") throw new RequestError(400, '"since" must be a cursor from GET /api/notes.');
    res.set("Cache-Control", "no-store");
    const changes: NotesChanges = accessOf(res) === "siteAdmin" ? { full: true } : await sharing.changesFor(accountOf(res).id, since);
    res.json(changes);
  });

  // A small request the app sends while offline, to find out when the server can be reached again
  // (and whether the session is still valid) without downloading every note.
  router.get("/ping", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ ok: true });
  });

  // One note, as GET /api/notes has it: a long note is always opened from the server's latest version
  // (Specs/long-form.md, "Long notes and going offline"). Only a number is a note id: other paths, such as
  // "/download" further down, are left to their own routes.
  router.get("/:id", async (req: Request<{ id: string }>, res, next) => {
    if (!/^\d+$/.test(req.params.id)) {
      next();
      return;
    }
    const id = Number(req.params.id);
    res.set("Cache-Control", "no-store");
    res.json(await sharing.noteFor(accountOf(res).id, id));
  });

  router.post(
    "/",
    async (
      req: Request<
        object,
        object,
        { tagIds?: unknown; parentId?: unknown; clientId?: unknown; createdDateTime?: unknown; tagsChangedDateTime?: unknown } | undefined
      >,
      res,
    ) => {
      const check = validateNoteTitle(req.body);
      const details = validateNoteDetails(req.body);
      const due = validateDueDate(req.body);
      if (!check.ok || !details.ok || !due.ok) {
        res.status(400).json({ error: !check.ok ? check.error : !details.ok ? details.error : !due.ok ? due.error : "" });
        return;
      }
      const { note, created } = await sharing.addNote(accountOf(res), check.title, req.body?.tagIds, details.details, req.body?.parentId, {
        dueDateTime: due.dueDateTime,
        noReminder: due.noReminder,
        returnWhenDue: due.returnWhenDue,
        waitNow: due.waitNow,
        clientId: req.body?.clientId,
        createdDateTime: req.body?.createdDateTime,
        tagsChangedDateTime: req.body?.tagsChangedDateTime,
      });
      // An add sent again (its reply was lost) changes nothing, so there's nothing to tell other pages.
      if (created) notifyChanged(req, res);
      res.status(created ? 201 : 200).json(note);
    },
  );

  // Multi-select: add and remove tags on several notes at once. (Before "/:id", which would match it.)
  // The shared note order (moving notes in edit-order mode, or adding at the top). Before "/:id".
  router.put("/order", async (req, res) => {
    const saved = await sharing.setNoteOrder(accountOf(res), req.body);
    notifyChanged(req, res);
    res.json(saved);
  });

  router.put("/bulk-tags", async (req, res) => {
    const notes = await sharing.bulkTags(accountOf(res), req.body);
    notifyChanged(req, res);
    res.json(notes);
  });

  router.put(
    "/:id",
    async (
      req: Request<{ id: string }, object, { tagIds?: unknown; tagsChangedDateTime?: unknown; baseModifiedDateTime?: unknown; parentId?: unknown; lifetime?: unknown } | undefined>,
      res,
    ) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no note with id ${req.params.id}.` });
      return;
    }
    const check = validateNoteTitle(req.body);
    const details = validateNoteDetails(req.body);
    const due = validateDueDate(req.body);
    if (!check.ok || !details.ok || !due.ok) {
      res.status(400).json({ error: !check.ok ? check.error : !details.ok ? details.error : !due.ok ? due.error : "" });
      return;
    }
    // A long note's id makes it that note's child, null takes it out of its parent, and leaving it out keeps it.
    const parentId = req.body?.parentId;
    if (parentId !== undefined && parentId !== null && !Number.isInteger(parentId)) {
      res.status(400).json({ error: '"parentId" must be a note id or null.' });
      return;
    }
    const note = await sharing.updateNote(accountOf(res), id, check.title, req.body?.tagIds, details.details, {
      dueDateTime: due.dueDateTime,
      noReminder: due.noReminder,
      returnWhenDue: due.returnWhenDue,
      waitNow: due.waitNow,
      tagsChangedDateTime: req.body?.tagsChangedDateTime,
      baseModifiedDateTime: req.body?.baseModifiedDateTime,
      parentId: parentId as number | null | undefined,
      lifetime: req.body?.lifetime,
    });
    notifyChanged(req, res);
    res.json(note);
    },
  );

  // Delete a note (used when cancelling a new long note).
  router.delete("/:id", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no note with id ${req.params.id}.` });
      return;
    }
    await sharing.deleteNote(accountOf(res), id);
    notifyChanged(req, res);
    res.json({ ok: true });
  });

  // Edit-order mode: a note dragged onto another tab gets that tab's tags.
  router.put("/:id/tab-move", async (req: Request<{ id: string }>, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: `There is no note with id ${req.params.id}.` });
      return;
    }
    const note = await sharing.moveToTab(accountOf(res), id, req.body);
    notifyChanged(req, res);
    res.json(note);
  });

  // Archive, reinstate or bin a note.
  router.put(
    "/:id/lifetime",
    async (req: Request<{ id: string }, object, { lifetime?: unknown; tagsChangedDateTime?: unknown } | undefined>, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(404).json({ error: `There is no note with id ${req.params.id}.` });
        return;
      }
      const note = await sharing.setLifetime(accountOf(res), id, req.body?.lifetime, req.body?.tagsChangedDateTime);
      notifyChanged(req, res);
      res.json(note);
    },
  );

  // The Settings page's Lifetime buttons, and edit-order mode's (which send `noteIds`: only the notes
  // listed). Each returns how many notes it changed or deleted. (Shared notes are included as the
  // user's permissions allow: see Sharing.bulkLifetime.)
  for (const action of ["reset-new", "archived-to-bin", "waiting-to-archived", "empty-bin"] as const) {
    router.post(`/${action}`, async (req: Request<object, object, { noteIds?: unknown } | undefined>, res) => {
      // Without noteIds, it's the Settings button: only a team's admins.
      if (req.body?.noteIds === undefined && accessOf(res) === "member") throw new RequestError(403, TEAM_ADMINS_ONLY);
      const count = await sharing.bulkLifetime(accountOf(res), action, req.body?.noteIds);
      if (count > 0) notifyChanged(req, res);
      res.json({ count });
    });
  }

  // Everything, in the save-file format, as a download (for manual backups).
  router.get("/download", forTeamAdmins, async (_req, res) => {
    const file = await notebookOf(res).backup();
    res.set("Cache-Control", "no-store");
    res.attachment(file.name);
    res.type("application/json").send(file.content);
  });

  return router;
}
