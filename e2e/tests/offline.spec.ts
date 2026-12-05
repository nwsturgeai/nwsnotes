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
 * A long-form note edited offline whose note changed (or was deleted) elsewhere meanwhile isn't replaced, nor
 * are the offline changes thrown away: they're saved as a new "(offline copy)" note (Specs/long-form.md,
 * "Changes queued offline"). The seed's long-form note 7, "Holiday plans", has the details "Flights\nHotel".
 */

const longFormEditor = (page: Page) => page.getByRole("dialog", { name: "Long-form note" });

/** The server's copy of a note by id. */
async function savedById(page: Page, id: number) {
  const data = (await (await page.request.get("/api/notes")).json()) as { notes: { id: number; titleText?: string; detailsText?: string }[] };
  return data.notes.find((note) => note.id === id);
}

/** Opens the long-form note's editor, goes offline, and writes `text` in its details, finishing so the change is queued. */
async function writeOffline(page: Page, context: import("@playwright/test").BrowserContext, text: string) {
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  await expect(longFormEditor(page)).toBeVisible();
  await context.setOffline(true);
  await longFormEditor(page).getByRole("textbox", { name: "Details" }).fill(text);
  await longFormEditor(page).getByRole("button", { name: "Finish" }).click();
  await expect(longFormEditor(page)).toHaveCount(0);
  await expect(offlineIcon(page)).toBeVisible();
}

test("offline changes to a long-form note that changed elsewhere meanwhile are saved as a copy", async ({ page, context }) => {
  test.setTimeout(90_000);
  await openNotes(page);
  await writeOffline(page, context, "Flights\nHotel\nWritten offline");
  expect((await page.request.put("/api/notes/7", { data: { titleText: "Holiday plans", tagIds: [2], detailsText: "Changed elsewhere" } })).ok()).toBe(true);

  await context.setOffline(false);
  await expect(offlineIcon(page)).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText(`Your offline changes to "Holiday plans" clashed with changes made elsewhere, so they were saved as a new note: "Holiday plans (offline copy)".`)).toBeVisible({ timeout: 20_000 });
  // The note keeps the change made elsewhere; the offline version is a new long-form note.
  expect((await savedById(page, 7))?.detailsText).toBe("Changed elsewhere");
  const copy = await savedNote(page, "Holiday plans (offline copy)");
  expect(copy).toBeDefined();
  expect((await savedById(page, copy!.id))?.detailsText).toBe("Flights\nHotel\nWritten offline");
  await expect(noteRow(page, /^Holiday plans \(offline copy\)/)).toBeVisible();
});

test("offline changes to a long-form note deleted elsewhere meanwhile are saved as a copy", async ({ page, context }) => {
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

test("offline changes to a long-form note nobody else changed are saved as usual", async ({ page, context }) => {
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
