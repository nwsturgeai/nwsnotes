import { createHash } from "node:crypto";
import { request as newRequest, type Page } from "@playwright/test";
import { addArea, expect, noteRow, openNotes, shareTag, test } from "./fixtures";

const editor = (page: Page) => page.getByRole("dialog", { name: "Long note" });
const details = (page: Page) => editor(page).getByRole("textbox", { name: "Details" });
/** What fills each of an image's lines after the first in the text box (the word joiner). */
const FILLER = "⁠";

/** The note with this title, as the server has it. */
async function savedNote(page: Page, title: string) {
  const response = await page.request.get("/api/notes");
  const data = (await response.json()) as { notes: { id: number; titleText?: string; detailsText?: string }[] };
  return data.notes.find((note) => note.titleText === title);
}

/** Opens a new long note and accepts a title, ready to type the details. */
async function startLongForm(page: Page, title: string) {
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  await editor(page).getByRole("textbox", { name: "Long note title" }).fill(title);
  await editor(page).getByRole("textbox", { name: "Long note title" }).press("Enter");
  await expect(details(page)).toBeFocused();
}

const pastePopUp = (page: Page) => page.getByRole("dialog", { name: "Paste image" });

/**
 * Pastes a PNG of `width` x `height` pixels in `colour` into the details, as Ctrl+V with an image on the clipboard
 * does, and (unless `accept` is false) chooses Paste in the pop-up that opens, as it is. With `rightColour`, the
 * image's right half is that colour.
 */
async function pasteImage(page: Page, width: number, height: number, colour = "#3366cc", { accept = true, rightColour }: { accept?: boolean; rightColour?: string } = {}) {
  await details(page).evaluate(
    async (box, { width, height, colour, rightColour }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d")!;
      context.fillStyle = colour;
      context.fillRect(0, 0, width, height);
      if (rightColour) {
        context.fillStyle = rightColour;
        context.fillRect(width / 2, 0, width / 2, height);
      }
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!), "image/png"));
      const data = new DataTransfer();
      data.items.add(new File([blob], "pasted.png", { type: "image/png" }));
      box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    },
    { width, height, colour, rightColour },
  );
  if (!accept) return;
  await pastePopUp(page).getByRole("button", { name: "Paste", exact: true }).click();
  await expect(pastePopUp(page)).toBeHidden();
}

const IMAGE_LINE = /^\[image:([0-9a-f]{16}) (\d+)\]$/;
const IMAGE_LINE_START = /^\[image:([0-9a-f]{16}) \d+\]/;

test.beforeEach(async ({ page }) => {
  await openNotes(page);
});

test("a pasted image is saved as a JPEG and shown on whole lines of its own, with typing going below it", async ({ page }) => {
  await startLongForm(page, "Screenshot notes");
  await details(page).pressSequentially("Before");
  // 400 x 200 at 24px a line: 8 lines high (and well within 30 lines wide).
  await pasteImage(page, 400, 200);

  const image = editor(page).locator(".lf-text-display img.fmt-image");
  await expect(image).toBeVisible();
  const value = await details(page).inputValue();
  const lines = value.split("\n");
  expect(lines[0]).toBe("Before");
  const [, id, height] = IMAGE_LINE.exec(lines[1]!)!;
  expect(height).toBe("8");
  // Its line, then a filler line for each further line it's high, then the line below it to type on.
  expect(lines.slice(2, 9)).toEqual(Array.from({ length: 7 }, () => FILLER));
  expect(lines.slice(9)).toEqual([""]);
  // Drawn exactly as high as its 8 lines.
  const lineHeight = await details(page).evaluate((box) => Number.parseFloat(getComputedStyle(box).lineHeight));
  expect((await image.boundingBox())!.height).toBeCloseTo(8 * lineHeight, 0);

  // Typing goes on the line below it.
  await details(page).pressSequentially("After");
  expect((await details(page).inputValue()).split("\n").at(-1)).toBe("After");

  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect(editor(page)).toBeHidden();
  // Saved with just its line: the filler lines are only in the text box. It counts as one line.
  await expect.poll(async () => (await savedNote(page, "Screenshot notes"))?.detailsText).toBe(`Before\n[image:${id} 8]\nAfter`);
  await expect(noteRow(page, "Screenshot notes")).toContainText("Long (3)");

  // Stored apart from the note, as a JPEG.
  const stored = await page.request.get(`/api/images/${id}`);
  expect(stored.status()).toBe(200);
  expect(stored.headers()["content-type"]).toBe("image/jpeg");
  expect([...(await stored.body()).subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
});

test("the cursor stays out of an image, and Backspace on the line after it deletes it whole", async ({ page }) => {
  await startLongForm(page, "Deleting images");
  await details(page).pressSequentially("Top");
  await pasteImage(page, 200, 72);
  await details(page).pressSequentially("Bottom");
  const value = await details(page).inputValue();
  const [, id] = IMAGE_LINE.exec(value.split("\n")[1]!)!;

  // Moving up from the line below goes past the image, to the end of the line above.
  await details(page).press("ArrowUp");
  await details(page).press("End");
  const caret = await details(page).evaluate((box: HTMLTextAreaElement) => box.selectionStart);
  expect(caret).toBe(3);
  // Typing there stays on that line.
  await details(page).pressSequentially("!");
  expect((await details(page).inputValue()).split("\n")[0]).toBe("Top!");

  // Delete at the end of the line above deletes the image, whole.
  await details(page).press("Delete");
  expect(await details(page).inputValue()).toBe("Top!\nBottom");
  // Undo puts it back.
  await details(page).press("Control+z");
  await expect.poll(() => details(page).inputValue()).toContain(`[image:${id} 3]`);

  // Backspace at the start of the line after it deletes it too.
  await details(page).evaluate((box: HTMLTextAreaElement) => {
    const at = box.value.lastIndexOf("\n") + 1;
    box.setSelectionRange(at, at);
  });
  await details(page).press("Backspace");
  expect(await details(page).inputValue()).toBe("Top!\nBottom");

  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect.poll(async () => (await savedNote(page, "Deleting images"))?.detailsText).toBe("Top!\nBottom");
});

test("an image shows again when the note is opened again", async ({ page }) => {
  await startLongForm(page, "Reopened");
  await pasteImage(page, 300, 120, "#cc3333");
  await expect(editor(page).locator(".lf-text-display img.fmt-image")).toBeVisible();
  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect.poll(async () => (await savedNote(page, "Reopened"))?.detailsText).toMatch(/^\[image:[0-9a-f]{16} 5\]\n$/);

  await page.reload();
  await noteRow(page, "Reopened").getByRole("button", { name: "Edit note" }).click();
  const image = editor(page).locator(".lf-text-display img.fmt-image");
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  // The text box has its filler lines again.
  expect((await details(page).inputValue()).split("\n")).toHaveLength(6);
});

test("a note can have at most 10 images", async ({ page }) => {
  await startLongForm(page, "Many images");
  for (let index = 0; index < 10; index++) {
    await pasteImage(page, 48, 24, `rgb(${index * 20}, 100, 100)`);
    await expect(editor(page).locator(".lf-text-display img.fmt-image")).toHaveCount(index + 1);
  }
  await pasteImage(page, 48, 24, "#000000", { accept: false });
  await expect(pastePopUp(page)).toBeHidden();
  await expect(editor(page)).toContainText("This note already has 10 images, the most allowed.");
  await expect(editor(page).locator(".lf-text-display img.fmt-image")).toHaveCount(10);
});

test("the server only takes JPEGs that match their id, and refuses a note naming an image it doesn't have", async ({ page }) => {
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  const notJpeg = await page.request.put("/api/images/0123456789abcdef", { data: png, headers: { "Content-Type": "image/jpeg" } });
  expect(notJpeg.status()).toBe(400);
  const wrongId = await page.request.put("/api/images/0123456789abcdef", {
    data: Buffer.from("ffd8ffe000104a464946", "hex"),
    headers: { "Content-Type": "image/jpeg" },
  });
  expect(wrongId.status()).toBe(400);
  expect((await wrongId.json()).error).toBe("The image doesn't match its id.");

  const refused = await page.request.post("/api/notes", { data: { titleText: "Missing", tagIds: [], detailsText: "[image:0123456789abcdef 2]" } });
  expect(refused.status()).toBe(400);
  expect((await refused.json()).missingImages).toEqual(["0123456789abcdef"]);
});

test("an image pasted into a note shared with someone goes into its owner's notebook, and only those who can see the note can see it", async ({ page, baseURL }) => {
  const admin = page.request;
  const made = await admin.post("/api/users", { data: { displayName: "Sam Smith", loginName: "sam@example.com" } });
  const { password } = (await made.json()) as { password: string };
  const sam = await newRequest.newContext({ baseURL });
  expect((await sam.post("/api/login", { data: { loginName: "sam@example.com", password } })).ok()).toBe(true);
  // "Buy milk" (note 2) has Shopping (tag 4), shared with Sam to edit.
  await shareTag(admin, 4, [{ loginName: "sam@example.com", permission: "edit" }]);

  // Sam uploads an image (to their own notebook) and puts it in the admin's note.
  const jpeg = Buffer.concat([Buffer.from("ffd8ffe000104a46494600", "hex"), Buffer.from("a picture")]);
  const id = createHash("sha256").update(jpeg).digest("hex").slice(0, 16);
  expect((await sam.put(`/api/images/${id}`, { data: jpeg, headers: { "Content-Type": "image/jpeg" } })).ok()).toBe(true);
  const saved = await sam.put("/api/notes/2", { data: { titleText: "Buy milk", tagIds: [4], detailsText: `[image:${id} 2]` } });
  expect(saved.ok(), await saved.text()).toBe(true);

  // It's copied into the admin's notebook with the note.
  expect((await admin.get(`/api/images/${id}`)).status()).toBe(200);
  expect((await sam.get(`/api/images/${id}?note=2`)).status()).toBe(200);
  // Someone the note isn't shared with can't have it, even naming the note.
  const patMade = await admin.post("/api/users", { data: { displayName: "Pat Jones", loginName: "pat@example.com" } });
  const pat = await newRequest.newContext({ baseURL });
  expect((await pat.post("/api/login", { data: { loginName: "pat@example.com", password: ((await patMade.json()) as { password: string }).password } })).ok()).toBe(true);
  expect((await pat.get(`/api/images/${id}?note=2`)).status()).toBe(404);
  expect((await pat.get(`/api/images/${id}`)).status()).toBe(404);
});

test("Download backup includes the images, and they come back with it", async ({ page }) => {
  await startLongForm(page, "Backed up");
  await pasteImage(page, 120, 48);
  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect.poll(async () => (await savedNote(page, "Backed up"))?.detailsText).toMatch(IMAGE_LINE_START);
  const id = IMAGE_LINE_START.exec((await savedNote(page, "Backed up"))!.detailsText!)![1]!;

  const file = (await (await page.request.get("/api/notes/download")).json()) as { version: number; images: Record<string, string> };
  expect(file.version).toBe(5);
  expect(Object.keys(file.images)).toEqual([id]);
  expect([...Buffer.from(file.images[id]!, "base64").subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);

  // Starting again from the backup (as --restore does) brings the image back too.
  expect((await page.request.post("/api/test/reset", { data: file })).ok()).toBe(true);
  expect((await page.request.get(`/api/images/${id}`)).status()).toBe(200);
});

test("the paste pop-up crops the image and chooses its size, and Cancel pastes nothing", async ({ page }) => {
  await startLongForm(page, "Cropped");
  // Blue on the left, red on the right; 8 lines high by itself.
  await pasteImage(page, 400, 200, "#0000ff", { accept: false, rightColour: "#ff0000" });
  await expect(pastePopUp(page)).toBeVisible();
  await expect(pastePopUp(page)).toContainText("Size: 8 lines high");

  // Cancel (or Escape) pastes nothing.
  await pastePopUp(page).getByRole("button", { name: "Cancel" }).click();
  await expect(pastePopUp(page)).toBeHidden();
  expect(await details(page).inputValue()).toBe("");
  await expect(details(page)).toBeFocused();

  // Dragging the left edge to the middle keeps just the red half.
  await pasteImage(page, 400, 200, "#0000ff", { accept: false, rightColour: "#ff0000" });
  const frame = pastePopUp(page).locator(".image-whole");
  const box = (await frame.boundingBox())!;
  const grip = pastePopUp(page).locator('[data-grip="w"]');
  const at = (await grip.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, at.y + at.height / 2, { steps: 5 });
  await page.mouse.up();
  // Still 8 lines high by itself; the slider chooses 3.
  await expect(pastePopUp(page)).toContainText("Size: 8 lines high");
  await pastePopUp(page).getByRole("slider", { name: "Size in lines" }).fill("3");
  await expect(pastePopUp(page)).toContainText("Size: 3 lines high");
  // The kept part is shown at the size it will be in the note: 3 lines of 24px.
  await expect.poll(async () => (await pastePopUp(page).getByTestId("crop-box").boundingBox())?.height).toBeCloseTo(72, 0);
  await expect(pastePopUp(page)).toContainText("Shown at the size it will be in the note.");
  await pastePopUp(page).getByRole("button", { name: "Paste", exact: true }).click();
  await expect(pastePopUp(page)).toBeHidden();

  expect((await details(page).inputValue()).split("\n")[0]).toMatch(/^\[image:[0-9a-f]{16} 3\]$/);
  const image = editor(page).locator(".lf-text-display img.fmt-image");
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  // Square (the right half of 400 x 200), stored at twice 3 lines' height, and red all over.
  const stored = await image.evaluate((img: HTMLImageElement) => {
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext("2d")!;
    context.drawImage(img, 0, 0);
    const [r, g, b] = context.getImageData(2, Math.floor(img.naturalHeight / 2), 1, 1).data;
    return { width: img.naturalWidth, height: img.naturalHeight, r, g, b };
  });
  expect(Math.abs(stored.width - stored.height)).toBeLessThanOrEqual(3);
  expect(stored.height).toBe(3 * 24 * 2);
  expect(stored.r).toBeGreaterThan(200);
  expect(stored.b).toBeLessThan(60);
});

test("tapping an image opens its size, and Done changes how many lines it has, which Undo takes back", async ({ page }) => {
  await startLongForm(page, "Resized");
  await details(page).pressSequentially("Above");
  await pasteImage(page, 240, 120);
  await details(page).pressSequentially("Below");
  const before = await details(page).inputValue();
  const [, id] = IMAGE_LINE.exec(before.split("\n")[1]!)!;
  expect(before).toContain(`[image:${id} 5]`);

  // A tap beside the image (on its lines, but where it isn't drawn) doesn't open it.
  const image = editor(page).locator(".lf-text-display img.fmt-image");
  const where = (await image.boundingBox())!;
  await page.mouse.click(where.x + where.width - 5, where.y + 10);
  await expect(page.getByRole("dialog", { name: "Image size" })).toBeHidden();

  await page.mouse.click(where.x + 20, where.y + 20);
  const sizePopUp = page.getByRole("dialog", { name: "Image size" });
  await expect(sizePopUp).toBeVisible();
  await expect(sizePopUp).toContainText("Size: 5 lines high");
  // No cropping here: just the size.
  await expect(sizePopUp.locator("[data-grip]")).toHaveCount(0);
  await expect(sizePopUp.locator(".image-whole")).toHaveCSS("height", "120px");
  await sizePopUp.getByRole("slider", { name: "Size in lines" }).fill("2");
  // Shown at its new size as the slider moves.
  await expect(sizePopUp.locator(".image-whole")).toHaveCSS("height", "48px");
  await sizePopUp.getByRole("button", { name: "Done" }).click();
  await expect(sizePopUp).toBeHidden();

  const after = await details(page).inputValue();
  expect(after).toBe(`Above\n[image:${id} 2]\n${FILLER}\nBelow`);
  await details(page).press("Control+z");
  await expect.poll(() => details(page).inputValue()).toBe(before);

  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect.poll(async () => (await savedNote(page, "Resized"))?.detailsText).toBe(`Above\n[image:${id} 5]\nBelow`);
});

test("an image too big for the paste pop-up is shown smaller, and says so", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await startLongForm(page, "Tall");
  // 17 lines high by itself; 20 lines (480px) is more than the pop-up has room for (half the window: 360px).
  await pasteImage(page, 200, 400, "#3366cc", { accept: false });
  await expect(pastePopUp(page)).toContainText("Size: 17 lines high");
  await pastePopUp(page).getByRole("slider", { name: "Size in lines" }).fill("20");
  await expect(pastePopUp(page)).toContainText("Shown at 75% of its size, to fit here.");
  await expect.poll(async () => (await pastePopUp(page).getByTestId("crop-box").boundingBox())?.height).toBeCloseTo(360, 0);
  await pastePopUp(page).getByRole("button", { name: "Cancel" }).click();
});
