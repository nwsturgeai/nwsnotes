import type { Page } from "@playwright/test";
import { editorMenuItem, expect, noteRow, openNotes, test } from "./fixtures";

/*
 * One editor per long note across windows (Specs/long-form.md, "Editing the same note in two
 * windows"): two pages of the same browser, logged in as the same user. The seed has the long note 7,
 * "Holiday plans", with the details "Flights\nHotel".
 */

const TITLE = "Holiday plans";
const editor = (page: Page) => page.getByRole("dialog", { name: "Long note" });
const details = (page: Page) => editor(page).getByRole("textbox", { name: "Details" });
/** The padlock of an editor that's locked by another window (or waiting to take the note over). */
const takePadlock = (page: Page) => editor(page).getByRole("button", { name: "Edit the note here" });
/** The open padlock of an editor that has the note while another window has it open too. */
const alsoOpen = (page: Page) => editor(page).getByRole("button", { name: "Also open in another window" });

/** The server's copy of the note. */
async function saved(page: Page): Promise<{ detailsText?: string; titleText?: string }> {
  const data = (await (await page.request.get("/api/notes")).json()) as { notes: { id: number; titleText?: string; detailsText?: string }[] };
  return data.notes.find((note) => note.id === 7)!;
}

async function openEditor(page: Page) {
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  await expect(editor(page)).toBeVisible();
}

/**
 * Makes this page leave out some of the editor messages it sends (by type), to stand for a window that has gone
 * quiet or that can't finish saving. Call before the page loads; `window.__drop` then names the types.
 */
async function canDropMessages(page: Page) {
  await page.addInitScript(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      try {
        const message = JSON.parse(String(data)) as { type: string };
        if (((window as unknown as { __drop?: string[] }).__drop ?? []).includes(message.type)) return;
      } catch {
        // Not one of ours.
      }
      return send.call(this, data);
    };
  });
}
const drop = (page: Page, types: string[]) => page.evaluate((list) => ((window as unknown as { __drop: string[] }).__drop = list), types);

/** Two pages of one browser, the first with the editor open. */
async function twoPages(page: Page, context: import("@playwright/test").BrowserContext) {
  await openNotes(page);
  await openEditor(page);
  const other = await context.newPage();
  await openNotes(other);
  return other;
}

test("opening a note that's open in another window locks that one, after it saves what's unsaved", async ({ page, context }) => {
  await openNotes(page);
  await openEditor(page);
  await details(page).fill("Flights\nHotel\nTypo here");
  // Not saved yet: the 30-second wait hasn't run out.
  expect((await saved(page)).detailsText).toBe("Flights\nHotel");

  const other = await context.newPage();
  await openNotes(other);
  await openEditor(other);

  // The first window locks and saves; the second then shows what was saved, and can be typed in.
  await expect(takePadlock(page)).toBeVisible();
  await expect(details(page)).not.toBeEditable();
  await expect(details(other)).toHaveValue("Flights\nHotel\nTypo here");
  await expect(details(other)).toBeEditable();
  expect((await saved(page)).detailsText).toBe("Flights\nHotel\nTypo here");
  // The window that has it shows it's also open elsewhere, and can't be taken for a button to press.
  await expect(alsoOpen(other)).toBeVisible();
  await expect(takePadlock(other)).toHaveCount(0);
});

test("a locked editor can't change anything, and Finish closes it without saving", async ({ page, context }) => {
  const other = await twoPages(page, context);
  await openEditor(other);
  await expect(takePadlock(page)).toBeVisible();

  await expect(editor(page).getByRole("textbox", { name: "Long note title" })).toBeDisabled();
  await expect(details(page)).not.toBeEditable();
  await expect(editor(page).getByRole("button", { name: "Edit title" })).toBeDisabled();
  await expect(await editorMenuItem(editor(page), /due date/)).toBeDisabled();
  await page.keyboard.press("Escape");
  // The note's tags and parent, in the add area, can't be changed either; "Add a regular note" and Finish still work.
  const tags = page.locator(".new-note").getByRole("group", { name: "Long note tags" });
  await expect(tags.getByRole("group", { name: "Area", exact: true }).getByRole("button", { name: "Home", exact: true })).toBeDisabled();
  await expect(tags.getByRole("button", { name: /^Parent: / })).toBeDisabled();
  await expect(tags.getByRole("button", { name: "Add a regular note" })).toBeEnabled();
  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect(editor(page)).toHaveCount(0);
  // The other window still holds it.
  await expect(details(other)).toBeEditable();
});

test("tapping the padlock takes the note over, and the window that had it saves first", async ({ page, context }) => {
  const other = await twoPages(page, context);
  await openEditor(other);
  await expect(takePadlock(page)).toBeVisible();
  await expect(details(other)).toBeEditable();

  await details(other).fill("Flights\nHotel\nFrom the second window");
  await takePadlock(page).click();

  // The first window now has the note, showing what the second one saved, and the second is locked.
  await expect(details(page)).toHaveValue("Flights\nHotel\nFrom the second window");
  await expect(details(page)).toBeEditable();
  await expect(alsoOpen(page)).toBeVisible();
  await expect(takePadlock(other)).toBeVisible();
  await expect(details(other)).not.toBeEditable();
  expect((await saved(page)).detailsText).toBe("Flights\nHotel\nFrom the second window");
});

test("a locked editor shows each save of the window that has the note, and says when", async ({ page, context }) => {
  // The window that has the note saves every 30 seconds: its clock is moved on to say when.
  const other = await context.newPage();
  await other.clock.install();
  await openNotes(page);
  await openEditor(page);
  await openNotes(other);
  await openEditor(other);
  await expect(takePadlock(page)).toBeVisible();
  await expect(editor(page).locator(".lf-live")).toContainText("Editing in another window · updated just now");

  await details(other).fill("Flights\nHotel\nNew line from the other window");
  await other.clock.fastForward(31_000);
  await expect.poll(async () => (await saved(page)).detailsText).toBe("Flights\nHotel\nNew line from the other window");
  await expect(details(page)).toHaveValue("Flights\nHotel\nNew line from the other window", { timeout: 10_000 });
  await expect(details(page)).not.toBeEditable();
  await expect(editor(page).locator(".lf-live-dot.ring")).toBeVisible();
});

test("a locked editor stays scrolled where it was when the text changes", async ({ page, context }) => {
  const lines = Array.from({ length: 80 }, (_, i) => `Line ${i + 1}`).join("\n");
  expect((await page.request.put("/api/notes/7", { data: { titleText: TITLE, tagIds: [2], detailsText: lines } })).ok()).toBe(true);
  const other = await context.newPage();
  await other.clock.install();
  await openNotes(page);
  await openEditor(page);
  await openNotes(other);
  await openEditor(other);
  await expect(takePadlock(page)).toBeVisible();

  await details(page).evaluate((box) => (box.scrollTop = 400));
  const before = await details(page).evaluate((box) => box.scrollTop);
  expect(before).toBeGreaterThan(100);
  await details(other).fill(`${lines}\nA last line`);
  await other.clock.fastForward(31_000);
  await expect(details(page)).toHaveValue(`${lines}\nA last line`, { timeout: 10_000 });
  expect(await details(page).evaluate((box) => box.scrollTop)).toBe(before);
});

test("a locked editor closes when the note is deleted elsewhere", async ({ page, context }) => {
  const other = await twoPages(page, context);
  await openEditor(other);
  await expect(takePadlock(page)).toBeVisible();
  expect((await page.request.delete("/api/notes/7")).ok()).toBe(true);
  await expect(editor(page)).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByText("That note has been deleted.")).toBeVisible();
});

test("a window that closes leaves the note free to take at once", async ({ page, context }) => {
  const other = await twoPages(page, context);
  await openEditor(other);
  await expect(takePadlock(page)).toBeVisible();
  await other.close();
  await takePadlock(page).click();
  await expect(details(page)).toBeEditable({ timeout: 2_000 });
  await expect(alsoOpen(page)).toHaveCount(0);
});

test("a window that doesn't answer is taken over from after 3 seconds, with a notice", async ({ page, context }) => {
  await canDropMessages(page);
  await openNotes(page);
  await openEditor(page);
  await drop(page, ["saving", "released", "not-released"]);
  const other = await context.newPage();
  await other.clock.install();
  await openNotes(other);
  await openEditor(other);

  // Waiting: a spinner for a padlock, and the line says so.
  await expect(takePadlock(other)).toHaveAttribute("title", /Waiting for the other window to save/);
  await expect(details(other)).not.toBeEditable();
  await other.clock.fastForward(3_100);
  await expect(details(other)).toBeEditable();
  await expect(other.getByText("The other window didn't answer.")).toBeVisible();
});

test("a window that says it's saving is waited for up to 30 seconds", async ({ page, context }) => {
  await canDropMessages(page);
  await openNotes(page);
  await openEditor(page);
  await drop(page, ["released"]);
  const other = await context.newPage();
  await other.clock.install();
  await openNotes(other);
  await openEditor(other);
  await expect(takePadlock(other)).toHaveAttribute("title", /Waiting for the other window to save/);

  // It answered "saving", so 3 seconds isn't the end of it.
  await other.clock.fastForward(5_000);
  await expect(details(other)).not.toBeEditable();
  await other.clock.fastForward(26_000);
  await expect(details(other)).toBeEditable();
  await expect(other.getByText("The other window didn't finish saving.")).toBeVisible();
});

test("tapping the spinner takes the note over at once", async ({ page, context }) => {
  await canDropMessages(page);
  await openNotes(page);
  await openEditor(page);
  await drop(page, ["released"]);
  const other = await context.newPage();
  await openNotes(other);
  await openEditor(other);
  await expect(takePadlock(other)).toHaveAttribute("title", /tap to take over now/);
  await takePadlock(other).click();
  await expect(details(other)).toBeEditable();
  await expect(other.getByText("The other window didn't")).toHaveCount(0);
});

test("a window with a question to answer won't hand the note over", async ({ page, context }) => {
  await openNotes(page);
  await openEditor(page);
  // The note changes elsewhere, so this window's next save is refused and it asks which version to keep.
  await details(page).fill("Flights\nHotel\nMine");
  expect((await page.request.put("/api/notes/7", { data: { titleText: TITLE, tagIds: [2], detailsText: "Theirs" } })).ok()).toBe(true);
  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect(page.locator("dialog.confirm-dialog").filter({ hasText: /changed somewhere else/ })).toBeVisible();

  const other = await context.newPage();
  await openNotes(other);
  await openEditor(other);
  await expect(other.getByText("The other window has a question to answer first.")).toBeVisible();
  await expect(details(other)).not.toBeEditable();
  await expect(takePadlock(other)).toBeVisible();
});

// ---- Stylus mode, handwriting, pinned notes, three windows, and a lost connection ----

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";

test("in stylus mode the one padlock is also the lock: closed to type here, and open once the note is taken", async ({ page, context }) => {
  await context.addInitScript(() => localStorage.setItem("nwsnotes.stylusMode", "on"));
  await openNotes(page);
  await openEditor(page);
  // This window has the note, and nobody else has it open: the padlock is the one for typing.
  const typing = editor(page).getByRole("button", { name: "Unlock the details for typing" });
  await expect(typing).toHaveAttribute("aria-pressed", "false");

  const other = await context.newPage();
  await openNotes(other);
  await openEditor(other);
  // The first window is locked by the second: its padlock says so. The second has the note, and says it's also open elsewhere.
  await expect(takePadlock(page)).toBeVisible();
  await expect(typing).toHaveCount(0);
  await expect(editor(other).getByRole("button", { name: "Unlock the details for typing" })).toHaveAttribute("title", /also open in another window/);

  // One tap takes the note, and unlocks the typing too.
  await takePadlock(page).click();
  await expect(typing).toHaveAttribute("aria-pressed", "true");
  await expect(details(page)).toBeEditable();
  await expect(takePadlock(other)).toBeVisible();
});

test("a handwritten note locked by another window can be paged through, but not changed", async ({ page, context }) => {
  await context.addInitScript(() => localStorage.setItem("nwsnotes.stylusMode", "on"));
  const made = await page.request.post("/api/notes", { data: { titleText: "Sketch", tagIds: [], detailsImage: PIXEL, detailsMorePages: [PIXEL] } });
  expect(made.ok(), await made.text()).toBe(true);
  await openNotes(page);
  await noteRow(page, /^Sketch/).getByRole("button", { name: "Edit note" }).click();
  await expect(editor(page)).toBeVisible();
  const other = await context.newPage();
  await openNotes(other);
  await noteRow(other, /^Sketch/).getByRole("button", { name: "Edit note" }).click();

  await expect(takePadlock(page)).toBeVisible();
  // Locked: no drawing tools, no page changes, no Cancel; the pages can still be turned and the note exported.
  await expect(editor(page).getByRole("button", { name: "Eraser" })).toBeDisabled();
  await expect(editor(page).getByRole("button", { name: "Page options" })).toBeEnabled();
  await expect(editor(page).getByRole("button", { name: "Previous page" })).toBeDisabled();
  await expect(editor(page).getByRole("button", { name: "Next page" })).toBeEnabled();
  await editor(page).getByRole("button", { name: "Next page" }).click();
  await expect(editor(page).getByText("2/2")).toBeVisible();
  // On the last page, Next page would add one: not while locked.
  await expect(editor(page).getByRole("button", { name: "Next page" })).toBeDisabled();
  // The "updated" line goes before the padlock, the "…" menu and Finish.
  const live = editor(page).locator(".lf-live");
  await expect(live).toBeVisible();
  const [liveBox, padlockBox] = await Promise.all([live.boundingBox(), editor(page).getByRole("button", { name: "Edit the note here" }).boundingBox()]);
  expect(liveBox!.x + liveBox!.width).toBeLessThanOrEqual(padlockBox!.x);
  // Export can still be chosen.
  await expect(await editorMenuItem(editor(page), "Export as image")).toBeEnabled();
  await page.keyboard.press("Escape");
});

test("a pinned note's editor is locked by another window too", async ({ page, context }) => {
  expect((await page.request.post("/api/tabs", { data: { name: "Holiday", noteId: 7, categories: [] } })).status()).toBe(201);
  await openNotes(page);
  await page.getByRole("tablist", { name: "Tabs", exact: true }).getByRole("tab", { name: "Holiday" }).click();
  await expect(editor(page)).toBeVisible();
  await expect(details(page)).toBeEditable();

  const other = await context.newPage();
  await openNotes(other);
  await openEditor(other);
  await expect(takePadlock(page)).toBeVisible();
  await expect(details(page)).not.toBeEditable();
  await takePadlock(page).click();
  await expect(details(page)).toBeEditable();
  await expect(takePadlock(other)).toBeVisible();
});

test("with three windows, the newest to claim the note has it", async ({ page, context }) => {
  await openNotes(page);
  await openEditor(page);
  const second = await context.newPage();
  await openNotes(second);
  await openEditor(second);
  const third = await context.newPage();
  await openNotes(third);
  await openEditor(third);

  await expect(details(third)).toBeEditable();
  await expect(takePadlock(page)).toBeVisible();
  await expect(takePadlock(second)).toBeVisible();
  await expect(alsoOpen(third)).toBeVisible();

  // The first window takes it back, and the third is locked in its turn.
  await details(third).fill("Flights\nHotel\nFrom the third");
  await takePadlock(page).click();
  await expect(details(page)).toHaveValue("Flights\nHotel\nFrom the third");
  await expect(details(page)).toBeEditable();
  await expect(takePadlock(third)).toBeVisible();
  await expect(takePadlock(second)).toBeVisible();
});

test("two windows that both think they have the note after a lost connection settle on one", async ({ page, context }) => {
  // The first window can have its connection cut, and kept from coming back until it's let.
  await page.addInitScript(() => {
    const w = window as unknown as { __block: boolean; __sockets: WebSocket[]; WebSocket: typeof WebSocket };
    const Original = w.WebSocket;
    w.__block = false;
    w.__sockets = [];
    w.WebSocket = class extends Original {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(w.__block ? "ws://127.0.0.1:1/blocked" : url, protocols);
        w.__sockets.push(this);
      }
    } as typeof WebSocket;
  });
  await openNotes(page);
  await openEditor(page);
  await page.evaluate(() => {
    const w = window as unknown as { __block: boolean; __sockets: WebSocket[] };
    w.__block = true;
    w.__sockets.forEach((socket) => socket.close());
  });

  // Meanwhile the server has told the second window the first has gone, so it takes the note without asking.
  const other = await context.newPage();
  await openNotes(other);
  await openEditor(other);
  await expect(details(other)).toBeEditable();
  await expect(takePadlock(other)).toHaveCount(0);
  // The first, cut off, doesn't know: it's still editable.
  await expect(details(page)).toBeEditable();

  // It reconnects: exactly one of them is left with the note.
  await page.evaluate(() => ((window as unknown as { __block: boolean }).__block = false));
  await expect(page.locator("dialog.confirm-dialog")).toHaveCount(0);
  await expect.poll(async () => [await takePadlock(page).count(), await takePadlock(other).count()].reduce((a, b) => a + b), { timeout: 20_000 }).toBe(1);
  const lockedOne = (await takePadlock(page).count()) === 1 ? page : other;
  const holder = lockedOne === page ? other : page;
  await expect(details(holder)).toBeEditable();
  await expect(details(lockedOne)).not.toBeEditable();
});
