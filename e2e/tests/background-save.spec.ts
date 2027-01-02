import type { Page } from "@playwright/test";
import { expect, noteRow, noteTitles, openNotes, selectTab, test } from "./fixtures";

/*
 * A typed regular note added on the notes page is saved in the background (Specs/offline-and-updates.md,
 * "Saving new notes in the background"): it shows straight away, and the next note can be written while it's sent.
 */

const newNoteBox = (page: Page) => page.getByRole("textbox", { name: "New note" });
/** The clock on a note that's waiting to be saved. */
const pendingIcon = (page: Page, title: string) => noteRow(page, title).locator(".note-pending");
const undoButton = (page: Page) => page.getByRole("banner").locator(".undo-button");

/** The server's copy of the note with this title, if it has one. */
async function savedNote(page: Page, title: string) {
  const response = await page.request.get("/api/notes");
  const data = (await response.json()) as { notes: { id: number; titleText?: string }[] };
  return data.notes.find((note) => note.titleText === title);
}

/** Holds back every new note sent to the server (as a slow connection would) until the function returned is called. */
async function holdAdds(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/notes", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await held;
    await route.continue();
  });
  return release;
}

async function write(page: Page, title: string, key = "Enter") {
  await newNoteBox(page).fill(title);
  await newNoteBox(page).press(key);
}

test("a typed note shows straight away, and the next one can be written while it's saved", async ({ page }) => {
  await openNotes(page);
  const release = await holdAdds(page);

  await write(page, "Written on a slow connection");
  await expect(noteRow(page, "Written on a slow connection")).toBeVisible();
  await expect(pendingIcon(page, "Written on a slow connection")).toBeVisible();
  // The box is free straight away for the next note.
  await expect(newNoteBox(page)).toHaveValue("");
  await expect(newNoteBox(page)).toBeEditable();
  await write(page, "And another");
  await expect(noteRow(page, "And another")).toBeVisible();
  expect(await savedNote(page, "Written on a slow connection")).toBeUndefined();

  release();
  await expect(pendingIcon(page, "Written on a slow connection")).toHaveCount(0);
  await expect(pendingIcon(page, "And another")).toHaveCount(0);
  await expect.poll(async () => (await savedNote(page, "And another")) !== undefined).toBe(true);
  expect(await savedNote(page, "Written on a slow connection")).toBeDefined();
  // It wasn't offline: nothing says so, and no "offline changes saved" notice.
  await expect(page.getByRole("banner").getByRole("img", { name: /^Offline/ })).toHaveCount(0);
  await expect(page.getByText(/offline change/)).toHaveCount(0);

  await page.reload();
  await expect(noteRow(page, "Written on a slow connection")).toBeVisible();
  await expect(noteRow(page, "And another")).toBeVisible();
});

test("a note the server refuses goes, and a notice gives its title and why until it's closed", async ({ page }) => {
  await openNotes(page);
  await page.route("**/api/notes", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "You've reached your limit of 8 notes." }) })
      : route.fallback(),
  );

  await write(page, "One note too many");
  const refused = page.getByRole("alert");
  await expect(refused).toHaveText(/^Your new note "One note too many" couldn't be saved: You've reached your limit of 8 notes\./);
  await expect(noteRow(page, "One note too many")).toHaveCount(0);

  // It doesn't go by itself (other notices go after 4 seconds), nor when another notice comes.
  await page.waitForTimeout(5_000);
  await expect(refused).toBeVisible();
  await page.unroute("**/api/notes");
  await selectTab(page, "On hold");
  await write(page, "Not shown here");
  await expect(page.getByRole("status")).toHaveText("Note added, but this tab doesn't show New notes.");
  await expect(refused).toBeVisible();

  await refused.getByRole("button", { name: "Close" }).click();
  await expect(refused).toHaveCount(0);
});

test("a note added at the top while it's saved stays at the top", async ({ page }) => {
  await openNotes(page);
  await selectTab(page, "Work");
  const release = await holdAdds(page);

  await write(page, "Top, slowly", "Control+Enter");
  await expect.poll(async () => (await noteTitles(page))[0]).toBe("Top, slowly");
  await expect(page.getByText(/adding at the top isn't available/)).toHaveCount(0);

  // The order is saved once the note is.
  const orderSaved = page.waitForResponse((response) => /\/api\/notes\/order$/.test(response.url()) && response.ok());
  release();
  await orderSaved;
  await expect.poll(async () => (await noteTitles(page))[0]).toBe("Top, slowly");

  await page.reload();
  await selectTab(page, "Work");
  await expect.poll(async () => (await noteTitles(page))[0]).toBe("Top, slowly");
});

test("a note saved in the background can be undone once it's saved", async ({ page }) => {
  await openNotes(page);
  const release = await holdAdds(page);

  await write(page, "Undo me later");
  await expect(noteRow(page, "Undo me later")).toBeVisible();
  // Not yet: it isn't on the server.
  await expect(undoButton(page)).toHaveCount(0);

  release();
  await expect(undoButton(page)).toBeVisible();
  await undoButton(page).click();
  await expect(noteRow(page, "Undo me later")).toHaveCount(0);
  await expect.poll(async () => (await savedNote(page, "Undo me later")) === undefined).toBe(true);
});
