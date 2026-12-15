import { createHash } from "node:crypto";
import { IMAGE_ID_LENGTH, IMAGE_MAX_BYTES, imageIdsOf, isImageId, isJpeg, type MissingImagesBody } from "@nwsnotes/shared";
import type { Db, Query } from "./db.js";
import { RequestError } from "./errors.js";

/*
 * Images pasted into typed long details (Specs/long-form.md, "Pasted images"): JPEGs kept in their own table,
 * apart from the notes, so a note's History copies only name them. Each belongs to a notebook (the user id of
 * the notebook its notes are in), under an id made from its bytes, so it never changes. They aren't kept in
 * memory: each is read from the database when it's asked for.
 */

/** How long an image no note names is kept (it may have been uploaded for a save still on its way). */
const UNUSED_IMAGE_GRACE = "1 day";

/** The id of an image's bytes: the start of their SHA-256 hash, in hex. */
export function imageIdOf(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, IMAGE_ID_LENGTH);
}

/** A note save refused because its details name images that aren't saved: the app uploads them and tries again. */
export class MissingImagesError extends RequestError {
  constructor(readonly missingImages: string[]) {
    super(400, `The details have ${missingImages.length === 1 ? "an image that hasn't" : `${missingImages.length} images that haven't`} been saved.`);
  }

  body(): MissingImagesBody {
    return { error: this.message, missingImages: this.missingImages };
  }
}

/**
 * Checks and saves an uploaded image in the user's own notebook. Sending one already there changes nothing,
 * so it can be sent again safely.
 */
export async function saveImage(db: Db, userId: number, id: string, bytes: Uint8Array): Promise<void> {
  if (!isImageId(id)) throw new RequestError(404, "That isn't an image id.");
  if (!isJpeg(bytes)) throw new RequestError(400, "An image must be a JPEG.");
  if (bytes.length > IMAGE_MAX_BYTES) {
    throw new RequestError(400, `The image is too large (${Math.ceil(bytes.length / 1024)} KB); the maximum is ${IMAGE_MAX_BYTES / 1024} KB.`);
  }
  if (imageIdOf(bytes) !== id) throw new RequestError(400, "The image doesn't match its id.");
  await db.query("INSERT INTO nwsnotes.images (user_id, id, data, created) VALUES ($1, $2, $3, now()) ON CONFLICT DO NOTHING", [
    userId,
    id,
    Buffer.from(bytes),
  ]);
}

/** An image's bytes in a notebook, if it's there. */
export async function readImage(db: Db, userId: number, id: string): Promise<Buffer | undefined> {
  if (!isImageId(id)) return undefined;
  const [row] = await db.query<{ data: Uint8Array }>("SELECT data FROM nwsnotes.images WHERE user_id = $1 AND id = $2", [userId, id]);
  return row ? Buffer.from(row.data) : undefined;
}

/**
 * Before a note is saved in `ownerId`'s notebook by `saverId`: every image its details name that `before`
 * (the details it had) didn't must be in that notebook. One the saver has in their own notebook (uploaded
 * there, or a note of theirs copied into someone else's) is copied across; any other refuses the save with
 * MissingImagesError, naming them, so the app can upload them and send it again. Images the note already
 * had aren't checked, so an edit never fails over an image that was there before.
 */
export async function requireImages(db: Db, ownerId: number, saverId: number, details: string | undefined, before?: string): Promise<void> {
  const had = new Set(imageIdsOf(before));
  const ids = imageIdsOf(details).filter((id) => !had.has(id));
  if (ids.length === 0) return;
  const present = async () =>
    new Set((await db.query<{ id: string }>("SELECT id FROM nwsnotes.images WHERE user_id = $1 AND id = ANY($2)", [ownerId, ids])).map((row) => row.id));
  let found = await present();
  if (found.size < ids.length && saverId !== ownerId) {
    await db.query(
      `INSERT INTO nwsnotes.images (user_id, id, data, created)
       SELECT $1, id, data, now() FROM nwsnotes.images WHERE user_id = $2 AND id = ANY($3)
       ON CONFLICT DO NOTHING`,
      [ownerId, saverId, ids.filter((id) => !found.has(id))],
    );
    found = await present();
  }
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length > 0) throw new MissingImagesError(missing);
}

/** The images a notebook's notes name, as base64 JPEGs by id: for its backup file. */
export async function imagesForBackup(db: Db, userId: number, ids: string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  const rows = await db.query<{ id: string; data: Uint8Array }>("SELECT id, data FROM nwsnotes.images WHERE user_id = $1 AND id = ANY($2) ORDER BY id", [
    userId,
    ids,
  ]);
  return Object.fromEntries(rows.map((row) => [row.id, Buffer.from(row.data).toString("base64")]));
}

/** Puts a backup file's images (base64 JPEGs by id) into a notebook. Ones that aren't valid are skipped. */
export async function restoreImages(query: Query, userId: number, images: unknown): Promise<void> {
  if (typeof images !== "object" || images === null) return;
  for (const [id, base64] of Object.entries(images)) {
    if (!isImageId(id) || typeof base64 !== "string") continue;
    const bytes = Buffer.from(base64, "base64");
    if (!isJpeg(bytes) || bytes.length > IMAGE_MAX_BYTES || imageIdOf(bytes) !== id) continue;
    await query("INSERT INTO nwsnotes.images (user_id, id, data, created) VALUES ($1, $2, $3, now()) ON CONFLICT DO NOTHING", [userId, id, bytes]);
  }
}

/**
 * The daily tidy: deletes every image that no note of its notebook names, nor any note's earlier copy in that
 * notebook's History (so Undo and going back still find them), once it's a day old. Returns how many went.
 */
export async function deleteUnusedImages(db: Db): Promise<number> {
  const rows = await db.query<{ id: string }>(
    `DELETE FROM nwsnotes.images i
     WHERE i.created < now() - interval '${UNUSED_IMAGE_GRACE}'
       AND NOT EXISTS (
         SELECT 1 FROM nwsnotes.notes n
         WHERE n.user_id = i.user_id AND strpos(n.data->>'detailsText', '[image:' || i.id || ' ') > 0
       )
       AND NOT EXISTS (
         SELECT 1 FROM nwsnotes.change_items ci JOIN nwsnotes.changes c ON c.id = ci.change_id
         WHERE c.user_id = i.user_id AND ci.kind = 'note' AND strpos(ci."before"->>'detailsText', '[image:' || i.id || ' ') > 0
       )
     RETURNING i.id`,
  );
  return rows.length;
}
