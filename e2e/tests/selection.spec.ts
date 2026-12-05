import type { Locator, Page } from "@playwright/test";
import { addArea, expect, noteRow, openNotes, test } from "./fixtures";

/*
 * The scissors in a typed long note's button bar: copying or cutting the selected text into a new note,
 * or onto the end of another long text note.
 */

const editor = (page: Page) => page.getByRole("dialog", { name: "Long note" });
const details = (page: Page) => editor(page).getByRole("textbox", { name: "Details" });
const scissors = (page: Page) => editor(page).getByRole("button", { name: "Copy or cut the selection" });

type SavedNote = { id: number; titleText?: string; detailsText?: string; parentId?: number | null; tagIds: number[] };
async function savedNotes(page: Page): Promise<SavedNote[]> {
  return ((await (await page.request.get("/api/notes")).json()) as { notes: SavedNote[] }).notes;
}
async function savedDetails(page: Page, title: string): Promise<string | undefined> {
  return (await savedNotes(page)).find((note) => note.titleText === title)?.detailsText;
}

/** Opens a new long note with this title and typed details. */
async function startLongNote(page: Page, title: string, text: string) {
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  await editor(page).getByRole("textbox", { name: "Long note title" }).fill(title);
  await editor(page).getByRole("textbox", { name: "Long note title" }).press("Enter");
  await expect(details(page)).toBeFocused();
  await details(page).fill(text);
}

/** Selects [from, to) of the details, as the text box holds them. */
async function select(box: Locator, from: number, to: number) {
  await box.focus();
  await box.evaluate((element: HTMLTextAreaElement, [start, end]) => element.setSelectionRange(start!, end!), [from, to]);
}

/** Opens the scissors menu and chooses `item`. */
async function chooseFromScissors(page: Page, item: string) {
  await scissors(page).click();
  await page.getByRole("menu", { name: "Selection options" }).getByRole("menuitem", { name: item }).click();
}

test.beforeEach(async ({ page }) => {
  await openNotes(page);
});

test("the scissors are greyed until some of the details are selected, and offer copying or cutting it", async ({ page }) => {
  await startLongNote(page, "Source", "Keep this\nMove this");
  await expect(scissors(page)).toBeDisabled();
  // Selected with the keyboard: the line just typed.
  await page.keyboard.press("Shift+Home");
  await expect(scissors(page)).toBeEnabled();
  await scissors(page).click();
  const menu = page.getByRole("menu", { name: "Selection options" });
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Copy selection to new note",
    "Cut selection into new note",
    "Copy selection and append to existing",
    "Cut selection and append to existing",
  ]);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  // Nothing selected again (just the cursor): greyed again.
  await select(details(page), 3, 3);
  await expect(scissors(page)).toBeDisabled();
});

test("handwritten long notes have no scissors", async ({ page }) => {
  await page.request.post("/api/notes", {
    data: { titleText: "Sketch", tagIds: [], detailsImage: "" },
  });
  await openNotes(page);
  await noteRow(page, "Sketch").getByRole("button", { name: "Edit note" }).click();
  await expect(editor(page)).toBeVisible();
  await expect(scissors(page)).toHaveCount(0);
});

test("copying the selection to a new note leaves it in this one", async ({ page }) => {
  await startLongNote(page, "Source", "Keep this\nCopy this");
  await select(details(page), 10, 19);
  await chooseFromScissors(page, "Copy selection to new note");
  const ask = page.getByRole("dialog", { name: "Title of the new note" });
  await ask.getByRole("textbox").fill("Copied");
  await ask.getByRole("button", { name: "Create note" }).click();
  await expect(ask).toBeHidden();
  await expect.poll(() => savedDetails(page, "Copied")).toBe("Copy this");
  await expect(details(page)).toHaveValue("Keep this\nCopy this");
});

test("cutting the selection into a new note takes it out of this one, and saves that straight away", async ({ page }) => {
  await startLongNote(page, "Source", "Keep this\nMove this");
  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect(editor(page)).toHaveCount(0);
  await noteRow(page, "Source").getByRole("button", { name: "Edit note" }).click();
  await select(details(page), 9, 19);
  await chooseFromScissors(page, "Cut selection into new note");
  const ask = page.getByRole("dialog", { name: "Title of the new note" });
  await ask.getByRole("textbox").fill("Moved");
  await ask.getByRole("button", { name: "Save and set parent" }).click();
  // The new note is saved, and the Parent pop-up for it opens.
  const parents = page.getByRole("dialog", { name: "Parent note" });
  await expect(parents).toBeVisible();
  await expect.poll(() => savedDetails(page, "Moved")).toBe("\nMove this");
  await expect(details(page)).toHaveValue("Keep this");
  // Saved without waiting for the 30 seconds.
  await expect.poll(() => savedDetails(page, "Source")).toBe("Keep this");
  await parents.getByRole("checkbox", { name: "Source" }).check();
  await parents.getByRole("button", { name: "Set Parent" }).click();
  await expect.poll(async () => {
    const notes = await savedNotes(page);
    return notes.find((n) => n.titleText === "Moved")?.parentId === notes.find((n) => n.titleText === "Source")?.id;
  }).toBe(true);
  // Its typed details were kept when the parent was set.
  expect(await savedDetails(page, "Moved")).toBe("\nMove this");
});

test("appending lists only other long text notes, and puts the selection on a new line at the end", async ({ page }) => {
  await page.request.post("/api/notes", { data: { titleText: "Ends mid-line", tagIds: [], detailsText: "First line" } });
  await page.request.post("/api/notes", { data: { titleText: "Ends with a new line", tagIds: [], detailsText: "Ready\n" } });
  await page.request.post("/api/notes", { data: { titleText: "Plain note", tagIds: [] } });
  await page.request.post("/api/notes", { data: { titleText: "Handwritten", tagIds: [], detailsImage: "" } });
  await page.request.post("/api/notes", { data: { titleText: "Source", tagIds: [], detailsText: "[x] Keep this\n[x] Share this" } });
  await openNotes(page);
  await noteRow(page, "Source").getByRole("button", { name: "Edit note" }).click();
  // In the text box a ticked box has a no-break space inside (the same length as "x").
  const shown = await details(page).inputValue();
  expect(shown).not.toContain("[x]");
  await select(details(page), 14, 28);

  await chooseFromScissors(page, "Copy selection and append to existing");
  const choose = page.getByRole("dialog", { name: "Add the selection to" });
  const add = choose.getByRole("button", { name: "Add selection" });
  await expect(choose.getByText("Ends mid-line")).toBeVisible();
  await expect(choose.getByText("Ends with a new line")).toBeVisible();
  await expect(choose.getByText("Plain note")).toHaveCount(0);
  await expect(choose.getByText("Handwritten")).toHaveCount(0);
  await expect(choose.getByText("Source")).toHaveCount(0);
  await expect(add).toBeDisabled();
  await choose.getByRole("radio", { name: /Ends mid-line/ }).check();
  await add.click();
  await expect(choose).toBeHidden();
  // The ticked box goes as it's saved ("[x]"); this note keeps the text.
  await expect.poll(() => savedDetails(page, "Ends mid-line")).toBe("First line\n[x] Share this");
  await expect(details(page)).toHaveValue(shown);

  // Cut onto a note already ending with a new line: no blank line between.
  await select(details(page), 14, 28);
  await chooseFromScissors(page, "Cut selection and append to existing");
  await choose.getByRole("radio", { name: /Ends with a new line/ }).check();
  await add.click();
  await expect(choose).toBeHidden();
  await expect.poll(() => savedDetails(page, "Ends with a new line")).toBe("Ready\n[x] Share this");
  await expect(details(page)).toHaveValue(shown.slice(0, 14));
  await expect.poll(() => savedDetails(page, "Source")).toBe("[x] Keep this\n");
});

test("the cut options are greyed while another window is editing the note, and copying still works", async ({ page, context }) => {
  // The seed's long note "Holiday plans" has the details "Flights\nHotel".
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  await expect(details(page)).toHaveValue("Flights\nHotel");
  // Opened in another window, it's edited there, and this one is locked.
  const other = await context.newPage();
  await openNotes(other);
  await noteRow(other, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  await expect(editor(page).getByRole("button", { name: "Edit the note here" })).toBeVisible();
  await select(details(page), 8, 13);
  await scissors(page).click();
  const menu = page.getByRole("menu", { name: "Selection options" });
  await expect(menu.getByRole("menuitem", { name: "Cut selection into new note" })).toBeDisabled();
  await expect(menu.getByRole("menuitem", { name: "Cut selection and append to existing" })).toBeDisabled();
  await menu.getByRole("menuitem", { name: "Copy selection to new note" }).click();
  const ask = page.getByRole("dialog", { name: "Title of the new note" });
  await ask.getByRole("textbox").fill("Hotels");
  await ask.getByRole("button", { name: "Create note" }).click();
  await expect.poll(() => savedDetails(page, "Hotels")).toBe("Hotel");
  expect(await savedDetails(page, "Holiday plans")).toBe("Flights\nHotel");
});
