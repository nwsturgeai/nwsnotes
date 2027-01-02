import type { Page } from "@playwright/test";
import { allSaved, addArea, addAreaPills, addRegularNote, chooseTag, editorMenu, editorMenuItem, expect, longNoteTags, noteRow, openNotes, pills, selectTab, test } from "./fixtures";

const editor = (page: Page) => page.getByRole("dialog", { name: "Long note" });
/** Lifetime tag ids. */
const LIFETIME_WAITING = -5;
const LIFETIME_ARCHIVED = -3;

/** The note with this title, as the server has it. */
async function savedNote(page: Page, title: string) {
  const response = await page.request.get("/api/notes");
  const data = (await response.json()) as { notes: { id: number; titleText?: string; detailsText?: string; parentId?: number; tagIds: number[] }[] };
  return data.notes.find((note) => note.titleText === title);
}

/** The note once the server has it: the app saves in the background, so a single read can come too soon. */
async function waitForSavedNote(page: Page, title: string) {
  await expect.poll(async () => (await savedNote(page, title)) !== undefined).toBe(true);
  return (await savedNote(page, title))!;
}

/** Opens a new long note (its button is in the expanded add area) and accepts a title. */
async function startLongForm(page: Page, title: string) {
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  await expect(editor(page)).toBeVisible();
  await expect(editor(page).getByRole("textbox", { name: "Details" })).toBeDisabled();
  await editor(page).getByRole("textbox", { name: "Long note title" }).fill(title);
  await editor(page).getByRole("textbox", { name: "Long note title" }).press("Enter");
  await expect(editor(page).getByRole("textbox", { name: "Details" })).toBeFocused();
}

test.describe("with the page loaded", () => {
  test.beforeEach(async ({ page }) => {
    await openNotes(page);
  });

  test("Finish is an outline button until something changes, then solid green, and an outline again once it's changed back", async ({ page }) => {
    const finish = editor(page).getByRole("button", { name: "Finish" });
    const looksUnchanged = async () => {
      await expect(finish).not.toHaveClass(/\bprimary\b/);
      await expect(finish).toHaveCSS("background-color", "rgb(255, 255, 255)");
    };
    const looksChanged = async () => {
      await expect(finish).toHaveClass(/\bprimary\b/);
      await expect(finish).toHaveCSS("background-color", "rgb(47, 93, 80)");
    };
    await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
    await looksUnchanged();

    // The details.
    const details = editor(page).getByRole("textbox", { name: "Details" });
    await details.fill("Flights\nHotel\nCar");
    await looksChanged();
    await details.fill("Flights\nHotel");
    await looksUnchanged();

    // A tag.
    const ideas = longNoteTags(page).getByRole("button", { name: "Ideas", exact: true });
    await ideas.click();
    await looksChanged();
    await ideas.click();
    await looksUnchanged();

    // The title, accepted or not.
    const title = editor(page).getByRole("textbox", { name: "Long note title" });
    await editor(page).getByRole("button", { name: "Edit title" }).click();
    await title.fill("Holiday plans 2027");
    await looksChanged();
    await title.fill("Holiday plans");
    await looksUnchanged();

    // The due date.
    await (await editorMenuItem(editor(page), "Set due date")).click();
    const dueDialog = page.getByRole("dialog", { name: "Due date" });
    await dueDialog.getByRole("tab", { name: "Picker" }).click();
    await dueDialog.getByLabel("Due date").fill("2027-01-15");
    await dueDialog.getByLabel("Due time").fill("09:00");
    await dueDialog.getByRole("button", { name: "Set Date" }).click();
    await expect(dueDialog).toHaveCount(0);
    await looksChanged();
  });

  test("a new long note's Finish is an outline button until a title is typed", async ({ page }) => {
    const finish = editor(page).getByRole("button", { name: "Finish" });
    await page.getByRole("button", { name: "Show all tags" }).click();
    await addArea(page).getByRole("button", { name: "Create long note" }).click();
    await expect(finish).not.toHaveClass(/\bprimary\b/);
    await editor(page).getByRole("textbox", { name: "Long note title" }).fill("Trip to Rome");
    await expect(finish).toHaveClass(/\bprimary\b/);
    await editor(page).getByRole("textbox", { name: "Long note title" }).press("Enter");
    await expect(finish).toHaveClass(/\bprimary\b/);
  });

  test("a handwritten long note's Finish turns solid green once something is drawn", async ({ page }) => {
    const image = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 100;
      canvas.getContext("2d")!.fillRect(10, 10, 20, 20);
      return canvas.toDataURL("image/png");
    });
    expect((await page.request.post("/api/notes", { data: { titleText: "Sketches", tagIds: [2], detailsImage: image } })).ok()).toBe(true);
    await page.reload();
    await noteRow(page, /^Sketches/).getByRole("button", { name: "Edit note" }).click();
    const finish = editor(page).getByRole("button", { name: "Finish" });
    await expect(finish).not.toHaveClass(/\bprimary\b/);
    const canvas = editor(page).getByRole("img", { name: "Details of the long note" });
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2, { steps: 12 });
    await page.mouse.up();
    await expect(finish).toHaveClass(/\bprimary\b/);
  });

  test("Set Waiting and Finish saves and closes a New long note, then makes it Waiting", async ({ page }) => {
    await startLongForm(page, "Trip to Rome");
    await editor(page).getByRole("textbox", { name: "Details" }).fill("Colosseum");
    await expect((await editorMenu(editor(page))).getByRole("menuitem")).toHaveText([
      "Print",
      "Open a tab alongside",
      "Set due date",
      "Set Waiting and Finish",
      "Archive and Finish",
    ]);
    await (await editorMenuItem(editor(page), "Set Waiting and Finish")).click();
    await expect(editor(page)).toBeHidden();
    await expect(page).not.toHaveURL(/note=/);
    await expect(noteRow(page, "Trip to Rome").getByRole("button", { name: "Reinstate" })).toBeVisible();
    const saved = await savedNote(page, "Trip to Rome");
    expect(saved?.detailsText).toBe("Colosseum");
    expect(saved?.tagIds).toContain(LIFETIME_WAITING);

    // Undo puts it back as it was.
    await expect(page.locator(".header-corner button")).toHaveAccessibleName(/^Undo: .*Trip to Rome.*Waiting/);
    await page.locator(".header-corner button").click();
    await expect(noteRow(page, "Trip to Rome").getByRole("button", { name: "Waiting" })).toBeVisible();
  });

  test("Archive and Finish saves and closes an Active long note, then archives it", async ({ page }) => {
    await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
    await editor(page).getByRole("textbox", { name: "Details" }).fill("Flights\nHotel\nCar");
    await (await editorMenuItem(editor(page), "Archive and Finish")).click();
    await expect(editor(page)).toBeHidden();
    await expect.poll(async () => (await savedNote(page, "Holiday plans"))?.tagIds).toContain(LIFETIME_ARCHIVED);
    expect((await savedNote(page, "Holiday plans"))?.detailsText).toBe("Flights\nHotel\nCar");
  });

  test("a Waiting long note's menu has Archive and Finish but not Set Waiting and Finish; an Archived one's has neither", async ({ page }) => {
    const options = async () => (await editorMenu(editor(page))).getByRole("menuitem", { name: /and Finish$/ });
    expect((await page.request.put("/api/notes/7/lifetime", { data: { lifetime: "Waiting" } })).ok()).toBe(true);
    await page.reload();
    await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
    await expect(await options()).toHaveText(["Archive and Finish"]);
    await page.keyboard.press("Escape");
    await editor(page).getByRole("button", { name: "Finish" }).click();
    await expect(editor(page)).toBeHidden();

    expect((await page.request.put("/api/notes/7/lifetime", { data: { lifetime: "Archived" } })).ok()).toBe(true);
    await page.reload();
    await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
    await expect(await options()).toHaveCount(0);
  });

  test("before its title is accepted, a new long note's Set Waiting and Finish and Archive and Finish are greyed out", async ({ page }) => {
    await page.getByRole("button", { name: "Show all tags" }).click();
    await addArea(page).getByRole("button", { name: "Create long note" }).click();
    for (const name of ["Set Waiting and Finish", "Archive and Finish"]) {
      await expect(await editorMenuItem(editor(page), name)).toBeDisabled();
      await expect(await editorMenuItem(editor(page), name)).toHaveAttribute("title", "Accept the title first");
    }
  });

  test("the browser tab is titled with the open long note, and goes back to the tab's name when it closes", async ({ page }) => {
    await expect(page).toHaveTitle("All - nwsnotes");
    await startLongForm(page, "Trip to Rome");
    await expect(page).toHaveTitle("Trip to Rome - nwsnotes");
    await editor(page).getByRole("button", { name: "Finish" }).click();
    await expect(page).toHaveTitle("All - nwsnotes");
  });

  test("the empty details box lists the formatting, and until the title is accepted says to accept it", async ({ page }) => {
    const formatting = "\n\nFormatting:\n*text* for bold\n_text_ for underline\n/text/ for italic\n-text- for strikethrough\n#text# for a yellow highlight\n@text@ for a red highlight\n$text$ for a green highlight\n[ ] or [] at the start of a line for a tickbox\n--- or === on a line by itself for a separator\n\nAlso:\nCtrl+V to paste an image\n<Template at the start of a line to insert a template";
    await page.getByRole("button", { name: "Show all tags" }).click();
    await addArea(page).getByRole("button", { name: "Create long note" }).click();
    const details = editor(page).getByRole("textbox", { name: "Details" });
    await expect(details).toHaveAttribute(
      "placeholder",
      `Accept the title to write the details${formatting}`,
    );
    await editor(page).getByRole("textbox", { name: "Long note title" }).fill("Trip to Rome");
    await editor(page).getByRole("textbox", { name: "Long note title" }).press("Enter");
    await expect(details).toHaveAttribute("placeholder", `Details${formatting}`);
  });

  test("clicking the locked details accepts the title", async ({ page }) => {
    await page.getByRole("button", { name: "Show all tags" }).click();
    await addArea(page).getByRole("button", { name: "Create long note" }).click();
    const title = editor(page).getByRole("textbox", { name: "Long note title" });
    const details = editor(page).getByRole("textbox", { name: "Details" });
    await title.fill("Clicked into the details");
    await editor(page).locator(".lf-details").click();
    await expect(editor(page).getByRole("button", { name: "Edit title" })).toBeVisible();
    await expect(details).toBeEnabled();
    await expect(details).toBeFocused();
    await page.keyboard.type("Written straight away");
    await editor(page).getByRole("button", { name: "Finish" }).click();
    await expect.poll(async () => (await savedNote(page, "Clicked into the details"))?.detailsText).toBe("Written straight away");

    // Editing the title of an existing note: clicking the details accepts the new title too.
    await noteRow(page, "Clicked into the details").getByRole("button", { name: "Edit note" }).click();
    await editor(page).getByRole("button", { name: "Edit title" }).click();
    await expect(details).toBeDisabled();
    await title.fill("Renamed by clicking the details");
    await editor(page).locator(".lf-details").click();
    await expect(details).toBeFocused();
    await expect(title).toHaveValue("Renamed by clicking the details");
    await waitForSavedNote(page, "Renamed by clicking the details");
  });

  test("Clear title, just left of Accept title, empties the title box while the title is being edited", async ({ page }) => {
    await page.getByRole("button", { name: "Show all tags" }).click();
    await addArea(page).getByRole("button", { name: "Create long note" }).click();
    const title = editor(page).getByRole("textbox", { name: "Long note title" });
    const clear = editor(page).getByRole("button", { name: "Clear title" });
    const accept = editor(page).getByRole("button", { name: "Accept title" });
    // Greyed out while the title is empty.
    await expect(clear).toBeDisabled();
    await title.fill("Trip to Rome");
    await expect(clear).toBeEnabled();
    const clearBox = (await clear.boundingBox())!;
    const acceptBox = (await accept.boundingBox())!;
    expect(clearBox.x + clearBox.width).toBeLessThanOrEqual(acceptBox.x);
    expect(clearBox.x + clearBox.width).toBeGreaterThan(acceptBox.x - 10);
    await clear.click();
    await expect(title).toHaveValue("");
    await expect(title).toBeFocused();
    await page.keyboard.type("Trip to Paris");
    await title.press("Enter");
    // Once accepted it's gone, with Accept title: Edit title is there instead.
    await expect(editor(page).getByRole("button", { name: "Edit title" })).toBeVisible();
    await expect(clear).toHaveCount(0);
    await waitForSavedNote(page, "Trip to Paris");

    // Editing the title of a saved note: it clears the box, and nothing is saved until the new title is accepted.
    await editor(page).getByRole("button", { name: "Edit title" }).click();
    await clear.click();
    await expect(title).toHaveValue("");
    expect(await savedNote(page, "Trip to Paris")).toBeDefined();
    await page.keyboard.type("Trip to Lyon");
    await accept.click();
    await waitForSavedNote(page, "Trip to Lyon");
  });

  test("Tab types a tab character in the details instead of moving the focus", async ({ page }) => {
    await page.getByRole("button", { name: "Show all tags" }).click();
    await addArea(page).getByRole("button", { name: "Create long note" }).click();
    const details = editor(page).getByRole("textbox", { name: "Details" });
    await editor(page).getByRole("textbox", { name: "Long note title" }).fill("Tabs");
    await editor(page).getByRole("textbox", { name: "Long note title" }).press("Enter");
    await expect(details).toBeFocused();
    await page.keyboard.type("a");
    await page.keyboard.press("Tab");
    await page.keyboard.type("b");
    await expect(details).toBeFocused();
    await expect(details).toHaveValue("a\tb");
    // Shift+Tab still moves the focus.
    await page.keyboard.press("Shift+Tab");
    await expect(details).not.toBeFocused();
  });

  test("a new long note is saved with its title, tags and details", async ({ page }) => {
    await startLongForm(page, "Trip to Rome");
    // Its tags are in the add area.
    await chooseTag(page, "Area", "Home");
    await editor(page).getByRole("textbox", { name: "Details" }).fill("Pack\nBook the hotel");
    await editor(page).getByRole("button", { name: "Finish" }).click();
    await expect(editor(page)).toHaveCount(0);

    await expect(pills(noteRow(page, "Trip to Rome"))).toHaveText(["Home", "New", "Long (2)"]);
    // The pill counts the lines as typed, with no icon; its name spells out the unit.
    await expect(noteRow(page, "Trip to Rome").getByRole("button", { name: "Long (2 lines)" })).toBeVisible();
    await expect(noteRow(page, "Trip to Rome").locator(".pills li.long-form svg")).toHaveCount(0);
    expect((await savedNote(page, "Trip to Rome"))?.detailsText).toBe("Pack\nBook the hotel");

    // Opening it again shows the details, and the title is locked until Edit title.
    await noteRow(page, "Trip to Rome").getByRole("button", { name: "Edit note" }).click();
    await expect(editor(page).getByRole("textbox", { name: "Details" })).toHaveValue("Pack\nBook the hotel");
    await expect(editor(page).getByRole("textbox", { name: "Long note title" })).toHaveAttribute("readonly", "");
    await editor(page).getByRole("button", { name: "Edit title" }).click();
    await editor(page).getByRole("textbox", { name: "Long note title" }).fill("Trip to Florence");
    // Ctrl+Enter finishes, saving the title too.
    await editor(page).getByRole("textbox", { name: "Long note title" }).press("Control+Enter");
    await expect(editor(page)).toHaveCount(0);
    await expect(noteRow(page, "Trip to Florence")).toBeVisible();
  });

  test("Create long note while one is open finishes it, and the new one goes inside it", async ({ page }) => {
    const create = addArea(page).getByRole("button", { name: "Create long note" });
    const titleBox = editor(page).getByRole("textbox", { name: "Long note title" });
    const startTitle = async (title: string) => {
      await expect(titleBox).toHaveValue("");
      await titleBox.fill(title);
      await titleBox.press("Enter");
      await expect(editor(page).getByRole("textbox", { name: "Details" })).toBeFocused();
    };
    // A new note: still offered while it's open, and its details are saved as Finish would.
    await startLongForm(page, "Trip to Rome");
    await editor(page).getByRole("textbox", { name: "Details" }).fill("Pack");
    // The add area shows the note's tags, with no buttons: Create long note is there once adding a regular note.
    await expect(create).toHaveCount(0);
    await addRegularNote(page);
    await create.click();
    await startTitle("Flights");
    const rome = await waitForSavedNote(page, "Trip to Rome");
    expect(rome?.detailsText).toBe("Pack");
    await expect(longNoteTags(page).getByRole("button", { name: /^Parent: Trip to Rome/ })).toBeVisible();
    await editor(page).getByRole("button", { name: "Finish" }).click();
    await expect(editor(page)).toHaveCount(0);
    await expect.poll(async () => (await savedNote(page, "Flights"))?.parentId).toBe(rome?.id);

    // Editing a note: a changed title not yet accepted is saved too, as on Finish.
    await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
    await editor(page).getByRole("button", { name: "Edit title" }).click();
    await titleBox.fill("Summer holiday");
    await addRegularNote(page);
    await create.click();
    await startTitle("Packing list");
    await editor(page).getByRole("button", { name: "Finish" }).click();
    await expect(editor(page)).toHaveCount(0);
    const summer = await savedNote(page, "Summer holiday");
    expect(summer).toBeDefined();
    await expect.poll(async () => (await savedNote(page, "Packing list"))?.parentId).toBe(summer?.id);
  });

  test("opening a long note is a page in the browser's history: Back saves and closes it, Forward and reloading open it again", async ({ page }) => {
    const titleBox = editor(page).getByRole("textbox", { name: "Long note title" });
    const details = editor(page).getByRole("textbox", { name: "Details" });
    await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
    await expect(page).toHaveURL(/[?&]note=7$/);
    await details.fill("Flights\nHotel\nVisa");
    // Back saves it, as Finish does.
    await page.goBack();
    await expect(editor(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(async () => (await savedNote(page, "Holiday plans"))?.detailsText).toBe("Flights\nHotel\nVisa");
    await page.goForward();
    await expect(details).toHaveValue("Flights\nHotel\nVisa");
    await page.reload();
    await expect(details).toHaveValue("Flights\nHotel\nVisa");

    // A long note started from it is a page too: its address gets the note's id once it has a title,
    // and Back goes to the one it was started from.
    await page.getByRole("button", { name: "Show all tags" }).click();
    await addRegularNote(page);
    await addArea(page).getByRole("button", { name: "Create long note" }).click();
    await expect(titleBox).toHaveValue("");
    await expect(page).toHaveURL(/[?&]note=new$/);
    await titleBox.fill("Visa forms");
    await titleBox.press("Enter");
    const visa = await waitForSavedNote(page, "Visa forms");
    await expect(page).toHaveURL(new RegExp(`[?&]note=${visa.id}$`));
    await page.goBack();
    await expect(titleBox).toHaveValue("Holiday plans");
    await page.goForward();
    await expect(titleBox).toHaveValue("Visa forms");
    // Finish goes back to the list, and the address without the note.
    await editor(page).getByRole("button", { name: "Finish" }).click();
    await expect(editor(page)).toHaveCount(0);
    await expect(page).not.toHaveURL(/note=/);
  });

  test("Back or Forward to a long note that's been deleted, or is in the Bin, says so; one deleted by Cancel is passed over", async ({ page }) => {
    await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
    await editor(page).getByRole("button", { name: "Finish" }).click();
    await expect(editor(page)).toHaveCount(0);
    // Put in the Bin (on another device, say).
    expect((await page.request.put("/api/notes/7/lifetime", { data: { lifetime: "Bin" } })).ok()).toBe(true);
    await expect(noteRow(page, /^Holiday plans/)).toHaveCount(0);
    await page.goForward();
    await expect(page.getByText("That note has been deleted.")).toBeVisible();
    await expect(editor(page)).toHaveCount(0);
    await expect(page).not.toHaveURL(/note=/);
    // A link to a note that isn't there.
    await page.goto("/?note=999");
    await expect(page.getByText("That note has been deleted.")).toBeVisible();
    await expect(page).not.toHaveURL(/note=/);

    // Cancel deletes a new note: Forward doesn't go back to it.
    await startLongForm(page, "Scratch");
    await editor(page).getByRole("button", { name: "Cancel" }).click();
    await expect(editor(page)).toHaveCount(0);
    await expect(page).not.toHaveURL(/note=/);
    await page.goForward();
    await page.waitForTimeout(800);
    await expect(editor(page)).toHaveCount(0);
    await expect(page).not.toHaveURL(/note=/);
    await expect(page.getByText("That note has been deleted.")).toHaveCount(0);
  });

  test("Cancel deletes a new note, asking first if it has details", async ({ page }) => {
    await startLongForm(page, "Nothing yet");
    await editor(page).getByRole("button", { name: "Cancel" }).click();
    await expect(editor(page)).toHaveCount(0);
    await expect(noteRow(page, "Nothing yet")).toHaveCount(0);

    await page.getByRole("button", { name: "Show tag dropdowns" }).click();
    await startLongForm(page, "Some details");
    await editor(page).getByRole("textbox", { name: "Details" }).fill("Written");
    await editor(page).getByRole("button", { name: "Cancel" }).click();
    const dialog = page.locator("dialog.confirm-dialog");
    await expect(dialog).toContainText("Are you sure you want to delete this note?");
    await dialog.getByRole("button", { name: "No" }).click();
    await expect(editor(page)).toBeVisible();
    await editor(page).getByRole("button", { name: "Cancel" }).click();
    await dialog.getByRole("button", { name: "Yes" }).click();
    await expect(editor(page)).toHaveCount(0);
    await expect(noteRow(page, "Some details")).toHaveCount(0);
    expect(await savedNote(page, "Some details")).toBeUndefined();
  });

  test("notes added while a long note is open are its children", async ({ page }) => {
    await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
    await expect(editor(page).getByRole("textbox", { name: "Details" })).toHaveValue("Flights\nHotel");
    await addRegularNote(page);
    const title = page.getByRole("textbox", { name: "New note" });
    await title.fill("Book the hotel");
    await title.press("Enter");
    // Once it's added, the add area goes back to the long note's tags.
    await expect(longNoteTags(page)).toBeVisible();
    await editor(page).getByRole("button", { name: "Finish" }).click();

    // A child shows its parent's title as a pill, like the seed's "Book flights".
    await expect(pills(noteRow(page, "Book the hotel"))).toContainText(["Holiday plans"]);
    await expect(pills(noteRow(page, "Book flights"))).toContainText(["Holiday plans"]);
    await allSaved(page);
    const parent = await savedNote(page, "Holiday plans");
    expect((await savedNote(page, "Book the hotel"))?.parentId).toBe(parent?.id);
  });

  test("a typed note can be converted to a long note", async ({ page }) => {
    await noteRow(page, "Garden ideas").getByRole("button", { name: "Edit note" }).click();
    await page.getByRole("button", { name: "Show all tags" }).click();
    await addArea(page).getByRole("button", { name: "Convert to long note" }).click();
    // It opens with the title accepted, ready for the details.
    await expect(editor(page).getByRole("textbox", { name: "Long note title" })).toHaveValue("Garden ideas");
    await expect(editor(page).getByRole("textbox", { name: "Details" })).toBeFocused();
    await page.keyboard.type("Plant tulips");
    await editor(page).getByRole("button", { name: "Finish" }).click();
    // It closes once the details are saved.
    await expect(editor(page)).toHaveCount(0);

    await expect(pills(noteRow(page, "Garden ideas"))).toHaveText(["Home", "Ideas", "Long (1)"]);
    expect((await savedNote(page, "Garden ideas"))?.detailsText).toBe("Plant tulips");
  });

  test("a handwritten note can't be converted (a child note can: see parents.spec.ts)", async ({ page }) => {
    await page.getByRole("button", { name: "Show all tags" }).click();
    await page.locator(".note-list li[data-note-id]").filter({ has: page.getByRole("img", { name: "Handwritten note" }) }).getByRole("button", { name: "Edit note" }).click();
    await expect(addArea(page).getByRole("button", { name: "Convert to long note" })).toBeDisabled();
  });

  test("a new long note starts with the tags its tab fixes", async ({ page }) => {
    // Under "All", nothing is chosen.
    await startLongForm(page, "Unmatched");
    await expect(addAreaPills(page, "Area").getByRole("button", { pressed: true })).toHaveCount(0);
    await editor(page).getByRole("button", { name: "Cancel" }).click();

    await page.getByRole("button", { name: "Show tag dropdowns" }).click();
    await selectTab(page, "Work");
    await startLongForm(page, "Matched");
    // Not locked, as a new regular note's would be.
    await expect(addAreaPills(page, "Area").getByRole("button", { pressed: true })).toHaveText(["Work"]);
    await expect(addAreaPills(page, "Area").getByRole("button", { name: "Work", exact: true })).toBeEnabled();
    await editor(page).getByRole("button", { name: "Finish" }).click();
    await expect(noteRow(page, "Matched")).toBeVisible();
    // (The list leaves the "Work" pill off, as every note in the tab has it.)
    expect((await waitForSavedNote(page, "Matched"))?.tagIds).toContain(1);
    // There's no "match the tab" button any more.
    await noteRow(page, "Matched").getByRole("button", { name: "Edit note" }).click();
    await expect(editor(page).getByRole("button", { name: /match/i })).toHaveCount(0);
  });

  test("the add area shows a long note's tags, and adds a regular note from its link until one is added or Clear is pressed", async ({ page }) => {
    const tags = longNoteTags(page);
    const link = tags.getByRole("button", { name: "Add a regular note" });
    const title = page.getByRole("textbox", { name: "New note" });
    const clear = addArea(page).getByRole("button", { name: "Clear", exact: true });

    // A new note: its tags can be chosen at once, but a regular note only once its title is accepted.
    await page.getByRole("button", { name: "Show all tags" }).click();
    await addArea(page).getByRole("button", { name: "Create long note" }).click();
    await expect(tags).toContainText("Tags for this Long note:");
    await expect(link).toBeDisabled();
    await expect(link).toHaveAttribute("title", "Set the long note's title first");
    // No title box, and the buttons' columns are empty (but keep their room).
    await expect(title).toHaveCount(0);
    await expect(addArea(page).locator(".new-note-buttons button")).toHaveCount(0);
    expect((await addArea(page).locator(".new-note-buttons").boundingBox())!.width).toBeGreaterThanOrEqual(82);
    await chooseTag(page, "Area", "Work");
    await expect(tags.getByRole("button", { name: /^Parent: / })).toHaveText("(none)");
    await editor(page).getByRole("textbox", { name: "Long note title" }).fill("Office move");
    await editor(page).getByRole("textbox", { name: "Long note title" }).press("Enter");
    await expect(link).toBeEnabled();
    await expect.poll(async () => (await savedNote(page, "Office move"))?.tagIds.includes(1)).toBe(true);

    // A regular note starts with the long note's tags, and Clear (with the box empty too) goes back to them.
    await addRegularNote(page);
    await expect(addAreaPills(page, "Area").getByRole("button", { pressed: true })).toHaveText(["Work"]);
    await chooseTag(page, "Area", "Home");
    await expect(clear).toBeEnabled();
    await clear.click();
    await expect(tags).toBeVisible();
    // The long note's own tags weren't changed.
    await expect(addAreaPills(page, "Area").getByRole("button", { pressed: true })).toHaveText(["Work"]);

    // Adding one goes back to the long note's tags.
    await addRegularNote(page);
    await title.fill("Pack the boxes");
    await title.press("Enter");
    await expect(tags).toBeVisible();
    await expect.poll(async () => (await savedNote(page, "Pack the boxes"))?.tagIds.includes(1)).toBe(true);
    expect((await savedNote(page, "Pack the boxes"))?.parentId).toBe((await savedNote(page, "Office move"))?.id);

    // Finishing goes back to the usual add area.
    await editor(page).getByRole("button", { name: "Finish" }).click();
    await expect(tags).toHaveCount(0);
    await expect(title).toBeVisible();
  });

  test("typing [] and then text spaces the tickbox out, once the text starts", async ({ page }) => {
    await startLongForm(page, "Tickboxes");
    const details = editor(page).getByRole("textbox", { name: "Details" });
    await page.keyboard.type("[]");
    await expect(details).toHaveValue("[]");
    await page.keyboard.type("Hello world");
    await expect(details).toHaveValue("[ ] Hello world");
    await page.keyboard.type("\n[] Bread\n  [x]Done\n[ ]M");
    await expect(details).toHaveValue("[ ] Hello world\n[ ] Bread\n  [x] Done\n[ ] M");
    // Undo straight away takes out just the space, and typing on doesn't put it back.
    await page.keyboard.press("ControlOrMeta+z");
    await expect(details).toHaveValue("[ ] Hello world\n[ ] Bread\n  [x] Done\n[ ]M");
    await page.keyboard.type("ilk");
    await expect(details).toHaveValue("[ ] Hello world\n[ ] Bread\n  [x] Done\n[ ]Milk");
    // A space deleted on purpose doesn't come back either, and [] elsewhere in a line is left alone.
    await details.fill("[ ] Eggs");
    await page.keyboard.press("End");
    await page.keyboard.press("Home");
    for (const _ of "[ ] ") await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("X");
    await expect(details).toHaveValue("[ ]XEggs");
    await page.keyboard.press("End");
    await page.keyboard.type(" list[]a");
    await expect(details).toHaveValue("[ ]XEggs list[]a");
  });

  test("a line of --- or === in the details is a separator, with a grey line after the characters", async ({ page }) => {
    await startLongForm(page, "Separators");
    const details = editor(page).getByRole("textbox", { name: "Details" });
    await details.fill("Top\n---\nMiddle\n  =====  \n-=-\n--- not one\nEnd");
    const display = editor(page).locator(".lf-text-display");
    await expect(display.locator(".fmt-separator")).toHaveCount(2);
    await expect(display.locator(".fmt-separator").first()).toHaveText("---");
    await expect(display.locator(".fmt-separator").first()).not.toHaveClass(/double/);
    await expect(display.locator(".fmt-separator.double")).toHaveText("  =====  ");
    // The dashes stay black and aren't taken as strikethrough markers.
    await expect(display.locator(".fmt-separator .fmt-strikethrough, .fmt-separator .fmt-marker")).toHaveCount(0);
    await expect(display.locator(".fmt-separator").first()).toHaveCSS("color", await details.evaluate((el) => getComputedStyle(el.closest(".lf-text")!.querySelector(".lf-text-display")!).color));

    // The line(s) run on across the rest of the box after the characters.
    const lines = await display.locator(".fmt-separator").evaluateAll((spans) =>
      spans.map((span) => {
        const after = getComputedStyle(span, "::after");
        return { width: parseFloat(after.width), top: after.borderTopWidth, bottom: after.borderBottomWidth, colour: after.borderTopColor };
      }),
    );
    const boxWidth = (await display.boundingBox())!.width;
    expect(lines[0]!.width).toBeGreaterThan(boxWidth / 2);
    expect(lines[0]).toMatchObject({ top: "1px", bottom: "0px", colour: "rgb(153, 153, 153)" });
    expect(lines[1]).toMatchObject({ top: "1px", bottom: "1px", colour: "rgb(153, 153, 153)" });

    // Nothing moves: the text below lines up with the text box, as it would without the separators.
    const heights = await details.evaluate((el) => [el.scrollHeight, el.closest(".lf-text")!.querySelector(".lf-text-display")!.scrollHeight]);
    expect(heights[1]).toBe(heights[0]);
  });

  test("tickboxes in the details can be ticked and unticked, and a ticked line is struck through", async ({ page }) => {
    await startLongForm(page, "Tick list");
    const details = editor(page).getByRole("textbox", { name: "Details" });
    await details.fill("[ ] Bread\nNot a tickbox [ ]\n[x] *Milk*\n[] Eggs");
    const display = editor(page).locator(".lf-text-display");
    await expect(display.locator(".fmt-tickbox")).toHaveCount(3);
    await expect(display.locator(".fmt-tickbox.ticked")).toHaveCount(1);
    await expect(display.locator(".fmt-ticked")).toHaveText("*Milk*");
    await expect(display.locator(".fmt-ticked")).toHaveCSS("text-decoration-line", "line-through");
    await expect(display.locator(".fmt-ticked .fmt-bold:not(.fmt-marker)")).toHaveText("Milk");

    const targets = editor(page).locator(".lf-text-targets .fmt-tickbox-target");
    await expect(targets).toHaveCount(3);
    // Each one to click is exactly over the tickbox drawn underneath.
    for (let index = 0; index < 3; index++) {
      expect(await targets.nth(index).boundingBox()).toEqual(await display.locator(".fmt-tickbox").nth(index).boundingBox());
    }
    // In the text box a ticked box has a no-break space for its "x" (saved as "[x]"), so it's as wide as "[ ]".
    const T = "\u00a0";
    /** Where the display layer shows a word: ticking mustn't move it. */
    const placeOf = (word: string) =>
      display.evaluate((layer, word) => {
        const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
        for (let node; (node = walker.nextNode()); ) {
          const at = node.textContent!.indexOf(word);
          if (at < 0) continue;
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + word.length);
          const { x, y } = range.getBoundingClientRect();
          return { x, y };
        }
        return undefined;
      }, word);
    const bread = await placeOf("Bread");
    expect(bread).toBeDefined();
    await targets.nth(0).click();
    await expect(details).toHaveValue(`[${T}] Bread\nNot a tickbox [ ]\n[x] *Milk*\n[] Eggs`);
    expect(await placeOf("Bread")).toEqual(bread);
    await targets.nth(1).click();
    await targets.nth(2).click();
    await expect(details).toHaveValue(`[${T}] Bread\nNot a tickbox [ ]\n[ ] *Milk*\n[${T}] Eggs`);
    await expect(display.locator(".fmt-ticked")).toHaveText(["Bread", "Eggs"]);
    // Unticking and ticking again doesn't move it either.
    await targets.nth(0).click();
    await expect(details).toHaveValue(`[ ] Bread\nNot a tickbox [ ]\n[ ] *Milk*\n[${T}] Eggs`);
    expect(await placeOf("Bread")).toEqual(bread);
    await targets.nth(0).click();
    expect(await placeOf("Bread")).toEqual(bread);
    // The text box kept the focus, and Undo takes back the last tick.
    await expect(details).toBeFocused();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(details).toHaveValue(`[ ] Bread\nNot a tickbox [ ]\n[ ] *Milk*\n[${T}] Eggs`);
    await page.keyboard.press("ControlOrMeta+z");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(details).toHaveValue(`[${T}] Bread\nNot a tickbox [ ]\n[ ] *Milk*\n[] Eggs`);

    // Copying gives "[x]", as saved.
    const copied = await details.evaluate((box: HTMLTextAreaElement) => {
      box.setSelectionRange(0, 9);
      const data = new DataTransfer();
      box.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
      return data.getData("text/plain");
    });
    expect(copied).toBe("[x] Bread");

    // Ticked without the text box having the focus: it stays without it (no keyboard popping up on a phone).
    await editor(page).getByRole("textbox", { name: "Long note title" }).focus();
    await targets.nth(1).click();
    await expect(details).toHaveValue(`[${T}] Bread\nNot a tickbox [ ]\n[${T}] *Milk*\n[] Eggs`);
    await expect(details).not.toBeFocused();
    await editor(page).getByRole("button", { name: "Finish" }).click();
    await expect(editor(page)).toHaveCount(0);
    await expect.poll(async () => (await savedNote(page, "Tick list"))?.detailsText).toBe("[x] Bread\nNot a tickbox [ ]\n[x] *Milk*\n[] Eggs");

    // Opened again, its ticked boxes are as wide as unticked ones too.
    await noteRow(page, "Tick list").getByRole("button", { name: "Edit note" }).click();
    await expect(details).toHaveValue(`[${T}] Bread\nNot a tickbox [ ]\n[${T}] *Milk*\n[] Eggs`);
  });

  test("tickboxes can't be ticked while the details are locked", async ({ page }) => {
    await startLongForm(page, "Locked list");
    await editor(page).getByRole("textbox", { name: "Details" }).fill("[ ] Bread");
    await editor(page).getByRole("button", { name: "Edit title" }).click();
    await expect(editor(page).locator(".lf-text-display .fmt-tickbox")).toHaveCount(1);
    await expect(editor(page).locator(".lf-text-targets")).toHaveCount(0);
  });

  test("web addresses in the details are links that open in a new tab", async ({ page, context }) => {
    // Opened pages don't go out to the internet.
    await context.route("https://example.com/**", (route) => route.fulfill({ body: "<title>Example</title>" }));
    await startLongForm(page, "Reading list");
    const details = editor(page).getByRole("textbox", { name: "Details" });
    await details.fill("Read *https://example.com/a?b=1* first\n[ ] then www.example.com/c.\nnot a link: example.com");
    const display = editor(page).locator(".lf-text-display .title-link");
    await expect(display).toHaveText(["https://example.com/a?b=1", "www.example.com/c"]);
    // Formatting still applies to a link.
    await expect(editor(page).locator(".lf-text-display .fmt-bold .title-link")).toHaveCount(1);

    const targets = editor(page).locator(".lf-text-targets .fmt-link-target");
    await expect(targets).toHaveCount(2);
    await expect(targets.nth(0)).toHaveAttribute("href", "https://example.com/a?b=1");
    await expect(targets.nth(0)).toHaveAttribute("target", "_blank");
    await expect(targets.nth(1)).toHaveAttribute("href", "https://www.example.com/c");
    // Each one to click is exactly over the link drawn underneath.
    for (let index = 0; index < 2; index++) {
      expect(await targets.nth(index).boundingBox()).toEqual(await display.nth(index).boundingBox());
    }

    const opened = context.waitForEvent("page");
    await targets.nth(0).click();
    const tab = await opened;
    await expect(tab).toHaveURL("https://example.com/a?b=1");
    await tab.close();
    // The editor stays open, its text as it was.
    await expect(details).toHaveValue("Read *https://example.com/a?b=1* first\n[ ] then www.example.com/c.\nnot a link: example.com");

    // While the title is being edited, links (like tickboxes) don't take clicks.
    await editor(page).getByRole("button", { name: "Edit title" }).click();
    await expect(editor(page).locator(".lf-text-targets")).toHaveCount(0);
  });

  test("@red@ and $green$ highlight the details, but not the title", async ({ page }) => {
    await startLongForm(page, "Costs @not red@ $5 to $10");
    const details = editor(page).getByRole("textbox", { name: "Details" });
    await details.fill("@Urgent@ and $done$, but a@b.com and $5 to $10 stay as typed");
    const display = editor(page).locator(".lf-text-display");
    await expect(display).toHaveText("@Urgent@ and $done$, but a@b.com and $5 to $10 stay as typed");
    await expect(display.locator(".fmt-highlight-red:not(.fmt-marker)")).toHaveText("Urgent");
    await expect(display.locator(".fmt-highlight-red:not(.fmt-marker)")).toHaveCSS("background-color", "rgb(255, 158, 181)");
    await expect(display.locator(".fmt-highlight-green:not(.fmt-marker)")).toHaveText("done");
    await expect(display.locator(".fmt-highlight-green:not(.fmt-marker)")).toHaveCSS("background-color", "rgb(125, 255, 138)");
    await expect(display.locator(".fmt-marker")).toHaveCount(4);
    await expect(page.locator(".fmt-highlight-red, .fmt-highlight-green").filter({ hasText: "not red" })).toHaveCount(0);
  });

  test("the formatted details line up exactly with the text being typed", async ({ page }) => {
    await startLongForm(page, "Formatting");
    const details = editor(page).getByRole("textbox", { name: "Details" });
    await details.fill("Some *bold* and _under_ and /slanted/ words\nA second line");
    const display = editor(page).locator(".lf-text-display");
    // The markers stay, dimmed, so every letter is where it is in the text box.
    await expect(display).toHaveText("Some *bold* and _under_ and /slanted/ words\nA second line");
    await expect(display.locator(".fmt-marker")).toHaveCount(6);
    await expect(details).toHaveCSS("color", "rgba(0, 0, 0, 0)");

    const layout = await page.evaluate(() => {
      const textarea = document.querySelector<HTMLTextAreaElement>(".lf-text textarea")!;
      const layer = document.querySelector<HTMLElement>(".lf-text-display")!;
      // The first line as shown (formatted) and as plain text in the text box's font.
      const range = document.createRange();
      range.setStart(layer, 0);
      const firstLineEnd = [...layer.childNodes].findIndex((node) => node.textContent === "\n");
      range.setEnd(layer, firstLineEnd);
      const plain = document.createElement("span");
      const style = getComputedStyle(textarea);
      plain.style.font = style.font;
      plain.style.letterSpacing = style.letterSpacing;
      plain.style.whiteSpace = "pre";
      plain.textContent = textarea.value.split("\n")[0]!;
      document.body.append(plain);
      const result = {
        shown: range.getBoundingClientRect().width,
        typed: plain.getBoundingClientRect().width,
        layer: layer.getBoundingClientRect().toJSON() as DOMRect,
        box: textarea.getBoundingClientRect().toJSON() as DOMRect,
      };
      plain.remove();
      return result;
    });
    expect(Math.abs(layout.shown - layout.typed)).toBeLessThan(1);
    expect(layout.layer).toEqual(layout.box);
  });
});

test("with a typed long note open, the add area can still be collapsed and expanded", async ({ page }) => {
  await openNotes(page);
  await startLongForm(page, "Toggle while open");
  const toggle = page.getByRole("button", { name: "Show tag dropdowns" });
  await expect(toggle).toBeEnabled();
  await toggle.click();
  await expect(addArea(page)).not.toHaveClass(/\bfull\b/);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await expect(addArea(page)).toHaveClass(/\bfull\b/);
});

test("details are saved by themselves after 30 seconds", async ({ page }) => {
  await page.clock.install();
  await openNotes(page);
  await startLongForm(page, "Autosaved");
  await editor(page).getByRole("textbox", { name: "Details" }).fill("Saved without Finish");
  await page.clock.runFor(25_000);
  expect((await savedNote(page, "Autosaved"))?.detailsText).toBe("");

  const saved = page.waitForResponse((response) => response.request().method() === "PUT" && /\/api\/notes\/\d+$/.test(response.url()));
  await page.clock.runFor(6_000);
  await saved;
  expect((await savedNote(page, "Autosaved"))?.detailsText).toBe("Saved without Finish");
  await expect(editor(page)).toBeVisible();
});

test("closing the browser tab asks first while details are waiting to be saved, and not once they're saved", async ({ page }) => {
  await page.clock.install();
  await openNotes(page);
  await startLongForm(page, "Not yet sent");
  // The title is saved: nothing to lose yet, so the tab could close without asking.
  expect(await page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  })).toBe(false);

  await editor(page).getByRole("textbox", { name: "Details" }).fill("Typed but not sent");
  // The browser's own "Leave site?" question; staying keeps the editor as it was.
  const asked = page.waitForEvent("dialog");
  const closing = page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await closing;
  await expect(editor(page).getByRole("textbox", { name: "Details" })).toHaveValue("Typed but not sent");

  // Once the 30 seconds are up and the details are saved, it closes without asking.
  const saved = page.waitForResponse((response) => response.request().method() === "PUT" && /\/api\/notes\/\d+$/.test(response.url()));
  await page.clock.runFor(31_000);
  await saved;
  let askedAgain = false;
  page.on("dialog", (next) => {
    askedAgain = true;
    void next.accept();
  });
  await page.close({ runBeforeUnload: true });
  await page.waitForEvent("close");
  expect(askedAgain).toBe(false);
});

test("the screen is locked to its orientation while a long note is open, and unlocked when it closes", async ({ page }) => {
  await openNotes(page);
  await page.evaluate(() => {
    const w = window as unknown as { __locks: string[]; __unlocks: number };
    w.__locks = [];
    w.__unlocks = 0;
    (screen.orientation as unknown as { lock: (type: string) => Promise<void> }).lock = async (type: string) => void w.__locks.push(type);
    screen.orientation.unlock = () => void w.__unlocks++;
  });
  const calls = () => page.evaluate(() => { const w = window as unknown as { __locks: string[]; __unlocks: number }; return `${w.__locks.length}/${w.__unlocks}`; });
  expect(await calls()).toBe("0/0");
  await startLongForm(page, "Locked trip");
  expect(await calls()).toBe("1/0");
  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(calls).toBe("1/1");
});

/** Keeps the browser's print dialog from opening: the print view then stays in the page to be checked. */
async function stubPrint(page: Page) {
  await page.evaluate(() => {
    const counter = window as unknown as { printed: number };
    counter.printed = 0;
    window.print = () => {
      counter.printed++;
    };
  });
}

test("Print prints only the title and all the typed details, formatted, with Ctrl+P doing the same", async ({ page }) => {
  await openNotes(page);
  await stubPrint(page);
  await startLongForm(page, "Trip to Rome");
  const lines = Array.from({ length: 80 }, (_, index) => `Line ${index + 1}`);
  await editor(page).getByRole("textbox", { name: "Details" }).fill(`*Bold* words\n[ ] Pack\n${lines.join("\n")}`);

  const view = page.getByTestId("print-view");
  // Not on screen.
  await expect(view).toHaveCount(0);
  await (await editorMenuItem(editor(page), "Print")).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  await expect(view).toBeHidden();

  // Printed: the note alone, in full, with its formatting applied rather than its markers.
  await page.emulateMedia({ media: "print" });
  await expect(view).toBeVisible();
  await expect(view.getByRole("heading", { name: "Trip to Rome" })).toBeVisible();
  await expect(view.locator(".fmt-bold")).toHaveText("Bold");
  await expect(view.locator(".fmt-tickbox")).toHaveCount(1);
  await expect(view).not.toContainText("*Bold*");
  await expect(view).toContainText("Line 80");
  await expect(view.getByText("Line 80")).toBeVisible();
  await expect(page.locator("#root")).toBeHidden();

  // Done printing: it goes, and the page prints as it is again.
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(view).toHaveCount(0);
  await expect(page.locator("#root")).toBeVisible();
  await page.emulateMedia({ media: "screen" });

  // Ctrl+P in the editor prints the note too, not the page.
  await editor(page).getByRole("textbox", { name: "Details" }).press("Control+p");
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(2);
  await expect(view.locator(".print-title")).toHaveText("Trip to Rome");
});
