import { request as newRequest, type APIRequestContext, type Page } from "@playwright/test";
import { allSaved, addArea, expect, noteRow, noteTitles, openNotes, pills, selectTab, shareTag, test } from "./fixtures";

/*
 * Parent notes: any note, long ones included, can go inside a long note, making a tree. The
 * seed's "Holiday plans" (note 7, Home) is long, with "Book flights" (8, Home) inside it.
 */

const HOLIDAY_PLANS = 7;
const BOOK_FLIGHTS = 8;
const HOME = 2;
const WORK = 1;

interface ApiNote {
  id: number;
  titleText?: string;
  tagIds: number[];
  parentId?: number;
  detailsText?: string;
}

const editor = (page: Page) => page.getByRole("dialog", { name: "Long note" });
const parentDialog = (page: Page) => page.getByRole("dialog", { name: "Parent note" });
const longFormFilter = (page: Page) => page.getByRole("group", { name: "Long", exact: true });

async function notesOf(request: APIRequestContext): Promise<ApiNote[]> {
  return ((await (await request.get("/api/notes")).json()) as { notes: ApiNote[] }).notes;
}

async function savedNote(request: APIRequestContext, title: string): Promise<ApiNote | undefined> {
  return (await notesOf(request)).find((note) => note.titleText === title);
}

/** Adds a note through the API: long with `long`, inside `parentId` if given. */
async function addNote(request: APIRequestContext, title: string, options: { long?: boolean; parentId?: number; tagIds?: number[] } = {}) {
  const response = await request.post("/api/notes", {
    data: { titleText: title, tagIds: options.tagIds ?? [HOME], ...(options.long && { detailsText: "" }), ...(options.parentId && { parentId: options.parentId }) },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as ApiNote;
}

/** Edits a note through the API, keeping its title, tags and details. */
function editNote(request: APIRequestContext, note: ApiNote, change: Record<string, unknown>) {
  return request.put(`/api/notes/${note.id}`, {
    data: { titleText: note.titleText, tagIds: note.tagIds, ...(note.detailsText !== undefined && { detailsText: note.detailsText }), ...change },
  });
}

/** Opens the Parent pop-up from the expanded add area, ticks `title` (or unticks everything), and sets it. */
async function chooseParent(page: Page, title: string | undefined) {
  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  const dialog = parentDialog(page);
  if (title) await dialog.getByRole("checkbox", { name: title, exact: true }).check();
  else for (const box of await dialog.getByRole("checkbox", { checked: true }).all()) await box.uncheck();
  await dialog.getByRole("button", { name: "Set Parent" }).click();
  await expect(dialog).toHaveCount(0);
}

test("a long note can go inside another, and long notes show how many notes are inside them", async ({ page }) => {
  const flights = await addNote(page.request, "Flight options", { long: true, parentId: HOLIDAY_PLANS });
  await addNote(page.request, "Compare prices", { parentId: flights.id });
  // In the Bin: not counted.
  const old = await addNote(page.request, "Old idea", { parentId: HOLIDAY_PLANS });
  await page.request.put(`/api/notes/${old.id}/lifetime`, { data: { lifetime: "Bin" } });
  // Not shown in the Home tab.
  await addNote(page.request, "Ask for leave", { parentId: HOLIDAY_PLANS, tagIds: [WORK] });
  await openNotes(page);

  // "Long (lines)", then the parent, then the child count (direct children only).
  await expect(pills(noteRow(page, /^Holiday plans/))).toHaveText(["Home", "Long (2)", "3"]);
  await expect(pills(noteRow(page, /^Flight options/))).toHaveText(["Home", "New", "Long (0)", "Holiday plans", "1"]);
  await expect(pills(noteRow(page, "Compare prices"))).toHaveText(["Home", "New", "Flight options"]);
  // The parent's pill isn't the colour of "Long".
  const colour = (text: string) => pills(noteRow(page, /^Flight options/)).filter({ hasText: text }).evaluate((li) => getComputedStyle(li).backgroundColor);
  expect(await colour("Holiday plans")).not.toBe(await colour("Long"));
  await expect(noteRow(page, /^Holiday plans/).locator("li.children svg")).toHaveCount(1);

  // In a tab that doesn't show all of them: how many it shows, of how many.
  await selectTab(page, "Home");
  await expect(pills(noteRow(page, /^Holiday plans/))).toHaveText(["Long (2)", "2 of 3"]);
});

test("the Long filter lists the tab's long notes as a tree, and shows a ticked note with everything inside it", async ({ page }) => {
  const flights = await addNote(page.request, "Flight options", { long: true, parentId: HOLIDAY_PLANS });
  await addNote(page.request, "Compare prices", { parentId: flights.id });
  await openNotes(page);

  // Just before Properties.
  const buttons = await page.locator(".filter-row .tag-dropdown-button").allTextContents();
  expect(buttons.indexOf("Long")).toBe(buttons.indexOf("Properties") - 1);

  await page.getByRole("button", { name: /^Long: / }).click();
  const list = longFormFilter(page);
  await expect(list.locator("label")).toHaveText(["Holiday plans(4)", "Flight options(2)"]);
  // The child is indented under its parent.
  const indent = async (name: string) => (await list.getByRole("checkbox", { name: new RegExp(`^${name}`) }).boundingBox())!.x;
  expect(await indent("Flight options")).toBeGreaterThan(await indent("Holiday plans"));

  // Ticking the parent ticks (and locks) the long note inside it, and lists the whole tree.
  await list.getByRole("checkbox", { name: /^Holiday plans/ }).check();
  await expect(list.getByRole("checkbox", { name: /^Flight options/ })).toBeChecked();
  await expect(list.getByRole("checkbox", { name: /^Flight options/ })).toBeDisabled();
  expect(await noteTitles(page)).toEqual(["Holiday plans", "Book flights", "Flight options", "Compare prices"]);

  // Unticking it unticks them both.
  await list.getByRole("checkbox", { name: /^Holiday plans/ }).uncheck();
  await expect(list.getByRole("checkbox", { name: /^Flight options/ })).not.toBeChecked();
  await expect(list.getByRole("checkbox", { name: /^Flight options/ })).toBeEnabled();

  // Ticking only the child lists its own tree; ticking the parent as well, then unticking it, unticks the child too.
  await list.getByRole("checkbox", { name: /^Flight options/ }).check();
  expect(await noteTitles(page)).toEqual(["Flight options", "Compare prices"]);
  await list.getByRole("checkbox", { name: /^Holiday plans/ }).check();
  await list.getByRole("checkbox", { name: /^Holiday plans/ }).uncheck();
  await expect(list.getByRole("checkbox", { name: /^Flight options/ })).not.toBeChecked();

  // "clear selection" (the list's only link) unticks them all, and is greyed out once nothing is ticked.
  const clear = list.getByRole("button", { name: "clear selection" });
  await expect(list.getByRole("button", { name: "select all" })).toHaveCount(0);
  await expect(clear).toBeDisabled();
  await list.getByRole("checkbox", { name: /^Holiday plans/ }).check();
  await clear.click();
  await expect(list.getByRole("checkbox", { name: /^Holiday plans/ })).not.toBeChecked();
  await expect(list.getByRole("checkbox", { name: /^Flight options/ })).not.toBeChecked();
  await expect(clear).toBeDisabled();
  await expect(noteRow(page, "Buy milk")).toBeVisible();

  // Remembered for the tab, like the other filters.
  await list.getByRole("checkbox", { name: /^Flight options/ }).check();
  await page.reload();
  await expect(noteRow(page, "Compare prices")).toBeVisible();
  expect(await noteTitles(page)).toEqual(["Flight options", "Compare prices"]);
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(noteRow(page, "Buy milk")).toBeVisible();

  // A tab with no long notes has no Long dropdown.
  await selectTab(page, "Work");
  await expect(page.getByRole("button", { name: /^Long: / })).toHaveCount(0);
});

test("the Long filter's caret buttons fold away and show the notes inside a note, at every depth", async ({ page }) => {
  const flights = await addNote(page.request, "Flight options", { long: true, parentId: HOLIDAY_PLANS });
  await addNote(page.request, "Airlines", { long: true, parentId: flights.id });
  await openNotes(page);
  await page.getByRole("button", { name: /^Long: / }).click();
  const list = longFormFilter(page);
  await expect(list.locator("label")).toHaveText([/^Holiday plans/, /^Flight options/, /^Airlines/]);
  // Notes without notes inside them have no caret, but their tick boxes line up with those that do.
  await expect(list.getByRole("button", { name: /^Hide the notes inside/ })).toHaveCount(2);

  // Folding Holiday plans hides everything inside it, at every depth; the list stays open and nothing is ticked.
  const holiday = list.getByRole("button", { name: "Hide the notes inside Holiday plans" });
  await expect(holiday).toHaveAttribute("aria-expanded", "true");
  await holiday.click();
  await expect(list.locator("label")).toHaveText([/^Holiday plans/]);
  const show = list.getByRole("button", { name: "Show the notes inside Holiday plans" });
  await expect(show).toHaveAttribute("aria-expanded", "false");
  await expect(list.getByRole("checkbox", { name: /^Holiday plans/ })).not.toBeChecked();

  // Showing them again; then folding Flight options hides only what's inside it.
  await show.click();
  await expect(list.locator("label")).toHaveText([/^Holiday plans/, /^Flight options/, /^Airlines/]);
  await list.getByRole("button", { name: "Hide the notes inside Flight options" }).click();
  await expect(list.locator("label")).toHaveText([/^Holiday plans/, /^Flight options/]);

  // Ticks are unchanged by folding; reopening the list shows every note again.
  await list.getByRole("checkbox", { name: /^Flight options/ }).check();
  expect(await noteTitles(page)).toEqual(["Flight options", "Airlines"]);
  await page.getByRole("button", { name: /^Long: / }).click();
  await page.getByRole("button", { name: /^Long: / }).click();
  await expect(longFormFilter(page).locator("label")).toHaveText([/^Holiday plans/, /^Flight options/, /^Airlines/]);
});

test("tapping a long note's child count shows only it with the notes inside it", async ({ page }) => {
  await addNote(page.request, "Reading list", { long: true });
  await openNotes(page);
  // Another note ticked beforehand is unticked by the tap.
  await page.getByRole("button", { name: /^Long: / }).click();
  await longFormFilter(page).getByRole("checkbox", { name: /^Reading list/ }).check();
  await longFormFilter(page).getByRole("checkbox", { name: /^Holiday plans/ }).check();
  await page.getByRole("button", { name: /^Long: / }).click();
  await noteRow(page, /^Holiday plans/).locator("li.children").getByRole("button").click();
  expect(await noteTitles(page)).toEqual(["Holiday plans", "Book flights"]);
  await expect(page.getByRole("button", { name: /^Long: Holiday plans/ })).toBeVisible();
  await page.getByRole("button", { name: /^Long: / }).click();
  await expect(longFormFilter(page).getByRole("checkbox", { name: /^Reading list/ })).not.toBeChecked();
});

test("tapping a child note's parent pill opens the parent in the long editor", async ({ page }) => {
  await openNotes(page);
  const parentPill = noteRow(page, "Book flights").locator("li.special.parent").getByRole("button", { name: "Holiday plans" });
  await expect(parentPill).toHaveAttribute("title", 'Inside "Holiday plans": tap to open it');
  await parentPill.click();
  await expect(editor(page).getByRole("textbox", { name: "Long note title" })).toHaveValue("Holiday plans");
  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect(editor(page)).toHaveCount(0);

  // In multi-select it's plain, so a tap selects the row like the rest of it.
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Select notes to change their tags" }).click();
  await expect(addArea(page).getByRole("button", { name: "Stop selecting notes" })).toBeVisible();
  await expect(noteRow(page, "Book flights").locator("li.special.parent").getByRole("button")).toHaveCount(0);
});

test("the Parent line sets, changes and clears the parent of notes being added and edited", async ({ page }) => {
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await expect(addArea(page).getByRole("button", { name: /^Parent: / })).toHaveText("(none)");

  // A new note goes inside the chosen parent, and so does the next one.
  await chooseParent(page, "Holiday plans");
  await expect(addArea(page).getByRole("button", { name: /^Parent: / })).toHaveText("Holiday plans");
  const box = page.getByRole("textbox", { name: "New note" });
  await box.fill("Pack bags");
  await box.press("Enter");
  await expect(pills(noteRow(page, "Pack bags"))).toHaveText(["New", "Holiday plans"]);
  await allSaved(page);
  expect((await savedNote(page.request, "Pack bags"))?.parentId).toBe(HOLIDAY_PLANS);
  await chooseParent(page, undefined);
  await box.fill("Unrelated");
  await box.press("Enter");
  await expect(noteRow(page, "Unrelated")).toBeVisible();
  await allSaved(page);
  expect((await savedNote(page.request, "Unrelated"))?.parentId).toBeUndefined();

  // Editing: the pill starts on the note's parent; Update saves a new one, or none.
  await noteRow(page, "Garden ideas").getByRole("button", { name: "Edit note" }).click();
  await expect(addArea(page).getByRole("button", { name: /^Parent: / })).toHaveText("(none)");
  await chooseParent(page, "Holiday plans");
  await addArea(page).getByRole("button", { name: "Update" }).click();
  await expect(pills(noteRow(page, "Garden ideas"))).toHaveText(["Home", "Ideas", "Holiday plans"]);
  await noteRow(page, "Garden ideas").getByRole("button", { name: "Edit note" }).click();
  await expect(addArea(page).getByRole("button", { name: /^Parent: / })).toHaveText("Holiday plans");
  await chooseParent(page, undefined);
  await addArea(page).getByRole("button", { name: "Update" }).click();
  await expect(pills(noteRow(page, "Garden ideas"))).toHaveText(["Home", "Ideas"]);
  expect((await savedNote(page.request, "Garden ideas"))?.parentId).toBeUndefined();

  // The History says what moved.
  const changes = ((await (await page.request.get("/api/history?limit=3")).json()) as { changes: { summary: string }[] }).changes;
  expect(changes.map((change) => change.summary)).toContain('Took "Garden ideas" out of "Holiday plans"');
});

test("the Parent line is in the collapsed add area too", async ({ page }) => {
  await openNotes(page);
  await expect(addArea(page)).not.toHaveClass(/\bfull\b/);
  await expect(addArea(page).getByRole("button", { name: /^Parent: / })).toHaveText("(none)");
  await chooseParent(page, "Holiday plans");
  const box = page.getByRole("textbox", { name: "New note" });
  await box.fill("Pack bags");
  await box.press("Enter");
  await expect(pills(noteRow(page, "Pack bags"))).toHaveText(["New", "Holiday plans"]);
});

test("\"Set & Save\" in the Parent pop-up sets the parent and saves the note straight away, once it has a title", async ({ page }) => {
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  const parentPill = addArea(page).getByRole("button", { name: /^Parent: / });
  const dialog = parentDialog(page);
  const setAndSave = dialog.getByRole("button", { name: "Set & Save" });

  // With no title yet, it can't be used.
  await parentPill.click();
  await expect(setAndSave).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // A new note: added inside the chosen parent.
  const box = page.getByRole("textbox", { name: "New note" });
  await box.fill("Pack bags");
  await parentPill.click();
  await dialog.getByRole("checkbox", { name: "Holiday plans", exact: true }).check();
  await setAndSave.click();
  await expect(dialog).toHaveCount(0);
  await expect(pills(noteRow(page, "Pack bags"))).toHaveText(["New", "Holiday plans"]);
  await expect(box).toHaveValue("");
  expect((await savedNote(page.request, "Pack bags"))?.parentId).toBe(HOLIDAY_PLANS);

  // A note being edited: updated with the new parent (here none), and the edit finished.
  await noteRow(page, "Pack bags").getByRole("button", { name: "Edit note" }).click();
  await parentPill.click();
  await dialog.getByRole("checkbox", { name: "Holiday plans", exact: true }).uncheck();
  await setAndSave.click();
  await expect(addArea(page).getByRole("button", { name: "Update" })).toHaveCount(0);
  await expect(pills(noteRow(page, "Pack bags"))).toHaveText(["New"]);
  expect((await savedNote(page.request, "Pack bags"))?.parentId).toBeUndefined();
});

test("with one long note ticked in the filter, new notes start inside it", async ({ page }) => {
  await openNotes(page);
  await page.getByRole("button", { name: /^Long: / }).click();
  await longFormFilter(page).getByRole("checkbox", { name: /^Holiday plans/ }).check();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Show all tags" }).click();
  await expect(addArea(page).getByRole("button", { name: /^Parent: / })).toHaveText("Holiday plans");
  const box = page.getByRole("textbox", { name: "New note" });
  await box.fill("Buy sun cream");
  await box.press("Enter");
  // It's inside, so it stays in the list.
  await expect(noteRow(page, "Buy sun cream")).toBeVisible();
  await allSaved(page);
  expect((await savedNote(page.request, "Buy sun cream"))?.parentId).toBe(HOLIDAY_PLANS);
});

test("tapping a note's Long pill makes it the parent of new notes, and that pill is red", async ({ page }) => {
  await addNote(page.request, "Garden plans", { long: true });
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  const longFormPill = (title: RegExp) => noteRow(page, title).getByRole("button", { name: "Long" });
  const background = (title: RegExp) => noteRow(page, title).locator("li.long-form").evaluate((li) => getComputedStyle(li).backgroundColor);
  const amber = await background(/^Holiday plans/);
  await expect(longFormPill(/^Holiday plans/)).toHaveAttribute("aria-pressed", "false");

  // Tapping it: new notes go inside it, and its pill turns red.
  await longFormPill(/^Holiday plans/).click();
  await expect(addArea(page).getByRole("button", { name: /^Parent: / })).toHaveText("Holiday plans");
  await expect(longFormPill(/^Holiday plans/)).toHaveAttribute("aria-pressed", "true");
  expect(await background(/^Holiday plans/)).toBe("rgb(198, 40, 40)");
  expect(await background(/^Garden plans/)).toBe(amber);
  const box = page.getByRole("textbox", { name: "New note" });
  await box.fill("Pack bags");
  await box.press("Enter");
  await expect(noteRow(page, "Pack bags")).toBeVisible();
  await allSaved(page);
  expect((await savedNote(page.request, "Pack bags"))?.parentId).toBe(HOLIDAY_PLANS);

  // Tapping another moves the red to it; tapping the red one again leaves new notes with no parent.
  await longFormPill(/^Garden plans/).click();
  await expect(addArea(page).getByRole("button", { name: /^Parent: / })).toHaveText("Garden plans");
  expect(await background(/^Garden plans/)).toBe("rgb(198, 40, 40)");
  expect(await background(/^Holiday plans/)).toBe(amber);
  await longFormPill(/^Garden plans/).click();
  await expect(addArea(page).getByRole("button", { name: /^Parent: / })).toHaveText("(none)");
  expect(await background(/^Garden plans/)).toBe(amber);

  // Choosing a parent in the Parent pop-up turns that note's pill red too.
  await chooseParent(page, "Holiday plans");
  expect(await background(/^Holiday plans/)).toBe("rgb(198, 40, 40)");
});

test("the Parent pop-up can't make a loop, and a long note's parent is set in its editor", async ({ page }) => {
  const flights = await addNote(page.request, "Flight options", { long: true, parentId: HOLIDAY_PLANS });
  await openNotes(page);

  // Holiday plans can't go inside itself, nor inside Flight options (which is inside it).
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  await expect(parentDialog(page).getByRole("checkbox", { name: "Holiday plans" })).toBeDisabled();
  await expect(parentDialog(page).getByRole("checkbox", { name: "Flight options" })).toBeDisabled();
  await parentDialog(page).getByRole("button", { name: "Cancel" }).click();
  await editor(page).getByRole("button", { name: "Finish" }).click();

  // A new long note, put inside Flight options before its title is accepted.
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  await parentDialog(page).getByRole("checkbox", { name: "Flight options" }).check();
  await parentDialog(page).getByRole("button", { name: "Set Parent" }).click();
  await expect(addArea(page).getByRole("button", { name: /^Parent: / })).toHaveText("Flight options");
  await editor(page).getByRole("textbox", { name: "Long note title" }).fill("Airlines");
  await editor(page).getByRole("textbox", { name: "Long note title" }).press("Enter");
  await editor(page).getByRole("button", { name: "Finish" }).click();
  expect((await savedNote(page.request, "Airlines"))?.parentId).toBe(flights.id);

  // Taking it out again, in the editor.
  await noteRow(page, "Airlines").getByRole("button", { name: "Edit note" }).click();
  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  await parentDialog(page).getByRole("checkbox", { name: "Flight options" }).uncheck();
  await parentDialog(page).getByRole("button", { name: "Set Parent" }).click();
  await expect(addArea(page).getByRole("button", { name: /^Parent: / })).toHaveText("(none)");
  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect.poll(async () => (await savedNote(page.request, "Airlines"))?.parentId).toBeUndefined();
});

test("a child note can become a long note, keeping its parent", async ({ page }) => {
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await noteRow(page, "Book flights").getByRole("button", { name: "Edit note" }).click();
  await addArea(page).getByRole("button", { name: "Convert to long note" }).click();
  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect(pills(noteRow(page, "Book flights"))).toHaveText(["Home", "Long (0)", "Holiday plans"]);
  expect((await savedNote(page.request, "Book flights"))?.parentId).toBe(HOLIDAY_PLANS);
});

test("the server refuses loops, and a parent in someone else's notebook", async ({ page, baseURL }) => {
  const admin = page.request;
  const flights = await addNote(admin, "Flight options", { long: true, parentId: HOLIDAY_PLANS });
  const holiday = (await notesOf(admin)).find((note) => note.id === HOLIDAY_PLANS)!;
  // Not inside itself, nor inside a note that's inside it.
  expect((await editNote(admin, holiday, { parentId: HOLIDAY_PLANS })).status()).toBe(400);
  expect((await editNote(admin, holiday, { parentId: flights.id })).status()).toBe(400);
  // Only a long note can be a parent.
  expect((await editNote(admin, flights, { parentId: BOOK_FLIGHTS })).status()).toBe(400);
  // Left out, the parent stays; null takes it out.
  expect((await editNote(admin, flights, { titleText: "Flights" })).ok()).toBe(true);
  expect((await savedNote(admin, "Flights"))?.parentId).toBe(HOLIDAY_PLANS);
  expect((await editNote(admin, { ...flights, titleText: "Flights" }, { parentId: null })).ok()).toBe(true);
  expect((await savedNote(admin, "Flights"))?.parentId).toBeUndefined();

  // Sam can see Holiday plans (Home is shared with them), but their own notes can't go inside it.
  const made = await admin.post("/api/users", { data: { displayName: "Sam Smith", loginName: "sam@example.com" } });
  const { password } = (await made.json()) as { password: string };
  const sam = await newRequest.newContext({ baseURL });
  expect((await sam.post("/api/login", { data: { loginName: "sam@example.com", password } })).ok()).toBe(true);
  await shareTag(admin, HOME, [{ loginName: "sam@example.com", permission: "edit" }]);
  const samsLong = await addNote(sam, "Sam's plans", { long: true, tagIds: [] });
  const samsNote = await addNote(sam, "Sam's note", { tagIds: [] });
  expect((await editNote(sam, samsNote, { parentId: HOLIDAY_PLANS })).status()).toBe(400);
  expect((await sam.post("/api/notes", { data: { titleText: "Sneaky", tagIds: [], parentId: HOLIDAY_PLANS } })).status()).toBe(400);
  // Nor can the admin's note go inside Sam's.
  const book = (await notesOf(sam)).find((note) => note.id === BOOK_FLIGHTS)!;
  expect((await editNote(sam, book, { parentId: samsLong.id })).status()).toBe(400);
  await sam.dispose();
});

test("emptying the Bin takes the notes inside a deleted note out of it, and going back puts them back", async ({ page }) => {
  await page.request.put(`/api/notes/${HOLIDAY_PLANS}/lifetime`, { data: { lifetime: "Bin" } });
  const before = ((await (await page.request.get("/api/history?limit=1")).json()) as { changes: { id: number }[] }).changes[0]!;
  expect((await page.request.post("/api/notes/empty-bin")).ok()).toBe(true);
  expect((await savedNote(page.request, "Book flights"))?.parentId).toBeUndefined();
  expect((await page.request.post("/api/history/revert", { data: { toChangeId: before.id } })).ok()).toBe(true);
  expect((await savedNote(page.request, "Book flights"))?.parentId).toBe(HOLIDAY_PLANS);
});

test("the Parent pop-up sorts in note order or alphabetically, with child notes under their parent, and remembers which", async ({ page }) => {
  await addNote(page.request, "Zebra trip", { long: true });
  await addNote(page.request, "Seats", { long: true, parentId: HOLIDAY_PLANS });
  await addNote(page.request, "airlines", { long: true, parentId: HOLIDAY_PLANS });
  await addNote(page.request, "Apple picking", { long: true });
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  const titles = () => parentDialog(page).locator(".parent-dialog-list label");

  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  await expect(parentDialog(page).getByRole("radio", { name: "Note order" })).toBeChecked();
  await expect(titles()).toHaveText(["Holiday plans", "Seats", "airlines", "Zebra trip", "Apple picking"]);

  // Alphabetical (ignoring case): the top-level notes by title, and each one's children by title under it.
  await parentDialog(page).getByRole("radio", { name: "Alphabetical" }).check();
  await expect(titles()).toHaveText(["Apple picking", "Holiday plans", "airlines", "Seats", "Zebra trip"]);
  await parentDialog(page).getByRole("button", { name: "Cancel" }).click();

  // Remembered on this device.
  await page.reload();
  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  await expect(parentDialog(page).getByRole("radio", { name: "Alphabetical" })).toBeChecked();
  await expect(titles()).toHaveText(["Apple picking", "Holiday plans", "airlines", "Seats", "Zebra trip"]);
});

test("the Parent pop-up filters by tag in a section that folds away, keeping matches in their place in the tree", async ({ page }) => {
  const offsite = await addNote(page.request, "Team offsite", { long: true, tagIds: [WORK] });
  await addNote(page.request, "Agenda", { long: true, tagIds: [WORK, 5], parentId: offsite.id });
  await addNote(page.request, "Garden plan", { long: true, tagIds: [HOME, 3] });
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  const dialog = parentDialog(page);
  const titles = () => dialog.locator(".parent-dialog-list label");
  const toggle = dialog.getByRole("button", { name: /^Filter by tag/ });
  const topic = dialog.getByRole("group", { name: "Topic", exact: true });

  // Folded at first, with every long note listed.
  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(topic).toHaveCount(0);
  await expect(titles()).toHaveText(["Holiday plans", "Team offsite", "Agenda", "Garden plan"]);

  // The add area's tag controls: ticking Reading lists Agenda, under Team offsite, which can't be chosen.
  await toggle.click();
  await topic.getByRole("button", { name: "Reading", exact: true }).click();
  await expect(titles()).toHaveText(["Team offsite", "Agenda"]);
  await expect(dialog.getByRole("checkbox", { name: "Team offsite" })).toBeDisabled();
  await expect(dialog.getByRole("checkbox", { name: "Agenda" })).toBeEnabled();
  // Folded, the header still says a tag is ticked; "clear tags" lists everything again.
  await toggle.click();
  await expect(toggle).toHaveText(/\(1 ticked\)/);
  await dialog.getByRole("button", { name: "clear tags" }).click();
  await expect(titles()).toHaveCount(4);
  await toggle.click();

  // A category can be a dropdown there too; Escape closes its list, not the pop-up.
  await dialog.getByRole("button", { name: "Show Area as a dropdown" }).click();
  await dialog.getByRole("button", { name: /^Area: / }).click();
  await dialog.locator(".tag-dropdown-list").getByRole("button", { name: "Home", exact: true }).click();
  await expect(titles()).toHaveText(["Holiday plans", "Garden plan"]);
  await dialog.getByRole("button", { name: /^Area: / }).click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Opened again (after a reload too): the ticked tags, the section and the dropdown are remembered,
  // separately from the add area, whose Area is still pills.
  await page.reload();
  await expect(addArea(page).getByRole("group", { name: "Area", exact: true })).toBeVisible();
  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.getByRole("button", { name: "Area: Home" })).toBeVisible();
  await expect(titles()).toHaveText(["Holiday plans", "Garden plan"]);
  // Clearing them is remembered too.
  await dialog.getByRole("button", { name: "clear tags" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  await expect(dialog.getByRole("button", { name: "Area: no tag" })).toBeVisible();
  await expect(titles()).toHaveCount(4);
});

test("the Parent pop-up keeps its size as the tag filter opens and tags are ticked, with its buttons always in view", async ({ page }) => {
  await addNote(page.request, "Team offsite", { long: true, tagIds: [WORK] });
  for (let i = 1; i <= 30; i++) await addNote(page.request, `Long ${i}`, { long: true });
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  const dialog = parentDialog(page);
  const toggle = dialog.getByRole("button", { name: /^Filter by tag/ });
  const box = async () => (await dialog.boundingBox())!;
  const start = await box();
  const sameSize = async () => expect(await box()).toEqual(start);
  /** Set Parent and Cancel are inside the pop-up, not scrolled out of it. */
  const buttonsInView = async () => {
    const dialogBox = await box();
    for (const name of ["Set Parent", "Cancel"]) {
      const button = (await dialog.getByRole("button", { name }).boundingBox())!;
      expect(button.y).toBeGreaterThanOrEqual(dialogBox.y);
      expect(button.y + button.height).toBeLessThanOrEqual(dialogBox.y + dialogBox.height);
    }
  };
  await buttonsInView();
  // Opening the filter, ticking a tag (one note left), a tag no note has (none left), and folding it away.
  await toggle.click();
  await sameSize();
  await buttonsInView();
  await dialog.getByRole("group", { name: "Area", exact: true }).getByRole("button", { name: "Work", exact: true }).click();
  await expect(dialog.locator(".parent-dialog-list label")).toHaveText(["Team offsite"]);
  await sameSize();
  await dialog.getByRole("group", { name: "Topic", exact: true }).getByRole("button", { name: "Reading", exact: true }).click();
  await expect(dialog.getByText("No long notes have the ticked tags.")).toBeVisible();
  await sameSize();
  await buttonsInView();
  await toggle.click();
  await sameSize();
  await dialog.getByRole("button", { name: "clear tags" }).click();
  await sameSize();
  await buttonsInView();
});

test("the Parent pop-up marks Waiting and Archived long notes", async ({ page }) => {
  const waiting = await addNote(page.request, "On hold plans", { long: true });
  const archived = await addNote(page.request, "Old project", { long: true });
  await page.request.put(`/api/notes/${waiting.id}/lifetime`, { data: { lifetime: "Waiting" } });
  await page.request.put(`/api/notes/${archived.id}/lifetime`, { data: { lifetime: "Archived" } });
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  const row = (title: string) => parentDialog(page).locator(".parent-dialog-list label").filter({ hasText: title });
  await expect(row("On hold plans").locator(".parent-status-pill")).toHaveText("Waiting");
  await expect(row("Old project").locator(".parent-status-pill")).toHaveText("Archived");
  await expect(row("Old project").locator(".parent-status-pill")).toHaveAttribute("title", "This note is Archived");
  // Active (and New) notes have none, and the pill isn't part of the checkbox's name.
  await expect(row("Holiday plans").locator(".parent-status-pill")).toHaveCount(0);
  await parentDialog(page).getByRole("checkbox", { name: /^Old project/ }).check();
});

test("the Parent pop-up cuts long titles to 50 characters, with the full title on hover", async ({ page }) => {
  const long = "A very long long note title that goes on and on past fifty characters";
  await addNote(page.request, long, { long: true });
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  const label = parentDialog(page).locator(".parent-dialog-list label").filter({ hasText: long.slice(0, 49) });
  await expect(label.locator(".parent-dialog-title")).toHaveText(`${long.slice(0, 49)}…`);
  await expect(label).toHaveAttribute("title", long);
  // Short titles are shown whole.
  await expect(parentDialog(page).locator(".parent-dialog-title").filter({ hasText: /^Holiday plans$/ })).toHaveCount(1);
});

test("the Parent pop-up folds away the notes inside a long note, at every depth", async ({ page }) => {
  const flights = await addNote(page.request, "Flight options", { long: true, parentId: HOLIDAY_PLANS });
  await addNote(page.request, "Airlines", { long: true, parentId: flights.id });
  await addNote(page.request, "Garden plan", { long: true });
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  const dialog = parentDialog(page);
  const titles = () => dialog.locator(".parent-dialog-list label");
  await expect(titles()).toHaveText(["Holiday plans", "Flight options", "Airlines", "Garden plan"]);
  // Only notes with notes inside them have the caret.
  await expect(dialog.locator("button.parent-dialog-caret")).toHaveCount(2);

  // Folding Holiday plans hides everything inside it; the caret points right, and the box isn't ticked.
  const holidayCaret = dialog.getByRole("button", { name: "Hide the notes inside Holiday plans" });
  await expect(holidayCaret).toHaveAttribute("aria-expanded", "true");
  await holidayCaret.click();
  await expect(titles()).toHaveText(["Holiday plans", "Garden plan"]);
  await expect(dialog.getByRole("button", { name: "Show the notes inside Holiday plans" })).toHaveAttribute("aria-expanded", "false");
  await expect(dialog.getByRole("checkbox", { name: "Holiday plans" })).not.toBeChecked();

  // Unfolding it shows them again; folding Flight options hides only Airlines.
  await dialog.getByRole("button", { name: "Show the notes inside Holiday plans" }).click();
  await dialog.getByRole("button", { name: "Hide the notes inside Flight options" }).click();
  await expect(titles()).toHaveText(["Holiday plans", "Flight options", "Garden plan"]);

  // Not remembered: opened again, everything is unfolded.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await addArea(page).getByRole("button", { name: /^Parent: / }).click();
  await expect(titles()).toHaveCount(4);
});

/** Turns on multi-select and selects these notes. */
async function selectNotes(page: Page, titles: (string | RegExp)[]) {
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Select notes to change their tags" }).click();
  for (const title of titles) await noteRow(page, title).locator(".note-body").click();
}

const bulkParentPill = (page: Page) => addArea(page).getByRole("group", { name: "Parent" }).getByRole("button");
const undoButton = (page: Page) => page.getByRole("banner").locator(".undo-button");

test("multi-select sets one parent for every selected note, in one change that Undo reverses", async ({ page }) => {
  await openNotes(page);
  await selectNotes(page, ["Garden ideas", "Buy milk"]);
  // Neither has a parent; adding Book flights (inside Holiday plans) makes them differ.
  await expect(bulkParentPill(page)).toHaveText("(none)");
  await noteRow(page, "Book flights").locator(".note-body").click();
  await expect(bulkParentPill(page)).toHaveText("(mixed)");
  await expect(bulkParentPill(page)).toHaveAccessibleName("Parent: mixed. Choose a parent note for the selected notes");
  await expect(addArea(page).getByRole("button", { name: "Accept bulk tag updates" })).toHaveCount(0);

  await bulkParentPill(page).click();
  // Escape closes only the pop-up: multi-select stays on.
  await page.keyboard.press("Escape");
  await expect(parentDialog(page)).toHaveCount(0);
  await expect(addArea(page).getByRole("button", { name: "Stop selecting notes" })).toBeVisible();

  await bulkParentPill(page).click();
  await parentDialog(page).getByRole("checkbox", { name: "Holiday plans", exact: true }).check();
  await parentDialog(page).getByRole("button", { name: "Set Parent" }).click();
  await expect(bulkParentPill(page)).toHaveText("Holiday plans");
  // Choosing a parent locks the selection, as clicking a tag pill does.
  await noteRow(page, "Plan the team meeting").locator(".note-body").click();
  await expect(noteRow(page, "Plan the team meeting")).not.toHaveAttribute("aria-selected", "true");

  await addArea(page).getByRole("button", { name: "Accept bulk tag updates" }).click();
  await expect(page.getByRole("status")).toHaveText("3 notes updated.");
  await expect(undoButton(page)).toHaveAccessibleName('Undo: Moved 3 notes under "Holiday plans"');
  for (const title of ["Garden ideas", "Buy milk", "Book flights"]) expect((await savedNote(page.request, title))?.parentId).toBe(HOLIDAY_PLANS);
  // The tags are untouched.
  expect((await savedNote(page.request, "Buy milk"))?.tagIds).toContain(HOME);

  await undoButton(page).click();
  await expect.poll(async () => (await savedNote(page.request, "Garden ideas"))?.parentId).toBeUndefined();
  expect((await savedNote(page.request, "Buy milk"))?.parentId).toBeUndefined();
  expect((await savedNote(page.request, "Book flights"))?.parentId).toBe(HOLIDAY_PLANS);
});

test("multi-select's Parent pop-up greys out the selected notes and the notes inside them, and (none) takes notes out", async ({ page }) => {
  await addNote(page.request, "Flight options", { long: true, parentId: HOLIDAY_PLANS });
  await addNote(page.request, "Packing list", { long: true });
  await openNotes(page);
  await selectNotes(page, [/^Holiday plans/, "Garden ideas"]);
  await bulkParentPill(page).click();
  await expect(parentDialog(page).getByRole("checkbox", { name: "Holiday plans", exact: true })).toBeDisabled();
  await expect(parentDialog(page).getByRole("checkbox", { name: "Flight options", exact: true })).toBeDisabled();
  await expect(parentDialog(page).getByRole("checkbox", { name: "Packing list", exact: true })).toBeEnabled();
  await parentDialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(bulkParentPill(page)).toHaveText("(none)");
  await addArea(page).getByRole("button", { name: "Stop selecting notes" }).click();

  // Both inside Holiday plans: choosing (none) takes them out, with a tag change in the same step.
  await addArea(page).getByRole("button", { name: "Select notes to change their tags" }).click();
  await noteRow(page, "Book flights").locator(".note-body").click();
  await noteRow(page, /^Flight options/).locator(".note-body").click();
  await expect(bulkParentPill(page)).toHaveText("Holiday plans");
  await addArea(page).getByRole("group", { name: "Topic" }).getByRole("button", { name: "Reading", exact: true }).click();
  await bulkParentPill(page).click();
  await parentDialog(page).getByRole("checkbox", { name: "Holiday plans", exact: true }).uncheck();
  await parentDialog(page).getByRole("button", { name: "Set Parent" }).click();
  await expect(bulkParentPill(page)).toHaveText("(none)");
  await addArea(page).getByRole("button", { name: "Accept bulk tag updates" }).click();
  await expect(page.getByRole("status")).toHaveText("2 notes updated.");
  await expect(undoButton(page)).toHaveAccessibleName("Undo: Changed the tags on 2 notes, and took them out of their parent notes");
  for (const title of ["Book flights", "Flight options"]) expect((await savedNote(page.request, title))?.parentId).toBeUndefined();
});

test("multi-select shows no Parent line when there's no long note to choose", async ({ page }) => {
  await page.request.put(`/api/notes/${HOLIDAY_PLANS}/lifetime`, { data: { lifetime: "Bin" } });
  await openNotes(page);
  await selectNotes(page, ["Garden ideas"]);
  await expect(addArea(page).getByRole("group", { name: "Topic" })).toBeVisible();
  await expect(addArea(page).getByRole("group", { name: "Parent" })).toHaveCount(0);
});

test("the server's bulk change checks the parent against every note, and refuses one in someone else's notebook", async ({ page, baseURL }) => {
  const admin = page.request;
  const flights = await addNote(admin, "Flight options", { long: true, parentId: HOLIDAY_PLANS });
  const garden = (await savedNote(admin, "Garden ideas"))!;
  const bulk = (context: APIRequestContext, data: Record<string, unknown>) => context.put("/api/notes/bulk-tags", { data });
  // Not inside one of the notes being moved, nor a note inside one of them; only a long note.
  expect((await bulk(admin, { noteIds: [garden.id, HOLIDAY_PLANS], parentId: HOLIDAY_PLANS })).status()).toBe(400);
  expect((await bulk(admin, { noteIds: [garden.id, HOLIDAY_PLANS], parentId: flights.id })).status()).toBe(400);
  expect((await bulk(admin, { noteIds: [garden.id], parentId: BOOK_FLIGHTS })).status()).toBe(400);
  expect((await savedNote(admin, "Garden ideas"))?.parentId).toBeUndefined();
  // Left out, each note keeps its own parent.
  expect((await bulk(admin, { noteIds: [garden.id, BOOK_FLIGHTS], addTagIds: [] })).ok()).toBe(true);
  expect((await savedNote(admin, "Book flights"))?.parentId).toBe(HOLIDAY_PLANS);
  expect((await bulk(admin, { noteIds: [garden.id, BOOK_FLIGHTS], parentId: flights.id })).ok()).toBe(true);
  expect((await savedNote(admin, "Garden ideas"))?.parentId).toBe(flights.id);
  expect((await savedNote(admin, "Book flights"))?.parentId).toBe(flights.id);
  const history = (await (await admin.get("/api/history")).json()) as { changes: { summary: string }[] };
  expect(history.changes[0]!.summary).toBe('Moved 2 notes under "Flight options"');

  // Sam's own notes can't go inside the admin's Holiday plans, though Sam can see it.
  const made = await admin.post("/api/users", { data: { displayName: "Sam Smith", loginName: "sam@example.com" } });
  const { password } = (await made.json()) as { password: string };
  const sam = await newRequest.newContext({ baseURL });
  expect((await sam.post("/api/login", { data: { loginName: "sam@example.com", password } })).ok()).toBe(true);
  await shareTag(admin, HOME, [{ loginName: "sam@example.com", permission: "edit" }]);
  const samsNote = await addNote(sam, "Sam's note", { tagIds: [] });
  expect((await bulk(sam, { noteIds: [samsNote.id], parentId: HOLIDAY_PLANS })).status()).toBe(400);
  await sam.dispose();
});
