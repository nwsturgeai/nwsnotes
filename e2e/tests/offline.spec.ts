import type { Page } from "@playwright/test";
import { expect, filterRow, noteRow, openNotes, test } from "./fixtures";

/** The server's copy of the note with this title, if it has one. */
async function savedNote(page: Page, title: string) {
  const response = await page.request.get("/api/notes");
  const data = (await response.json()) as { notes: { id: number; titleText?: string }[] };
  return data.notes.find((note) => note.titleText === title);
}

const offlineIcon = (page: Page) => page.getByRole("banner").getByRole("img", { name: /^Offline/ });
/** The clock on a note whose change is waiting to be sent. */
const pendingIcon = (page: Page, title: string) => noteRow(page, title).locator(".note-pending");

/** Whether the app has stored its offline copy of the data (in IndexedDB, under the admin's user id), with this many notes. */
function offlineCopyNotes(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open("nwsnotes");
        open.onerror = () => resolve(0);
        open.onsuccess = () => {
          try {
            const get = open.result.transaction("kv").objectStore("kv").get("data:1");
            get.onsuccess = () => resolve((get.result as { notes?: unknown[] } | undefined)?.notes?.length ?? 0);
            get.onerror = () => resolve(0);
          } catch {
            resolve(0);
          }
        };
      }),
  );
}

async function addNote(page: Page, title: string) {
  const box = page.getByRole("textbox", { name: "New note" });
  await box.fill(title);
  await box.press("Enter");
  await expect(noteRow(page, title)).toBeVisible();
}

test("notes added and edited offline are saved when the server is back", async ({ page, context }) => {
  // Syncing waits for the app's next check on the server (every 15 seconds), so allow time on a slow machine.
  test.setTimeout(90_000);
  await openNotes(page);
  await context.setOffline(true);

  await addNote(page, "Written offline");
  await expect(offlineIcon(page)).toBeVisible();
  await expect(offlineIcon(page)).toHaveAccessibleName("Offline: 1 change waiting");
  await expect(pendingIcon(page, "Written offline")).toBeVisible();

  await noteRow(page, "Buy milk").getByRole("button", { name: "Edit note" }).click();
  await page.getByRole("textbox", { name: "Note title" }).fill("Buy oat milk");
  await page.getByRole("button", { name: "Update" }).click();
  await noteRow(page, "Garden ideas").getByRole("button", { name: "Archive" }).click();
  await expect(offlineIcon(page)).toHaveAccessibleName("Offline: 3 changes waiting");
  expect(await savedNote(page, "Written offline")).toBeUndefined();

  await context.setOffline(false);
  await expect(offlineIcon(page)).toHaveCount(0, { timeout: 30_000 });
  await expect(pendingIcon(page, "Written offline")).toHaveCount(0, { timeout: 20_000 });
  // The waiting changes are sent one at a time (allowing for a slow machine).
  await expect.poll(async () => (await savedNote(page, "Written offline")) !== undefined, { timeout: 20_000 }).toBe(true);
  await expect.poll(async () => (await savedNote(page, "Buy oat milk")) !== undefined, { timeout: 20_000 }).toBe(true);

  // Everything is on the server, as a reload shows.
  await page.reload();
  await expect(noteRow(page, "Written offline")).toBeVisible();
  await expect(noteRow(page, "Buy oat milk")).toBeVisible();
  await expect(noteRow(page, "Garden ideas").getByRole("button", { name: "Move to bin" })).toBeVisible();
});

test("what needs the server can't be used offline", async ({ page, context }) => {
  await openNotes(page);
  await page.getByRole("tab", { name: "Work" }).click();
  await context.setOffline(true);
  // The app notices when a change can't be sent.
  await addNote(page, "Noticed offline");
  await expect(offlineIcon(page)).toBeVisible();

  await expect(page.getByRole("link", { name: "Settings" })).toHaveAttribute("aria-disabled", "true");
  await expect(filterRow(page).getByRole("button", { name: /offline/i })).toBeDisabled();
  await page.getByRole("button", { name: "Show all tags" }).click();
  await expect(page.getByRole("button", { name: "Select notes to change their tags" })).toBeDisabled();

  await context.setOffline(false);
  await expect(offlineIcon(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByRole("link", { name: "Settings" })).not.toHaveAttribute("aria-disabled", "true");
  await expect(filterRow(page).getByRole("button", { name: "Edit order" })).toBeEnabled();
});

test.describe(() => {
  // The installed app opens offline from its service worker's cache, with the notes it last had.
  test.use({ serviceWorkers: "allow" });

  test("the app opens offline, and changes made then are saved later", async ({ page, context }) => {
    await openNotes(page);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    // Once the service worker is in charge of the page, it can open it without the server.
    await page.reload();
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    await expect(noteRow(page, "Plan the team meeting")).toBeVisible();
    // The app keeps its offline copy of the data shortly after loading it.
    await expect.poll(() => offlineCopyNotes(page)).toBe(9);

    await context.setOffline(true);
    await page.reload();
    await expect(noteRow(page, "Plan the team meeting")).toBeVisible();
    await expect(offlineIcon(page)).toBeVisible();
    await addNote(page, "Opened offline");
    await expect(pendingIcon(page, "Opened offline")).toBeVisible();

    // Still waiting after the app is closed and opened again.
    await page.reload();
    await expect(pendingIcon(page, "Opened offline")).toBeVisible();

    await context.setOffline(false);
    await expect(pendingIcon(page, "Opened offline")).toHaveCount(0, { timeout: 20_000 });
    await expect.poll(async () => (await savedNote(page, "Opened offline")) !== undefined).toBe(true);
  });
});

/*
 * A long note edited offline whose note changed (or was deleted) elsewhere meanwhile isn't replaced, nor
 * are the offline changes thrown away: they're saved as a new "(offline copy)" note (Specs/long-form.md,
 * "Changes queued offline"). The seed's long note 7, "Holiday plans", has the details "Flights\nHotel".
 */

const longFormEditor = (page: Page) => page.getByRole("dialog", { name: "Long note" });

/** The server's copy of a note by id. */
async function savedById(page: Page, id: number) {
  const data = (await (await page.request.get("/api/notes")).json()) as { notes: { id: number; titleText?: string; detailsText?: string }[] };
  return data.notes.find((note) => note.id === id);
}

/** Opens the long note's editor, goes offline, and writes `text` in its details, finishing so the change is queued. */
async function writeOffline(page: Page, context: import("@playwright/test").BrowserContext, text: string) {
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  await expect(longFormEditor(page)).toBeVisible();
  await context.setOffline(true);
  await longFormEditor(page).getByRole("textbox", { name: "Details" }).fill(text);
  await longFormEditor(page).getByRole("button", { name: "Finish" }).click();
  await expect(longFormEditor(page)).toHaveCount(0);
  await expect(offlineIcon(page)).toBeVisible();
}

test("offline changes to a long note that changed elsewhere meanwhile are saved as a copy", async ({ page, context }) => {
  test.setTimeout(90_000);
  await openNotes(page);
  await writeOffline(page, context, "Flights\nHotel\nWritten offline");
  expect((await page.request.put("/api/notes/7", { data: { titleText: "Holiday plans", tagIds: [2], detailsText: "Changed elsewhere" } })).ok()).toBe(true);

  await context.setOffline(false);
  await expect(offlineIcon(page)).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText(`Your offline changes to "Holiday plans" clashed with changes made elsewhere, so they were saved as a new note: "Holiday plans (offline copy)".`)).toBeVisible({ timeout: 20_000 });
  // The note keeps the change made elsewhere; the offline version is a new long note.
  expect((await savedById(page, 7))?.detailsText).toBe("Changed elsewhere");
  const copy = await savedNote(page, "Holiday plans (offline copy)");
  expect(copy).toBeDefined();
  expect((await savedById(page, copy!.id))?.detailsText).toBe("Flights\nHotel\nWritten offline");
  await expect(noteRow(page, /^Holiday plans \(offline copy\)/)).toBeVisible();
});

test("offline changes to a long note deleted elsewhere meanwhile are saved as a copy", async ({ page, context }) => {
  test.setTimeout(90_000);
  await openNotes(page);
  await writeOffline(page, context, "Flights\nHotel\nWritten offline");
  expect((await page.request.delete("/api/notes/7")).ok()).toBe(true);

  await context.setOffline(false);
  await expect(offlineIcon(page)).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText(`"Holiday plans" was deleted elsewhere, so your offline changes were saved as a new note: "Holiday plans (offline copy)".`)).toBeVisible({ timeout: 20_000 });
  const copy = await savedNote(page, "Holiday plans (offline copy)");
  expect(copy).toBeDefined();
  expect((await savedById(page, copy!.id))?.detailsText).toBe("Flights\nHotel\nWritten offline");
});

test("offline changes to a long note nobody else changed are saved as usual", async ({ page, context }) => {
  test.setTimeout(90_000);
  await openNotes(page);
  await writeOffline(page, context, "Flights\nHotel\nWritten offline");

  await context.setOffline(false);
  await expect(offlineIcon(page)).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(async () => (await savedById(page, 7))?.detailsText, { timeout: 20_000 }).toBe("Flights\nHotel\nWritten offline");
  expect(await savedNote(page, "Holiday plans (offline copy)")).toBeUndefined();
});

test("offline changes to a regular note still replace a change made elsewhere", async ({ page, context }) => {
  test.setTimeout(90_000);
  await openNotes(page);
  const milk = (await savedNote(page, "Buy milk"))!;
  await context.setOffline(true);
  await noteRow(page, "Buy milk").getByRole("button", { name: "Edit note" }).click();
  await page.getByRole("textbox", { name: "Note title" }).fill("Buy oat milk");
  await page.getByRole("button", { name: "Update" }).click();
  await expect(offlineIcon(page)).toBeVisible();
  expect((await page.request.put(`/api/notes/${milk.id}`, { data: { titleText: "Buy bread", tagIds: [] } })).ok()).toBe(true);

  await context.setOffline(false);
  await expect(offlineIcon(page)).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(async () => (await savedById(page, milk.id))?.titleText, { timeout: 20_000 }).toBe("Buy oat milk");
});

test("an editor still open on the note closes when its offline changes were saved as a copy", async ({ page, context }) => {
  test.setTimeout(90_000);
  await page.clock.install();
  await openNotes(page);
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  await expect(longFormEditor(page)).toBeVisible();
  await context.setOffline(true);
  await longFormEditor(page).getByRole("textbox", { name: "Details" }).fill("Flights\nHotel\nTyped while offline");
  // The 30-second autosave runs and is queued; the editor stays open.
  await page.clock.fastForward(31_000);
  await expect(offlineIcon(page)).toBeVisible();
  expect((await page.request.put("/api/notes/7", { data: { titleText: "Holiday plans", tagIds: [2], detailsText: "Changed elsewhere" } })).ok()).toBe(true);

  await context.setOffline(false);
  // The app checks for the server every 15 seconds.
  await page.clock.fastForward(16_000);
  await expect(longFormEditor(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByText(/saved as a new note: "Holiday plans \(offline copy\)"/)).toBeVisible();
  expect((await savedById(page, 7))?.detailsText).toBe("Changed elsewhere");
});

/*
 * Long notes and going offline (Specs/long-form.md, "Long notes and going offline", "Offline for 5 minutes"
 * and "Handwriting that doesn't load"): an existing long note is always opened from the server's version, and
 * only read offline; an editor left open offline with nothing written closes after 5 minutes.
 */

const readOnlyLine = (page: Page) => longFormEditor(page).getByRole("status").filter({ hasText: /read only/i });

/** A PNG data URL with a black square on it, made in the page. */
function inkImage(page: Page, size = 120): Promise<string> {
  return page.evaluate((side) => {
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#000";
    context.fillRect(10, 10, side - 20, side - 20);
    return canvas.toDataURL("image/png");
  }, size);
}

/** Adds a handwritten long note on the server, with these pages, and reloads so the list has it. */
async function addSketch(page: Page, title: string, pages: string[]): Promise<number> {
  const [first, ...more] = pages;
  const response = await page.request.post("/api/notes", {
    data: { titleText: title, tagIds: [2], detailsImage: first, ...(more.length > 0 && { detailsMorePages: more }) },
  });
  expect(response.ok()).toBe(true);
  const { id } = (await response.json()) as { id: number };
  await page.reload();
  await expect(noteRow(page, new RegExp(`^${title}`))).toBeVisible();
  return id;
}

/** The server's pages of a handwritten note. */
async function savedPages(page: Page, id: number): Promise<string[]> {
  const note = (await (await page.request.get(`/api/notes/${id}`)).json()) as { detailsImage?: string; detailsMorePages?: string[] };
  return [note.detailsImage ?? "", ...(note.detailsMorePages ?? [])];
}

/** How many of the canvas's pixels have ink on them. */
function inkPixels(canvas: import("@playwright/test").Locator): Promise<number> {
  return canvas.evaluate((element: HTMLCanvasElement) => {
    const data = element.getContext("2d")!.getImageData(0, 0, element.width, element.height).data;
    let count = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) count++;
    return count;
  });
}

/** Draws a line across part of a canvas with the mouse. */
async function draw(page: Page, canvas: import("@playwright/test").Locator, from = 0.2, to = 0.6) {
  const box = (await canvas.boundingBox())!;
  const y = box.y + box.height * 0.7;
  await page.mouse.move(box.x + box.width * from, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to, y, { steps: 12 });
  await page.mouse.up();
}

test("an existing long note opens read only offline, and can be edited once back online", async ({ page, context }) => {
  test.setTimeout(60_000);
  await openNotes(page);
  await context.setOffline(true);
  // The app notices it's offline when a change can't be sent.
  await addNote(page, "Noticed offline");
  await expect(offlineIcon(page)).toBeVisible();

  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  const editor = longFormEditor(page);
  await expect(editor).toBeVisible();
  await expect(readOnlyLine(page)).toBeVisible();
  await expect(editor.getByRole("button", { name: "Read only" })).toBeVisible();
  const details = editor.getByRole("textbox", { name: "Details" });
  await expect(details).toHaveValue("Flights\nHotel");
  await expect(details).not.toBeEditable();
  await expect(editor.getByRole("button", { name: "Edit title" })).toBeDisabled();

  // Back online, the note is fetched again and can be edited.
  await context.setOffline(false);
  await expect(readOnlyLine(page)).toHaveCount(0, { timeout: 30_000 });
  await expect(details).toBeEditable();
  await details.fill("Flights\nHotel\nCar hire");
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(editor).toHaveCount(0);
  await expect.poll(async () => (await savedById(page, 7))?.detailsText).toBe("Flights\nHotel\nCar hire");
});

test("a handwritten long note opens read only offline", async ({ page, context }) => {
  await openNotes(page);
  const ink = await inkImage(page);
  const id = await addSketch(page, "Sketch", [ink]);
  await context.setOffline(true);
  await addNote(page, "Noticed offline");
  await expect(offlineIcon(page)).toBeVisible();

  await noteRow(page, /^Sketch/).getByRole("button", { name: "Edit note" }).click();
  await expect(readOnlyLine(page)).toBeVisible();
  const canvas = longFormEditor(page).getByRole("img", { name: "Details of the long note" });
  await expect.poll(() => inkPixels(canvas)).toBeGreaterThan(0);
  const before = await inkPixels(canvas);
  await draw(page, canvas, 0.05, 0.95);
  expect(await inkPixels(canvas)).toBe(before);
  await longFormEditor(page).getByRole("button", { name: "Finish" }).click();
  await expect(longFormEditor(page)).toHaveCount(0);
  await context.setOffline(false);
  expect(await savedPages(page, id)).toEqual([ink]);
});

test("a long note created offline can be opened and edited again offline", async ({ page, context }) => {
  await openNotes(page);
  await context.setOffline(true);
  await addNote(page, "Noticed offline");
  await expect(offlineIcon(page)).toBeVisible();

  await page.getByRole("button", { name: "Show all tags" }).click();
  await page.getByRole("button", { name: "Create long note" }).click();
  const editor = longFormEditor(page);
  await editor.getByRole("textbox", { name: "Long note title" }).fill("Trip notes");
  await editor.getByRole("button", { name: "Accept title" }).click();
  await editor.getByRole("textbox", { name: "Details" }).fill("Packing");
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(editor).toHaveCount(0);

  await noteRow(page, /^Trip notes/).getByRole("button", { name: "Edit note" }).click();
  await expect(editor.getByRole("textbox", { name: "Details" })).toBeEditable();
  await expect(readOnlyLine(page)).toHaveCount(0);
  await editor.getByRole("textbox", { name: "Details" }).fill("Packing\nTickets");
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(editor).toHaveCount(0);
});

test("offline, nothing changes another long note already on the server", async ({ page, context }) => {
  await openNotes(page);
  await context.setOffline(true);
  await addNote(page, "Noticed offline");
  await expect(offlineIcon(page)).toBeVisible();

  // Convert to long note.
  await page.getByRole("button", { name: "Show all tags" }).click();
  await noteRow(page, "Buy milk").getByRole("button", { name: "Edit note" }).click();
  const convert = page.getByRole("button", { name: "Convert to long note" });
  await expect(convert).toBeDisabled();
  await expect(convert).toHaveAttribute("title", "Not available offline");
  await page.getByRole("button", { name: "Cancel" }).click();

  // In a long note created offline: appending the selection to an existing note.
  await page.getByRole("button", { name: "Create long note" }).click();
  const editor = longFormEditor(page);
  await editor.getByRole("textbox", { name: "Long note title" }).fill("Offline list");
  await editor.getByRole("button", { name: "Accept title" }).click();
  const details = editor.getByRole("textbox", { name: "Details" });
  await details.fill("Tea\nCoffee");
  await details.selectText();
  await editor.getByRole("button", { name: "Copy or cut the selection" }).click();
  const menu = page.getByRole("menu", { name: "Selection options" });
  await expect(menu.getByRole("menuitem", { name: "Copy selection and append to existing" })).toBeDisabled();
  await expect(menu.getByRole("menuitem", { name: "Cut selection and append to existing" })).toBeDisabled();
  await expect(menu.getByRole("menuitem", { name: "Copy selection to new note" })).toBeEnabled();
});

test("opening a long note fetches the server's version, even when the list's copy is out of date", async ({ page }) => {
  await openNotes(page);
  // The list is given an out-of-date copy of the note.
  await page.route("**/api/notes", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const data = (await response.json()) as { notes: { id: number; detailsText?: string }[] };
    for (const note of data.notes) if (note.id === 7) note.detailsText = "Out of date";
    await route.fulfill({ response, json: data });
  });
  await page.reload();
  await expect(noteRow(page, /^Holiday plans/)).toBeVisible();

  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  await expect(longFormEditor(page).getByRole("textbox", { name: "Details" })).toHaveValue("Flights\nHotel");
  await expect(longFormEditor(page).getByRole("textbox", { name: "Details" })).toBeEditable();
});

test("an editor left open offline closes after 5 minutes when nothing was written", async ({ page, context }) => {
  test.setTimeout(60_000);
  await page.clock.install();
  await openNotes(page);
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  const details = longFormEditor(page).getByRole("textbox", { name: "Details" });
  await expect(details).toBeEditable();
  await context.setOffline(true);
  const startedAt = await page.evaluate(() => Date.now());

  // Not yet after 4 minutes (the app notices it's offline meanwhile).
  await page.clock.runFor(4 * 60_000);
  await expect(offlineIcon(page)).toBeVisible();
  await expect(longFormEditor(page)).toBeVisible();
  // The app asks the server once a minute, so it may notice up to a minute after the connection went.
  for (let step = 0; step < 10 && (await longFormEditor(page).count()) > 0; step++) await page.clock.runFor(15_000);
  await expect(longFormEditor(page)).toHaveCount(0);
  // It went within 5 to 6 minutes of the connection going.
  expect(await page.evaluate(() => Date.now())).toBeLessThan(startedAt + 6 * 60_000 + 20_000);
  await expect(page.getByText(`"Holiday plans" was closed after 5 minutes offline. It can be read while offline, and edited once you're back online.`)).toBeVisible();
});

test("a read-only editor stays open offline for more than 5 minutes, and after sleeping", async ({ page, context }) => {
  test.setTimeout(60_000);
  await page.clock.install();
  await openNotes(page);
  await context.setOffline(true);
  // The app notices it's offline when a change can't be sent.
  await addNote(page, "Noticed offline");
  await expect(offlineIcon(page)).toBeVisible();

  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  const editor = longFormEditor(page);
  await expect(readOnlyLine(page)).toBeVisible();

  // Left alone well past the 5 minutes, with the editor's checks every 15 seconds.
  await page.clock.runFor(10 * 60_000);
  await expect(editor).toBeVisible();
  await expect(readOnlyLine(page)).toBeVisible();

  // The tablet sleeps and wakes 6 minutes later, still without a connection.
  await page.clock.fastForward(6 * 60_000);
  await page.clock.runFor(30_000);
  await expect(editor).toBeVisible();
  await expect(readOnlyLine(page)).toBeVisible();
  await expect(editor.getByRole("textbox", { name: "Details" })).toHaveValue("Flights\nHotel");
  await expect(page.getByText(/was closed after 5 minutes offline/)).toHaveCount(0);
});

/** Turns stylus mode on in Settings (it's remembered on this device) and goes back to the notes. */
async function turnOnStylusMode(page: Page) {
  await page.getByRole("link", { name: "Settings" }).click();
  // The switch's check box is hidden behind its drawn track, so its label is tapped.
  await page.locator("label.switch").filter({ hasText: "Stylus mode" }).click();
  await expect(page.getByRole("switch", { name: "Stylus mode" })).toBeChecked();
  await page.getByRole("link", { name: "← Notes" }).click();
  await expect(page.getByRole("img", { name: "Stylus mode is on" })).toBeVisible();
}

test("in stylus mode, an editor with its typed details locked turns read only after 5 minutes offline, and is fetched again online", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await page.clock.install();
  await openNotes(page);
  await turnOnStylusMode(page);
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  const editor = longFormEditor(page);
  const details = editor.getByRole("textbox", { name: "Details" });
  await expect(details).toHaveValue("Flights\nHotel");
  await expect(editor.getByRole("button", { name: "Unlock the details for typing" })).toBeVisible();
  await context.setOffline(true);

  // Past the 5 minutes (the app notices it's offline within a minute of the connection going).
  await page.clock.runFor(4 * 60_000);
  await expect(offlineIcon(page)).toBeVisible();
  for (let step = 0; step < 10 && (await readOnlyLine(page).count()) === 0; step++) await page.clock.runFor(15_000);
  await expect(readOnlyLine(page)).toBeVisible();
  await expect(editor.getByRole("button", { name: "Read only" })).toBeVisible();
  await expect(editor.getByRole("button", { name: "Unlock the details for typing" })).toHaveCount(0);
  await expect(editor.getByRole("button", { name: "Edit title" })).toBeDisabled();
  await expect(details).not.toBeEditable();
  await expect(details).toHaveValue("Flights\nHotel");

  // It stays open, read only, however long it's offline.
  await page.clock.runFor(10 * 60_000);
  await expect(editor).toBeVisible();
  await expect(readOnlyLine(page)).toBeVisible();
  await expect(page.getByText(/was closed after 5 minutes offline/)).toHaveCount(0);

  // Changed on another device meanwhile: back online, the editor is fetched again and shows that version.
  await context.setOffline(false);
  const changed = await page.request.put("/api/notes/7", { data: { titleText: "Holiday plans", tagIds: [2], detailsText: "Flights\nHotel\nChanged elsewhere" } });
  expect(changed.ok()).toBe(true);
  for (let step = 0; step < 10 && (await readOnlyLine(page).count()) > 0; step++) await page.clock.runFor(15_000);
  await expect(readOnlyLine(page)).toHaveCount(0);
  await expect(details).toHaveValue("Flights\nHotel\nChanged elsewhere");
  // The details start locked again, and one tap unlocks them.
  await expect(details).not.toBeEditable();
  await editor.getByRole("button", { name: "Unlock the details for typing" }).click();
  await expect(details).toBeEditable();
});

test("in stylus mode, an editor with its typed details unlocked still closes after 5 minutes offline", async ({ page, context }) => {
  test.setTimeout(60_000);
  await page.clock.install();
  await openNotes(page);
  await turnOnStylusMode(page);
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  const editor = longFormEditor(page);
  await editor.getByRole("button", { name: "Unlock the details for typing" }).click();
  await expect(editor.getByRole("textbox", { name: "Details" })).toBeEditable();
  await context.setOffline(true);

  await page.clock.runFor(4 * 60_000);
  await expect(offlineIcon(page)).toBeVisible();
  for (let step = 0; step < 10 && (await editor.count()) > 0; step++) await page.clock.runFor(15_000);
  await expect(editor).toHaveCount(0);
  await expect(page.getByText(/"Holiday plans" was closed after 5 minutes offline/)).toBeVisible();
});

test("an editor written in offline stays open", async ({ page, context }) => {
  test.setTimeout(60_000);
  await page.clock.install();
  await openNotes(page);
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  const details = longFormEditor(page).getByRole("textbox", { name: "Details" });
  await expect(details).toBeEditable();
  await context.setOffline(true);
  await page.clock.runFor(60_000);
  await expect(offlineIcon(page)).toBeVisible();
  await details.fill("Flights\nHotel\nWritten offline");

  await page.clock.runFor(10 * 60_000);
  await expect(longFormEditor(page)).toBeVisible();
  await expect(details).toHaveValue("Flights\nHotel\nWritten offline");
});

test("after sleeping for more than 5 minutes, an editor that wakes up offline closes", async ({ page, context }) => {
  test.setTimeout(60_000);
  await page.clock.install();
  await openNotes(page);
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  await expect(longFormEditor(page).getByRole("textbox", { name: "Details" })).toBeEditable();

  // The tablet sleeps (no timers run), and wakes 6 minutes later without a connection.
  await context.setOffline(true);
  await page.clock.fastForward(6 * 60_000);
  await expect(longFormEditor(page)).toHaveCount(0);
  await expect(page.getByText(/"Holiday plans" was closed after 5 minutes offline/)).toBeVisible();
});

test("after sleeping, an editor that wakes up online stays open", async ({ page }) => {
  test.setTimeout(60_000);
  await page.clock.install();
  await openNotes(page);
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  await expect(longFormEditor(page).getByRole("textbox", { name: "Details" })).toBeEditable();

  await page.clock.fastForward(6 * 60_000);
  await page.clock.runFor(30_000);
  await expect(longFormEditor(page)).toBeVisible();
  await expect(longFormEditor(page).getByRole("textbox", { name: "Details" })).toBeEditable();
});

test("a page can't be written on before its handwriting has loaded, and untouched pages are saved as they were", async ({ page }) => {
  await openNotes(page);
  const first = await inkImage(page, 120);
  const second = await inkImage(page, 160);
  const id = await addSketch(page, "Two pages", [first, second]);
  // Saved handwriting takes a while to load.
  await page.evaluate(() => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      configurable: true,
      get() {
        return descriptor.get!.call(this);
      },
      set(value: string) {
        if (value.startsWith("data:image/png")) window.setTimeout(() => descriptor.set!.call(this, value), 1500);
        else descriptor.set!.call(this, value);
      },
    });
  });

  await noteRow(page, /^Two pages/).getByRole("button", { name: "Edit note" }).click();
  const canvas = longFormEditor(page).getByRole("img", { name: "Details of the long note" });
  await expect(canvas).toBeVisible();
  // Too soon: nothing is drawn.
  await draw(page, canvas, 0.05, 0.95);
  expect(await inkPixels(canvas)).toBe(0);
  // Once loaded, it shows the saved writing, and can be written on.
  await expect.poll(() => inkPixels(canvas), { timeout: 5_000 }).toBeGreaterThan(0);
  const loaded = await inkPixels(canvas);
  await draw(page, canvas, 0.6, 0.9);
  expect(await inkPixels(canvas)).toBeGreaterThan(loaded);
  await longFormEditor(page).getByRole("button", { name: "Finish" }).click();
  await expect(longFormEditor(page)).toHaveCount(0);

  const [savedFirst, savedSecond] = await savedPages(page, id);
  expect(savedFirst).not.toBe(first);
  expect(savedFirst).toMatch(/^data:image\/png;base64,/);
  // The second page wasn't touched: it's saved exactly as it was.
  expect(savedSecond).toBe(second);
});

test("a page whose handwriting can't be loaded makes the note read only", async ({ page }) => {
  await openNotes(page);
  const ink = await inkImage(page);
  const id = await addSketch(page, "Damaged", [ink]);
  // The image can't be decoded here.
  await page.evaluate(() => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      configurable: true,
      get() {
        return descriptor.get!.call(this);
      },
      set(value: string) {
        descriptor.set!.call(this, value.startsWith("data:image/png") ? "data:image/png;base64,AAAA" : value);
      },
    });
  });

  await noteRow(page, /^Damaged/).getByRole("button", { name: "Edit note" }).click();
  await expect(longFormEditor(page).getByText("Page 1's handwriting couldn't be loaded, so this note can't be changed here. Close it and open it again.")).toBeVisible();
  await expect(readOnlyLine(page)).toBeVisible();
  const canvas = longFormEditor(page).getByRole("img", { name: "Details of the long note" });
  await draw(page, canvas, 0.05, 0.95);
  expect(await inkPixels(canvas)).toBe(0);
  await longFormEditor(page).getByRole("button", { name: "Finish" }).click();
  await expect(longFormEditor(page)).toHaveCount(0);
  expect(await savedPages(page, id)).toEqual([ink]);
});
