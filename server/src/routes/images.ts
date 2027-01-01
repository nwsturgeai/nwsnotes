import express, { type Request, type Router } from "express";
import { IMAGE_MAX_BYTES, imageIdsOf } from "@nwsnotes/shared";
import { RequestError } from "../errors.js";
import { readImage, saveImage } from "../images.js";
import { accountOf, forNotes } from "../requestAccount.js";
import type { RouteContext } from "./context.js";

/** /api/images: images pasted into typed long details (see ../images.ts). */
export function imagesRoutes({ db, sharing, loggedIn, withNotebook }: RouteContext): Router {
  const router = express.Router();
  router.use(loggedIn, withNotebook, forNotes);

  // Uploads an image (a JPEG, its id the start of its SHA-256 hash) into the user's own notebook. A note
  // saved with it in someone else's notebook (one shared with the user) has it copied there.
  router.put("/:id", express.raw({ type: "image/jpeg", limit: IMAGE_MAX_BYTES + 1024 }), async (req: Request<{ id: string }>, res) => {
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    await saveImage(db, accountOf(res).id, req.params.id, bytes);
    res.json({ ok: true });
  });

  // An image. With `note` (a note the user can see whose details name it): from that note's notebook, which
  // may be someone else's; otherwise from the user's own. It never changes, so the browser keeps it.
  router.get("/:id", async (req: Request<{ id: string }, unknown, unknown, { note?: string }>, res) => {
    const id = req.params.id;
    let ownerId = accountOf(res).id;
    if (req.query.note !== undefined) {
      const noteId = Number(req.query.note);
      if (!Number.isInteger(noteId)) throw new RequestError(404, "There is no such image.");
      const resolved = await sharing.resolve(accountOf(res).id, noteId);
      if (!imageIdsOf(resolved.note.detailsText).includes(id)) throw new RequestError(404, "There is no such image.");
      if (resolved.kind === "shared") ownerId = resolved.owner.id;
    }
    const bytes = await readImage(db, ownerId, id);
    if (!bytes) throw new RequestError(404, "There is no such image.");
    res.set("Cache-Control", "private, max-age=31536000, immutable");
    res.type("image/jpeg").send(bytes);
  });

  return router;
}
