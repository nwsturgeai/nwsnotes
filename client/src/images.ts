import { useEffect, useState } from "react";
import {
  IMAGE_ID_LENGTH,
  IMAGE_MAX_BYTES,
  USER_ID_HEADER,
  imageLinesFor,
  imageStoredSize,
  type MissingImagesBody,
} from "@nwsnotes/shared";
import { ApiError, pageUser } from "./api";
import { idbGet, idbSet } from "./offlineStore";

/*
 * Images pasted into typed long details (Specs/long-form.md, "Pasted images"), on this device: made into
 * JPEGs here, kept in IndexedDB (each user's apart) so they can be seen offline once a note naming them has
 * been opened, and uploaded when a save needs them.
 */

/** The JPEG qualities tried in turn, until the image is small enough. */
const JPEG_QUALITIES = [0.9, 0.8, 0.7];

/** Images already read on this page, by id: their bytes, and the address they're shown from. */
const loaded = new Map<string, { blob: Blob; url: string }>();
/** Images being fetched, so each is only asked for once at a time. */
const fetching = new Map<string, Promise<string | undefined>>();

const keyOf = (id: string) => `image:${pageUser() ?? 0}:${id}`;

function remember(id: string, blob: Blob): string {
  const known = loaded.get(id);
  if (known) return known.url;
  const url = URL.createObjectURL(blob);
  loaded.set(id, { blob, url });
  return url;
}

/** An image's bytes on this device (this page, or IndexedDB), if it has them. */
async function localImage(id: string): Promise<Blob | undefined> {
  const known = loaded.get(id);
  if (known) return known.blob;
  const stored = await idbGet<Blob>(keyOf(id));
  if (stored instanceof Blob) {
    remember(id, stored);
    return stored;
  }
  return undefined;
}

/**
 * The address to show an image from: this device's copy, or else fetched from the server (from note `noteId`'s
 * notebook, which may be someone else's) and kept on this device. Undefined if it can't be had.
 */
function imageUrl(id: string, noteId: number | undefined): Promise<string | undefined> {
  const known = loaded.get(id);
  if (known) return Promise.resolve(known.url);
  let pending = fetching.get(id);
  if (!pending) {
    pending = (async () => {
      const stored = await localImage(id);
      if (stored) return loaded.get(id)!.url;
      try {
        const user = pageUser();
        const response = await fetch(`/api/images/${id}${noteId !== undefined && noteId > 0 ? `?note=${noteId}` : ""}`, {
          credentials: "same-origin",
          headers: user === undefined ? {} : { [USER_ID_HEADER]: String(user) },
        });
        if (!response.ok) return undefined;
        const blob = await response.blob();
        await idbSet(keyOf(id), blob);
        return remember(id, blob);
      } catch {
        return undefined;
      }
    })();
    fetching.set(id, pending);
    void pending.finally(() => fetching.delete(id));
  }
  return pending;
}

/** What an image shows: its address once it's loaded; "missing" if it can't be had (e.g. offline, never opened here). */
export function useImageUrl(id: string, noteId: number | undefined): string | "missing" | undefined {
  const [url, setUrl] = useState<string | "missing" | undefined>(() => loaded.get(id)?.url);
  useEffect(() => {
    let live = true;
    const known = loaded.get(id)?.url;
    setUrl(known);
    if (known) return;
    void imageUrl(id, noteId).then((found) => {
      if (live) setUrl(found ?? "missing");
    });
    return () => {
      live = false;
    };
  }, [id, noteId]);
  return url;
}

/** A pasted image, made ready: its id and how many lines high it is in the text box. */
export interface PreparedImage {
  id: string;
  lines: number;
}

/**
 * Makes a pasted image into a JPEG to store: sized to a whole number of lines (`lineHeight`, the text box's, in
 * CSS pixels) that fits `roomWidth` (see imageLinesFor), at IMAGE_PIXEL_SCALE times the app's normal size,
 * with anything see-through made white. Its id is the start of its SHA-256 hash. It's kept on this device,
 * ready to upload. Throws (with a message to show) if it can't be read or made small enough.
 */
export async function prepareImage(file: Blob, lineHeight: number, roomWidth: number): Promise<PreparedImage> {
  let bitmap: ImageBitmap;
  try {
    // Phone photos are turned the right way up, as they're shown.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("That image couldn't be read.");
  }
  try {
    // Its own size on the screen: a screenshot from a 2× screen shows at the size it had there.
    const ratio = window.devicePixelRatio || 1;
    const lines = imageLinesFor({ width: bitmap.width / ratio, height: bitmap.height / ratio }, lineHeight, roomWidth);
    const size = imageStoredSize({ width: bitmap.width, height: bitmap.height }, lines);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("That image couldn't be read.");
    // A JPEG can't be see-through: such parts are white, like the text box.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size.width, size.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    let blob: Blob | undefined;
    for (const quality of JPEG_QUALITIES) {
      blob = await new Promise<Blob | undefined>((resolve) => canvas.toBlob((made) => resolve(made ?? undefined), "image/jpeg", quality));
      if (blob && blob.size <= IMAGE_MAX_BYTES) break;
    }
    if (!blob) throw new Error("That image couldn't be read.");
    if (blob.size > IMAGE_MAX_BYTES) throw new Error("That image is too detailed to save, even made smaller.");
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()));
    const id = [...hash].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, IMAGE_ID_LENGTH);
    remember(id, blob);
    await idbSet(keyOf(id), blob);
    return { id, lines };
  } finally {
    bitmap.close();
  }
}

/** Uploads an image this device has to the user's own notebook; false if it doesn't have it. */
async function uploadImage(id: string): Promise<boolean> {
  const blob = await localImage(id);
  if (!blob) return false;
  const url = `/api/images/${id}`;
  const user = pageUser();
  let response: Response;
  try {
    response = await fetch(url, {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "image/jpeg", ...(user !== undefined && { [USER_ID_HEADER]: String(user) }) },
      body: blob,
    });
  } catch (error) {
    throw new ApiError(`Couldn't reach the server (${error instanceof Error ? error.message : String(error)}).`, "PUT", url, undefined, undefined, undefined, error);
  }
  if (!response.ok) {
    const text = await response.text();
    let message = `${response.status} ${response.statusText}`.trim();
    try {
      message = (JSON.parse(text) as { error?: string }).error ?? message;
    } catch {
      // Not JSON: the status is the message.
    }
    throw new ApiError(message, "PUT", url, response.status, response.statusText, text);
  }
  return true;
}

/** The images a save was refused for, if that's why (see MissingImagesError on the server). */
function missingImagesOf(error: unknown): string[] | undefined {
  if (!(error instanceof ApiError) || error.status !== 400 || !error.responseBody) return undefined;
  try {
    const body = JSON.parse(error.responseBody) as Partial<MissingImagesBody>;
    return Array.isArray(body.missingImages) ? body.missingImages.filter((id): id is string => typeof id === "string") : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Sends a note save; if it's refused because the server doesn't have images it names, uploads them from this
 * device and sends it once more. (Uploading only when asked means an image is sent once, with the first save
 * that needs it, however it got into the note: pasted, or copied in from another note.)
 */
export async function withImagesUploaded<T>(send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (error) {
    const missing = missingImagesOf(error);
    if (!missing || missing.length === 0) throw error;
    for (const id of missing) {
      if (!(await uploadImage(id))) throw error;
    }
    return send();
  }
}
