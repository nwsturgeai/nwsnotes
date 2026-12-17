import type { Locator, Page } from "@playwright/test";
import { addArea, editorMenu, editorMenuItem, expect, noteRow, noteTitles, openNotes, selectTab, test } from "./fixtures";

/** Turns stylus mode on in Settings (it's remembered on this device) and goes back to the notes. */
async function turnOnStylusMode(page: Page) {
  await page.getByRole("link", { name: "Settings" }).click();
  // The switch's check box is hidden behind its drawn track, so its label is tapped.
  await page.locator("label.switch").filter({ hasText: "Stylus mode" }).click();
  await expect(page.getByRole("switch", { name: "Stylus mode" })).toBeChecked();
  await page.getByRole("link", { name: "← Notes" }).click();
  await expect(page.getByRole("img", { name: "Stylus mode is on" })).toBeVisible();
}

/** Draws a line across part of a canvas with the mouse (a stylus or mouse draws; fingers don't). */
async function draw(page: Page, canvas: Locator, from = 0.2, to = 0.6) {
  const box = (await canvas.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * from, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to, y, { steps: 12 });
  await page.mouse.up();
}

/** How many of the canvas's pixels have ink on them. */
function inkPixels(canvas: Locator): Promise<number> {
  return canvas.evaluate((element: HTMLCanvasElement) => {
    const data = element.getContext("2d")!.getImageData(0, 0, element.width, element.height).data;
    let count = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) count++;
    return count;
  });
}

const handwritten = (page: Page) => page.locator(".note-list").getByRole("img", { name: "Handwritten note" });

test.beforeEach(async ({ page }) => {
  await openNotes(page);
});

test("in stylus mode, a handwritten note is drawn and added", async ({ page, isMobile }) => {
  await turnOnStylusMode(page);
  const pad = addArea(page).getByRole("img", { name: "Writing area for a new note" });
  await expect(pad).toBeVisible();
  await expect(page.getByRole("textbox", { name: "New note" })).toHaveCount(0);

  // On the tablet, a finger tap (a palm resting) leaves no ink.
  if (isMobile) {
    const box = (await pad.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    expect(await inkPixels(pad)).toBe(0);
  }

  await draw(page, pad);
  expect(await inkPixels(pad)).toBeGreaterThan(0);
  // Clear wipes it.
  await addArea(page).getByRole("button", { name: "Clear" }).click();
  expect(await inkPixels(pad)).toBe(0);

  await expect(handwritten(page)).toHaveCount(1);
  await draw(page, pad);
  await addArea(page).getByRole("button", { name: "Add" }).click();
  await expect(handwritten(page)).toHaveCount(2);
  await expect.poll(() => inkPixels(pad)).toBe(0);
  await page.reload();
  await expect(handwritten(page)).toHaveCount(2);
});

test("in stylus mode, a button a finger tap is ignored on flashes red for half a second", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Finger taps need the touchscreen");
  await turnOnStylusMode(page);
  const pad = addArea(page).getByRole("img", { name: "Writing area for a new note" });
  await draw(page, pad);
  const notes = await handwritten(page).count();

  // A finger tap on Add does nothing but flash it red.
  const add = addArea(page).getByRole("button", { name: "Add" });
  await add.tap();
  await expect(add).toHaveClass(/ignored-tap/);
  await expect(add).toHaveCSS("background-color", "rgb(217, 48, 37)");
  await expect(add).not.toHaveClass(/ignored-tap/, { timeout: 2000 });
  await expect(add).not.toHaveCSS("background-color", "rgb(217, 48, 37)");
  await expect(handwritten(page)).toHaveCount(notes);
  expect(await inkPixels(pad)).toBeGreaterThan(0);

  // In the long editor too.
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  const editor = page.getByRole("dialog", { name: "Long note" });
  await editor.getByRole("textbox", { name: "Long note title" }).fill("Sketch");
  await editor.getByRole("button", { name: "Accept title" }).click();
  const eraser = editor.getByRole("button", { name: "Eraser" });
  await eraser.tap();
  await expect(eraser).toHaveClass(/ignored-tap/);
  await expect(eraser).toHaveAttribute("aria-pressed", "false");
  await expect(eraser).not.toHaveClass(/ignored-tap/, { timeout: 2000 });
});

test("in stylus mode, finger taps on a long note's tags in the add area are ignored; a stylus or mouse works", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Finger taps need the touchscreen");
  await turnOnStylusMode(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  const editor = page.getByRole("dialog", { name: "Long note" });
  await editor.getByRole("textbox", { name: "Long note title" }).fill("Sketch");
  await editor.getByRole("button", { name: "Accept title" }).click();
  const tags = addArea(page).getByRole("group", { name: "Long note tags" });
  const home = tags.getByRole("group", { name: "Area", exact: true }).getByRole("button", { name: "Home", exact: true });
  const link = tags.getByRole("button", { name: "Add a regular note" });
  // A finger (or palm) changes nothing, and the pill flashes red.
  await home.tap();
  await expect(home).toHaveClass(/ignored-tap/);
  await expect(home).toHaveAttribute("aria-pressed", "false");
  await link.tap();
  await expect(link).toBeVisible();
  await tags.getByRole("button", { name: /^Parent: / }).tap();
  await expect(page.getByRole("dialog", { name: "Parent note" })).toHaveCount(0);
  // A stylus or mouse works.
  await home.click();
  await expect(home).toHaveAttribute("aria-pressed", "true");
  await link.click();
  await expect(tags).toHaveCount(0);
});

test("in stylus mode, the collapsed add area has two columns: Add, Clear and Create long note, then the rest", async ({ page }) => {
  // Narrow enough that the add area's form fills it, so buttons that don't fit are dropped.
  await page.setViewportSize({ width: 768, height: 800 });
  await turnOnStylusMode(page);
  const buttons = addArea(page).locator(".new-note-buttons > button");
  await expect(buttons).toHaveCount(5);
  expect(await buttons.evaluateAll((all) => all.map((button) => button.getAttribute("aria-label")))).toEqual([
    "Add",
    "Clear",
    "Create long note",
    "Select notes to change their tags",
    "Set due date",
  ]);
  const lefts = await buttons.evaluateAll((all) => all.map((button) => button.getBoundingClientRect().left));
  expect(new Set(lefts).size).toBe(2);
});

test("in stylus mode, the expanded add area's five buttons are in one column", async ({ page }) => {
  await turnOnStylusMode(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  const buttons = addArea(page).locator(".new-note-buttons > button");
  await expect(buttons).toHaveCount(5);
  const boxes = await buttons.evaluateAll((all) => all.map((button) => button.getBoundingClientRect().left));
  expect(new Set(boxes).size).toBe(1);
});

test("a new long note in stylus mode starts with a suggested title, selected", async ({ page }) => {
  await turnOnStylusMode(page);
  // 14:37 in London (GMT in December).
  await page.clock.setFixedTime(new Date("2026-12-08T14:37:00Z"));
  const editor = page.getByRole("dialog", { name: "Long note" });
  const title = editor.getByRole("textbox", { name: "Long note title" });

  // Typing replaces the suggestion, which starts selected (here under "All").
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  await expect(title).toHaveValue("All 20261208 14:37");
  await expect(title).toBeFocused();
  expect(await title.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([0, 18]);
  await page.keyboard.type("Ideas");
  await expect(title).toHaveValue("Ideas");
  await editor.getByRole("button", { name: "Cancel" }).click();
  await expect(editor).toHaveCount(0);

  // Or it's accepted as it is, and the details can be written in straight away.
  await selectTab(page, "Work");
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  await expect(title).toHaveValue("Work 20261208 14:37");
  await editor.getByRole("button", { name: "Accept title" }).click();
  const details = editor.getByRole("img", { name: "Details of the long note" });
  await expect(editor.getByRole("button", { name: "Eraser" })).toBeEnabled();
  await draw(page, details);
  expect(await inkPixels(details)).toBeGreaterThan(0);
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(editor).toHaveCount(0);
  expect(await noteTitles(page)).toContain("Work 20261208 14:37");
});

test("the eraser removes ink from handwritten long details", async ({ page }) => {
  await turnOnStylusMode(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  const editor = page.getByRole("dialog", { name: "Long note" });
  await editor.getByRole("textbox", { name: "Long note title" }).fill("Sketch");
  await editor.getByRole("button", { name: "Accept title" }).click();

  const details = editor.getByRole("img", { name: "Details of the long note" });
  await expect(editor.getByRole("button", { name: "Eraser" })).toBeEnabled();
  await draw(page, details, 0.2, 0.8);
  const before = await inkPixels(details);
  expect(before).toBeGreaterThan(0);

  const eraser = editor.getByRole("button", { name: "Eraser" });
  await eraser.click();
  await expect(eraser).toHaveAttribute("aria-pressed", "true");
  await draw(page, details, 0.2, 0.5);
  const after = await inkPixels(details);
  expect(after).toBeGreaterThan(0);
  expect(after).toBeLessThan(before);
  await eraser.click();
  await expect(eraser).toHaveAttribute("aria-pressed", "false");
});

test("the long editor has a pen-thickness menu beside the eraser, sharing the setting", async ({ page }) => {
  await turnOnStylusMode(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  const editor = page.getByRole("dialog", { name: "Long note" });
  await editor.getByRole("textbox", { name: "Long note title" }).fill("Thick and thin");
  await editor.getByRole("button", { name: "Accept title" }).click();

  // One button, which opens a menu of the three thicknesses (above it), with the current one ticked.
  const penButton = editor.getByRole("button", { name: "Pen thickness" });
  await expect(penButton).toHaveAttribute("aria-haspopup", "menu");
  await expect(page.getByRole("menu", { name: "Pen thickness" })).toHaveCount(0);
  await penButton.click();
  const penMenu = page.getByRole("menu", { name: "Pen thickness" });
  const pens = penMenu.getByRole("menuitemradio");
  await expect(pens).toHaveCount(3);
  await expect(penMenu.getByRole("menuitemradio", { name: "Pen thickness 2.5px" })).toHaveAttribute("aria-checked", "true");
  await expect(penMenu.getByRole("menuitemradio", { name: "Pen thickness 1.5px" })).toHaveAttribute("aria-checked", "false");
  const penButtonBox = (await penButton.boundingBox())!;
  expect((await penMenu.boundingBox())!.y + (await penMenu.boundingBox())!.height).toBeLessThanOrEqual(penButtonBox.y);
  // Escape closes it.
  await page.keyboard.press("Escape");
  await expect(penMenu).toHaveCount(0);

  // Right of the eraser with a wider gap, and Cancel then Finish at the far right of the row.
  const eraser = editor.getByRole("button", { name: "Eraser" });
  const eraserBox = (await eraser.boundingBox())!;
  expect(Math.round(penButtonBox.x - (eraserBox.x + eraserBox.width))).toBe(16);
  const cancel = (await editor.getByRole("button", { name: "Cancel" }).boundingBox())!;
  const finish = (await editor.getByRole("button", { name: "Finish" }).boundingBox())!;
  const row = (await page.locator(".lf-finish").boundingBox())!;
  expect(Math.round(row.x + row.width - (finish.x + finish.width))).toBe(0);
  expect(cancel.x).toBeLessThan(finish.x);
  expect(finish.width).toBe(40);
  // The pages come after the pen button, with the same wider gap: "1/1" and the page menu.
  const pages = editor.getByRole("group", { name: "Pages" });
  const pagesBox = (await pages.boundingBox())!;
  expect(Math.round(pagesBox.x - (penButtonBox.x + penButtonBox.width))).toBe(16);
  await expect(pages).toHaveText("1/1");
  // Previous and Next float over the left and right edges of the handwriting, thin and tall.
  const areaBox = (await editor.locator(".lf-details").boundingBox())!;
  const previousBox = (await editor.getByRole("button", { name: "Previous page" }).boundingBox())!;
  const nextBox = (await editor.getByRole("button", { name: "Next page" }).boundingBox())!;
  expect(Math.round(previousBox.x - areaBox.x)).toBe(0);
  expect(Math.round(areaBox.x + areaBox.width - (nextBox.x + nextBox.width))).toBe(0);
  expect(previousBox.height).toBeGreaterThan(previousBox.width * 3);
  expect(nextBox.height).toBeGreaterThan(nextBox.width * 3);
  await expect(pages.getByRole("button", { name: "Page options" })).toBeVisible();
  // Print, Export, Open a tab alongside and the due date are in the "…" menu, just before Finish.
  const more = (await editor.getByRole("button", { name: "More options" }).boundingBox())!;
  expect(Math.round(finish.x - (more.x + more.width))).toBe(4);
  expect(cancel.x).toBeLessThan(more.x);
  await expect((await editorMenu(editor)).getByRole("menuitem")).toHaveText(["Print", "Export as image", "Open a tab alongside", "Set due date", "Set Waiting and Finish", "Archive and Finish"]);
  await page.keyboard.press("Escape");

  // Choosing a thickness closes the menu, turns the eraser off, and draws at it.
  await eraser.click();
  await expect(eraser).toHaveAttribute("aria-pressed", "true");
  await penButton.click();
  await penMenu.getByRole("menuitemradio", { name: "Pen thickness 4.5px" }).click();
  await expect(penMenu).toHaveCount(0);
  await expect(eraser).toHaveAttribute("aria-pressed", "false");
  await penButton.click();
  await expect(penMenu.getByRole("menuitemradio", { name: "Pen thickness 4.5px" })).toHaveAttribute("aria-checked", "true");
  // Clicking elsewhere closes it, choosing nothing.
  await editor.click({ position: { x: 5, y: 5 } });
  await expect(penMenu).toHaveCount(0);
  const details = editor.getByRole("img", { name: "Details of the long note" });
  await draw(page, details, 0.2, 0.4);
  const thick = await inkPixels(details);
  await penButton.click();
  await penMenu.getByRole("menuitemradio", { name: "Pen thickness 1.5px" }).click();
  await draw(page, details, 0.5, 0.7);
  expect((await inkPixels(details)) - thick).toBeLessThan(thick / 2);

  // It's the same setting as in Settings.
  await editor.getByRole("button", { name: "Finish" }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("radio", { name: "Pen thickness 1.5px" })).toHaveAttribute("aria-checked", "true");
});

/**
 * The colour of the most opaque ink on a canvas, between these fractions of its width, as [r, g, b]
 * (or undefined when there's none).
 */
function inkColour(canvas: Locator, from = 0, to = 1): Promise<[number, number, number] | undefined> {
  return canvas.evaluate(
    (element: HTMLCanvasElement, [from, to]: [number, number]) => {
      const left = Math.floor(element.width * from);
      const width = Math.max(1, Math.floor(element.width * to) - left);
      const data = element.getContext("2d")!.getImageData(left, 0, width, element.height).data;
      let best = -1;
      for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > (best < 0 ? 0 : data[best + 3]!)) best = i;
      return best < 0 ? undefined : [data[best]!, data[best + 1]!, data[best + 2]!];
    },
    [from, to] as [number, number],
  );
}

test("the pen menu chooses a pen colour for long notes, remembered on this device, and back to black", async ({ page }) => {
  let editor = await newHandwrittenLongForm(page, "Colours");
  const penButton = editor.getByRole("button", { name: "Pen thickness" });
  const penMenu = page.getByRole("menu", { name: "Pen thickness" });
  const details = editor.getByRole("img", { name: "Details of the long note" });

  // Black to start with, so "Black pen" is greyed out.
  await penButton.click();
  await expect(penMenu.getByRole("menuitem", { name: "Black pen" })).toBeDisabled();

  // "Pen colour…" opens a pop-up of colours (the menu closes); Cancel changes nothing.
  await penMenu.getByRole("menuitem", { name: "Pen colour…" }).click();
  await expect(penMenu).toHaveCount(0);
  const dialog = page.getByRole("dialog", { name: "Pen colour" });
  await expect(dialog.getByRole("button", { name: "Red" })).toHaveAttribute("aria-pressed", "false");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);

  // Choosing Red closes the pop-up, turns the eraser off, and draws in red.
  const eraser = editor.getByRole("button", { name: "Eraser" });
  await eraser.click();
  await penButton.click();
  await penMenu.getByRole("menuitem", { name: "Pen colour…" }).click();
  await dialog.getByRole("button", { name: "Red" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(eraser).toHaveAttribute("aria-pressed", "false");
  await draw(page, details, 0.2, 0.4);
  expect(await inkColour(details)).toEqual([0xd0, 0x31, 0x2d]);

  // It's remembered on this device, ticked in the pop-up.
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(editor).toHaveCount(0);
  await page.reload();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  editor = page.getByRole("dialog", { name: "Long note" });
  await editor.getByRole("textbox", { name: "Long note title" }).fill("Still red");
  await editor.getByRole("button", { name: "Accept title" }).click();
  await expect(editor.getByRole("button", { name: "Pen thickness" })).toBeEnabled();
  await editor.getByRole("button", { name: "Pen thickness" }).click();
  await expect(penMenu.getByRole("menuitem", { name: "Black pen" })).toBeEnabled();
  await penMenu.getByRole("menuitem", { name: "Pen colour…" }).click();
  await expect(dialog.getByRole("button", { name: "Red" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await draw(page, details, 0.2, 0.4);
  expect(await inkColour(details)).toEqual([0xd0, 0x31, 0x2d]);

  // "Black pen" sets it back to black.
  await editor.getByRole("button", { name: "Pen thickness" }).click();
  await penMenu.getByRole("menuitem", { name: "Black pen" }).click();
  await expect(penMenu).toHaveCount(0);
  await draw(page, details, 0.5, 0.7);
  expect(await inkColour(details, 0.55, 0.65)).toEqual([0, 0, 0]);
});

/** How many fully opaque pixels of exactly this colour a canvas has. */
function pixelsOf(canvas: Locator, [r, g, b]: [number, number, number]): Promise<number> {
  return canvas.evaluate(
    (element: HTMLCanvasElement, [r, g, b]: [number, number, number]) => {
      const data = element.getContext("2d")!.getImageData(0, 0, element.width, element.height).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] === r && data[i + 1] === g && data[i + 2] === b && data[i + 3] === 255) count++;
      return count;
    },
    [r, g, b] as [number, number, number],
  );
}

test("the pen menu's highlighter draws thick lines behind the writing, until the pen is chosen again", async ({ page }) => {
  const editor = await newHandwrittenLongForm(page, "Highlights");
  const penButton = editor.getByRole("button", { name: "Pen thickness" });
  const penMenu = page.getByRole("menu", { name: "Pen thickness" });
  const details = editor.getByRole("img", { name: "Details of the long note" });
  await expect(penButton).toBeEnabled();
  await draw(page, details, 0.2, 0.6);
  const black = await pixelsOf(details, [0, 0, 0]);
  expect(black).toBeGreaterThan(0);

  // "Highlighter…" opens a pop-up of light colours; choosing one turns the highlighter on.
  await penButton.click();
  await expect(penMenu.getByRole("menuitemcheckbox", { name: "Highlighter…" })).toHaveAttribute("aria-checked", "false");
  await penMenu.getByRole("menuitemcheckbox", { name: "Highlighter…" }).click();
  const dialog = page.getByRole("dialog", { name: "Highlighter colour" });
  await dialog.getByRole("button", { name: "Yellow" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(penButton).toHaveAttribute("title", "Highlighter");

  // Highlighting over the line leaves every bit of the line as it was: the highlight goes behind it.
  await draw(page, details, 0.1, 0.7);
  const yellow = await pixelsOf(details, [0xff, 0xf1, 0x76]);
  expect(yellow).toBeGreaterThan(black);
  expect(await pixelsOf(details, [0, 0, 0])).toBe(black);
  // Thick: the highlight is much taller than the 2.5px line.
  const tall = await details.evaluate((element: HTMLCanvasElement) => {
    const data = element.getContext("2d")!.getImageData(Math.floor(element.width * 0.65), 0, 1, element.height).data;
    let count = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) count++;
    return count;
  });
  expect(tall).toBeGreaterThan(25);

  // In the menu it's ticked, not the thickness; choosing a thickness goes back to the pen.
  await penButton.click();
  await expect(penMenu.getByRole("menuitemcheckbox", { name: "Highlighter…" })).toHaveAttribute("aria-checked", "true");
  await expect(penMenu.getByRole("menuitemradio", { name: "Pen thickness 2.5px" })).toHaveAttribute("aria-checked", "false");
  await penMenu.getByRole("menuitemradio", { name: "Pen thickness 2.5px" }).click();
  await expect(penButton).toHaveAttribute("title", "Pen thickness: 2.5px");
  // The pen draws on top of the highlight.
  await draw(page, details, 0.62, 0.68);
  expect(await pixelsOf(details, [0, 0, 0])).toBeGreaterThan(black);
});

test("the pen colour doesn't apply to regular notes' handwritten titles", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("nwsnotes.penColour", "#1f5fd1"));
  await page.reload();
  await turnOnStylusMode(page);
  const pad = addArea(page).getByRole("img", { name: "Writing area for a new note" });
  await draw(page, pad);
  expect(await inkColour(pad)).toEqual([0, 0, 0]);
  // While a long note's details are in blue.
  await addArea(page).getByRole("button", { name: "Clear" }).click();
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  const editor = page.getByRole("dialog", { name: "Long note" });
  await editor.getByRole("textbox", { name: "Long note title" }).fill("Blue");
  await editor.getByRole("button", { name: "Accept title" }).click();
  // Ready to write in once the pen button is enabled.
  await expect(editor.getByRole("button", { name: "Pen thickness" })).toBeEnabled();
  const details = editor.getByRole("img", { name: "Details of the long note" });
  await draw(page, details);
  expect(await inkColour(details)).toEqual([0x1f, 0x5f, 0xd1]);
});

test("with a handwritten long note open, the add area is collapsed and can't be expanded", async ({ page }) => {
  await turnOnStylusMode(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  const editor = page.getByRole("dialog", { name: "Long note" });
  await expect(addArea(page)).not.toHaveClass(/\bfull\b/);
  await expect(page.getByRole("button", { name: "Show all tags" })).toBeDisabled();
  // The editor reaches down to the collapsed area, giving the canvas more room.
  const editorBox = (await editor.boundingBox())!;
  const areaBox = (await addArea(page).boundingBox())!;
  expect(Math.abs(editorBox.y + editorBox.height - areaBox.y)).toBeLessThan(2);
  expect(areaBox.height).toBe(150);

  // Closing it brings back the expanded area, as it was.
  await editor.getByRole("button", { name: "Cancel" }).click();
  await expect(editor).toHaveCount(0);
  await expect(addArea(page)).toHaveClass(/\bfull\b/);
});

test("the pen thickness setting draws thicker or thinner lines", async ({ page }) => {
  await turnOnStylusMode(page);
  const pad = addArea(page).getByRole("img", { name: "Writing area for a new note" });

  /** The ink of one line drawn at this thickness. */
  async function lineAt(width: string): Promise<number> {
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("radio", { name: `Pen thickness ${width}` }).click();
    await expect(page.getByRole("radio", { name: `Pen thickness ${width}` })).toHaveAttribute("aria-checked", "true");
    await page.getByRole("link", { name: "← Notes" }).click();
    await draw(page, pad);
    const ink = await inkPixels(pad);
    await addArea(page).getByRole("button", { name: "Clear" }).click();
    return ink;
  }

  const thin = await lineAt("1.5px");
  const thick = await lineAt("4.5px");
  expect(thick).toBeGreaterThan(thin * 2);
});

test("handwritten long details can be exported as an image, shared or downloaded", async ({ page }) => {
  await turnOnStylusMode(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  const editor = page.getByRole("dialog", { name: "Long note" });
  await editor.getByRole("textbox", { name: "Long note title" }).fill("Garden: plan?");
  await editor.getByRole("button", { name: "Accept title" }).click();
  const exportItem = () => editorMenuItem(editor, "Export as image");
  // Nothing written yet.
  await expect(await exportItem()).toBeDisabled();
  await expect(await exportItem()).toHaveAttribute("title", "Nothing has been written yet");
  await page.keyboard.press("Escape");
  await draw(page, editor.getByRole("img", { name: "Details of the long note" }), 0.2, 0.6);
  await expect(await exportItem()).toBeEnabled();
  await page.keyboard.press("Escape");

  const today = await page.evaluate(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });

  // Where files can be shared (Android), the share sheet gets the image.
  await page.evaluate(() => {
    const shared = window as unknown as { shared?: { name: string; type: string; corner: number[]; inked: boolean } };
    navigator.canShare = () => true;
    navigator.share = async (data?: ShareData) => {
      const file = data!.files![0]!;
      const image = await createImageBitmap(file);
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      let inked = false;
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i]! < 100 && pixels[i + 3] === 255) inked = true;
      shared.shared = { name: file.name, type: file.type, corner: Array.from(pixels.slice(0, 4)), inked };
    };
  });
  await (await exportItem()).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: unknown }).shared)).toEqual({
    name: `Garden plan ${today}.png`,
    type: "image/png",
    // Black ink on white, not on a transparent background.
    corner: [255, 255, 255, 255],
    inked: true,
  });

  // Elsewhere, it's downloaded.
  await page.evaluate(() => {
    (navigator as { canShare?: unknown }).canShare = undefined;
  });
  const download = page.waitForEvent("download");
  await (await exportItem()).click();
  expect((await download).suggestedFilename()).toBe(`Garden plan ${today}.png`);
});


/** Like inkPixels, but -1 while a freshly made canvas hasn't been sized yet, so it can be polled. */
const inkPixelsOrUnsized = (canvas: Locator) => inkPixels(canvas).catch(() => -1);

/** The long editor's page counter, e.g. "2/5". */
const pageCount = (page: Page) => page.getByRole("dialog", { name: "Long note" }).locator(".lf-page-count");

/** Opens the page menu and chooses one of its options. */
async function pageMenu(page: Page, option: string) {
  const editor = page.getByRole("dialog", { name: "Long note" });
  await editor.getByRole("button", { name: "Page options" }).click();
  await page.getByRole("menu", { name: "Page options" }).getByRole("menuitem", { name: option, exact: true }).click();
}

/** Starts a new handwritten long note with this title, ready to write on. */
async function newHandwrittenLongForm(page: Page, title: string) {
  await turnOnStylusMode(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  const editor = page.getByRole("dialog", { name: "Long note" });
  await editor.getByRole("textbox", { name: "Long note title" }).fill(title);
  await editor.getByRole("button", { name: "Accept title" }).click();
  return editor;
}

test("handwritten long details can have several pages, added, turned and deleted", async ({ page }) => {
  const editor = await newHandwrittenLongForm(page, "Garden pages");
  const details = editor.getByRole("img", { name: "Details of the long note" });
  const previous = editor.getByRole("button", { name: "Previous page" });
  const next = editor.getByRole("button", { name: "Next page" });
  await expect(pageCount(page)).toHaveText("1/1");
  await expect(previous).toBeDisabled();
  await draw(page, details, 0.2, 0.6);
  const firstInk = await inkPixels(details);
  expect(firstInk).toBeGreaterThan(0);

  // Next on the last page adds a blank page and turns to it, without asking.
  await next.click();
  await expect(pageCount(page)).toHaveText("2/2");
  await expect(details).toHaveCount(1);
  expect(await inkPixels(details)).toBe(0);
  await draw(page, details, 0.3, 0.4);
  const secondInk = await inkPixels(details);
  expect(secondInk).toBeGreaterThan(0);
  expect(secondInk).toBeLessThan(firstInk);

  // Turning back shows the first page as it was.
  await previous.click();
  await expect(pageCount(page)).toHaveText("1/2");
  expect(await inkPixels(details)).toBe(firstInk);

  // The menu: Previous is greyed out on the first page; Next and adding a page in the middle.
  await editor.getByRole("button", { name: "Page options" }).click();
  const menu = page.getByRole("menu", { name: "Page options" });
  await expect(menu.getByRole("menuitem", { name: "Previous page", exact: true })).toBeDisabled();
  await menu.getByRole("menuitem", { name: "Add page after this one" }).click();
  await expect(menu).toBeHidden();
  await expect(pageCount(page)).toHaveText("2/3");
  expect(await inkPixels(details)).toBe(0);
  await pageMenu(page, "Next page");
  await expect(pageCount(page)).toHaveText("3/3");
  expect(await inkPixels(details)).toBe(secondInk);

  // Every page is saved, blank ones included, and comes back when the note is opened again.
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(editor).toBeHidden();
  const saved = (await (await page.request.get("/api/notes")).json()) as { notes: { titleText?: string; detailsImage?: string; detailsMorePages?: string[] }[] };
  const note = saved.notes.find((n) => n.titleText === "Garden pages")!;
  expect(note.detailsImage).toMatch(/^data:image\/png;base64,/);
  expect(note.detailsMorePages).toHaveLength(2);
  expect(note.detailsMorePages![0]).toBe("");
  expect(note.detailsMorePages![1]).toMatch(/^data:image\/png;base64,/);
  // Its "Long" pill counts the pages, blank ones included, with a page icon after the number.
  const longPill = noteRow(page, "Garden pages").locator(".pills li.long-form");
  await expect(longPill).toHaveText("Long (3)");
  await expect(longPill.locator("svg.pill-icon.end")).toHaveCount(1);
  await expect(longPill.getByRole("button", { name: "Long (3 pages)" })).toBeVisible();

  await noteRow(page, "Garden pages").getByRole("button", { name: "Edit note" }).click();
  await expect(pageCount(page)).toHaveText("1/3");
  await expect.poll(() => inkPixels(details)).toBeGreaterThan(0);

  // Deleting a page asks first, then shows the page before it.
  await next.click();
  await next.click();
  await expect(pageCount(page)).toHaveText("3/3");
  await pageMenu(page, "Delete this page");
  const confirm = page.locator("dialog.confirm-dialog").filter({ hasText: "Delete this page?" });
  await confirm.getByRole("button", { name: "No" }).click();
  await expect(pageCount(page)).toHaveText("3/3");
  await pageMenu(page, "Delete this page");
  await confirm.getByRole("button", { name: "Yes" }).click();
  await expect(pageCount(page)).toHaveText("2/2");
  expect(await inkPixels(details)).toBe(0);

  // Deleting the first page shows the new first page.
  await previous.click();
  await pageMenu(page, "Delete this page");
  await confirm.getByRole("button", { name: "Yes" }).click();
  await expect(pageCount(page)).toHaveText("1/1");
  expect(await inkPixels(details)).toBe(0);

  // Deleting the only page clears it, leaving one blank page.
  await draw(page, details, 0.2, 0.6);
  expect(await inkPixels(details)).toBeGreaterThan(0);
  await pageMenu(page, "Delete this page");
  await confirm.getByRole("button", { name: "Yes" }).click();
  await expect(pageCount(page)).toHaveText("1/1");
  expect(await inkPixels(details)).toBe(0);

  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(editor).toBeHidden();
  const after = (await (await page.request.get("/api/notes")).json()) as { notes: { titleText?: string; detailsImage?: string; detailsMorePages?: string[] }[] };
  const one = after.notes.find((n) => n.titleText === "Garden pages")!;
  expect(one.detailsImage).toBe("");
  expect(one.detailsMorePages).toBeUndefined();
});

test("handwritten long details have at most 10 pages", async ({ page }) => {
  const editor = await newHandwrittenLongForm(page, "Ten pages");
  for (let i = 2; i <= 10; i++) {
    await pageMenu(page, "Add page after this one");
    await expect(pageCount(page)).toHaveText(`${i}/${i}`);
  }
  const next = editor.getByRole("button", { name: "Next page" });
  await expect(next).toBeDisabled();
  await expect(next).toHaveAttribute("title", "10 pages is the most a note can have");
  await editor.getByRole("button", { name: "Page options" }).click();
  const menu = page.getByRole("menu", { name: "Page options" });
  await expect(menu.getByRole("menuitem", { name: "Add page after this one" })).toBeDisabled();
  await expect(menu.getByRole("menuitem", { name: "Next page", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  // In the middle, Next turns the page, but there's still no adding one.
  await editor.getByRole("button", { name: "Previous page" }).click();
  await expect(pageCount(page)).toHaveText("9/10");
  await expect(next).toBeEnabled();
  await editor.getByRole("button", { name: "Page options" }).click();
  await expect(menu.getByRole("menuitem", { name: "Add page after this one" })).toBeDisabled();
  await page.keyboard.press("Escape");

  // The server refuses an 11th page too.
  const notes = (await (await page.request.get("/api/notes")).json()) as { notes: { id: number; titleText?: string; tagIds: number[] }[] };
  const note = notes.notes.find((n) => n.titleText === "Ten pages")!;
  const response = await page.request.put(`/api/notes/${note.id}`, {
    data: { titleText: "Ten pages", tagIds: [], detailsImage: "", detailsMorePages: Array(10).fill("") },
  });
  expect(response.status()).toBe(400);
  expect((await response.json()).error).toBe("The handwritten details have 11 pages; the most is 10.");
});

test("on a narrow screen, the pen thickness button is hidden, and Finish stays on the screen", async ({ page }) => {
  const editor = await newHandwrittenLongForm(page, "Narrow");
  await expect(editor.getByRole("button", { name: "Next page" })).toBeVisible();
  const pens = editor.getByRole("button", { name: "Pen thickness" });
  // A little narrower: the page buttons over the handwriting stay, and so do the pens.
  await page.setViewportSize({ width: 520, height: 800 });
  await expect(editor.getByRole("button", { name: "Next page" })).toBeVisible();
  await expect(editor.getByRole("button", { name: "Previous page" })).toBeVisible();
  await expect(editor.getByRole("button", { name: "Page options" })).toBeVisible();
  await expect(pens).toBeVisible();
  const more = editor.getByRole("button", { name: "More options" });
  await expect(more).toBeVisible();
  const finishWide = (await editor.getByRole("button", { name: "Finish" }).boundingBox())!;
  expect(finishWide.x + finishWide.width).toBeLessThanOrEqual(520);
  // Narrower still (a phone): the pens and the "…" menu stay.
  await page.setViewportSize({ width: 420, height: 800 });
  await expect(more).toBeVisible();
  await expect(pens).toBeVisible();
  const finishPhone = (await editor.getByRole("button", { name: "Finish" }).boundingBox())!;
  expect(finishPhone.x + finishPhone.width).toBeLessThanOrEqual(420);
  // Narrowest: the pens go too.
  await page.setViewportSize({ width: 300, height: 800 });
  await expect(pens).toBeHidden();
  await expect(editor.getByRole("button", { name: "Eraser" })).toBeVisible();
  await expect(editor.getByRole("button", { name: "Page options" })).toBeVisible();
  await expect(pageCount(page)).toHaveText("1/1");
  // Everything still fits: Finish is on the screen.
  const finish = (await editor.getByRole("button", { name: "Finish" }).boundingBox())!;
  expect(finish.x + finish.width).toBeLessThanOrEqual(300);
});

test("in stylus mode, a typed long note's details are locked by a padlock left of Finish until it's opened", async ({ page }) => {
  const response = await page.request.post("/api/notes", { data: { titleText: "Shopping list", tagIds: [2], detailsText: "Bread" } });
  expect(response.status(), await response.text()).toBe(201);
  const editor = page.getByRole("dialog", { name: "Long note" });
  const padlock = editor.getByRole("button", { name: "Unlock the details for typing" });
  const details = editor.getByRole("textbox", { name: "Details" });

  // Outside stylus mode there's no padlock, and the details can be typed in straight away.
  await page.reload();
  await noteRow(page, "Shopping list").getByRole("button", { name: "Edit note" }).click();
  await expect(details).toHaveValue("Bread");
  await expect(padlock).toHaveCount(0);
  await expect(details).not.toHaveAttribute("readonly", "");
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(editor).toHaveCount(0);

  // In stylus mode: closed to start with, just left of the "…" menu and Finish, and the details can't be typed in.
  await turnOnStylusMode(page);
  await noteRow(page, "Shopping list").getByRole("button", { name: "Edit note" }).click();
  await expect(padlock).toHaveAttribute("aria-pressed", "false");
  await expect(padlock.locator("svg")).toHaveClass(/fa-lock\b/);
  const padlockBox = (await padlock.boundingBox())!;
  const moreBox = (await editor.getByRole("button", { name: "More options" }).boundingBox())!;
  expect(padlockBox.x + padlockBox.width).toBeLessThanOrEqual(moreBox.x);
  expect(moreBox.x - (padlockBox.x + padlockBox.width)).toBeLessThan(10);
  await expect(details).toHaveAttribute("readonly", "");
  await details.click();
  await page.keyboard.type(" and milk");
  await expect(details).toHaveValue("Bread");

  // Opening it lets the details be typed in; closing it locks them again.
  await padlock.click();
  await expect(padlock).toHaveAttribute("aria-pressed", "true");
  await expect(padlock.locator("svg")).toHaveClass(/fa-lock-open/);
  await expect(details).not.toHaveAttribute("readonly", "");
  await details.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" and milk");
  await expect(details).toHaveValue("Bread and milk");
  await padlock.click();
  await expect(details).toHaveAttribute("readonly", "");
});

test("exporting several pages gives one long image, with blank pages left out", async ({ page }) => {
  const editor = await newHandwrittenLongForm(page, "Long export");
  const details = editor.getByRole("img", { name: "Details of the long note" });
  await page.evaluate(() => {
    const win = window as unknown as { heights: number[] };
    win.heights = [];
    navigator.canShare = () => true;
    navigator.share = async (data?: ShareData) => {
      const image = await createImageBitmap(data!.files![0]!);
      win.heights.push(image.height);
    };
  });
  const heights = () => page.evaluate(() => (window as unknown as { heights: number[] }).heights);
  await draw(page, details, 0.2, 0.6);
  await (await editorMenuItem(editor, "Export as image")).click();
  await expect.poll(heights).toHaveLength(1);
  const [one] = await heights();

  // A blank page adds nothing; a second written page goes underneath the first.
  await pageMenu(page, "Add page after this one");
  await (await editorMenuItem(editor, "Export as image")).click();
  await expect.poll(heights).toHaveLength(2);
  expect((await heights())[1]).toBe(one);
  await pageMenu(page, "Add page after this one");
  await draw(page, details, 0.2, 0.6);
  await (await editorMenuItem(editor, "Export as image")).click();
  await expect.poll(heights).toHaveLength(3);
  expect((await heights())[2]).toBe(one! * 2 + 32);
});

/** The width and height, in pixels, of the first page of this note's saved handwritten details. */
async function savedDetailsSize(page: Page, title: string): Promise<{ width: number; height: number }> {
  const saved = (await (await page.request.get("/api/notes")).json()) as { notes: { titleText?: string; detailsImage?: string }[] };
  const image = saved.notes.find((n) => n.titleText === title)!.detailsImage!;
  expect(image).toMatch(/^data:image\/png;base64,/);
  return page.evaluate(async (src) => {
    const element = new Image();
    element.src = src;
    await element.decode();
    return { width: element.naturalWidth, height: element.naturalHeight };
  }, image);
}

/** Whether there's ink on the canvas around this point (as fractions of its width and height). */
function inkAt(canvas: Locator, fx: number, fy: number): Promise<boolean> {
  return canvas.evaluate(
    (element: HTMLCanvasElement, [x, y]) => {
      const left = Math.max(0, Math.round(element.width * x) - 3);
      const top = Math.max(0, Math.round(element.height * y) - 3);
      const data = element.getContext("2d")!.getImageData(left, top, 7, 7).data;
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) return true;
      return false;
    },
    [fx, fy] as [number, number],
  );
}

test("handwriting isn't cut off when the details get narrower: it's shown smaller, and saved at full size", async ({ page }) => {
  // The tablet turned sideways.
  await page.setViewportSize({ width: 1024, height: 768 });
  const editor = await newHandwrittenLongForm(page, "Turned upright");
  const details = editor.getByRole("img", { name: "Details of the long note" });
  const scaleLabel = editor.locator(".stylus-pad-scale");
  // Writing right across, to near the right-hand edge.
  await draw(page, details, 0.05, 0.95);
  const wideCanvas = await details.evaluate((element: HTMLCanvasElement) => element.width);
  await expect(scaleLabel).toBeHidden();

  // Turned upright, before it's saved: all of it is still there, shown smaller.
  await page.setViewportSize({ width: 500, height: 900 });
  await expect(scaleLabel).toBeVisible();
  await expect(scaleLabel).toHaveText(/^\d+%$/);
  const narrowCanvas = await details.evaluate((element: HTMLCanvasElement) => element.width);
  expect(narrowCanvas).toBeLessThan(wideCanvas * 0.6);
  // The line's right-hand end is still on the canvas, near its right-hand edge.
  const rightmostInk = await details.evaluate((element: HTMLCanvasElement) => {
    const data = element.getContext("2d")!.getImageData(0, 0, element.width, element.height).data;
    let right = -1;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) right = Math.max(right, ((i - 3) / 4) % element.width);
    return right / element.width;
  });
  expect(rightmostInk).toBeGreaterThan(0.85);

  // What's saved is the whole line, at the size it was written: wider than the narrow canvas.
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(editor).toBeHidden();
  const first = await savedDetailsSize(page, "Turned upright");
  expect(first.width).toBeGreaterThan(wideCanvas * 0.85);
  expect(first.width).toBeGreaterThan(narrowCanvas);

  // Opened again on the narrow screen and written on: it isn't shrunk to fit when saved.
  await noteRow(page, "Turned upright").getByRole("button", { name: "Edit note" }).click();
  await expect(editor).toBeVisible();
  await expect(scaleLabel).toBeVisible();
  await expect.poll(() => inkPixels(details)).toBeGreaterThan(0);
  const narrowScale = parseInt((await scaleLabel.textContent())!, 10);
  await draw(page, details, 0.1, 0.3);
  // The new stroke is where the pointer was, though the page is shown smaller.
  expect(await inkAt(details, 0.3, 0.5)).toBe(true);
  expect(await inkAt(details, 0.2, 0.5)).toBe(true);
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(editor).toBeHidden();
  const second = await savedDetailsSize(page, "Turned upright");
  expect(second.width).toBeGreaterThanOrEqual(first.width);

  // Back on the wide screen, it's shown larger. (Not necessarily full size: the second stroke went
  // halfway down the tall narrow canvas, which is lower on the page than the short wide canvas reaches.)
  await page.setViewportSize({ width: 1024, height: 768 });
  await noteRow(page, "Turned upright").getByRole("button", { name: "Edit note" }).click();
  await expect(editor).toBeVisible();
  await expect.poll(() => inkPixels(details)).toBeGreaterThan(0);
  await expect
    .poll(async () => ((await scaleLabel.isVisible()) ? parseInt((await scaleLabel.textContent())!, 10) : 100))
    .toBeGreaterThan(narrowScale);
});

test("handwriting that fits is shown full size, after a narrower window and back", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const editor = await newHandwrittenLongForm(page, "Fits");
  const details = editor.getByRole("img", { name: "Details of the long note" });
  const scaleLabel = editor.locator(".stylus-pad-scale");
  await draw(page, details, 0.05, 0.4);
  const before = await inkPixels(details);
  // Narrower, but still wide enough for the writing: nothing changes.
  await page.setViewportSize({ width: 800, height: 768 });
  await expect(scaleLabel).toBeHidden();
  // Too narrow: shown smaller; and back, full size and exactly as it was.
  await page.setViewportSize({ width: 400, height: 768 });
  await expect(scaleLabel).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(scaleLabel).toBeHidden();
  expect(await inkPixels(details)).toBe(before);
});

test("a handwritten long note holds the add area at the short height, unless it's already lower", async ({ page }) => {
  const created = await page.request.post("/api/notes", { data: { titleText: "Sketchbook", tagIds: [], detailsImage: "" } });
  expect(created.ok()).toBe(true);
  const height = () => addArea(page).evaluate((element) => Math.round(element.getBoundingClientRect().height));
  await openNotes(page);
  const editor = page.getByRole("dialog", { name: "Long note" });
  // From the tall area, it's held at the short height (150px) while the note is open, and comes back after.
  await page.getByRole("button", { name: "Show all tags" }).click();
  expect(await height()).toBe(250);
  await noteRow(page, "Sketchbook").getByRole("button", { name: "Edit note" }).click();
  await expect(editor).toBeVisible();
  expect(await height()).toBe(150);
  await expect(page.getByRole("button", { name: "Show all tags" })).toBeDisabled();
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(editor).toHaveCount(0);
  expect(await height()).toBe(250);
  // Dragged lower than that, it keeps the height it has.
  await page.evaluate(() => localStorage.setItem("nwsnotes.addAreaHeight", "120"));
  await page.reload();
  await expect(noteRow(page, "Sketchbook")).toBeVisible();
  expect(await height()).toBe(120);
  await noteRow(page, "Sketchbook").getByRole("button", { name: "Edit note" }).click();
  await expect(editor).toBeVisible();
  expect(await height()).toBe(120);
});

type SavedNote = { id: number; parentId?: number | null; titleText?: string; detailsImage?: string; detailsMorePages?: string[]; tagIds: number[] };
async function savedNotes(page: Page): Promise<SavedNote[]> {
  return ((await (await page.request.get("/api/notes")).json()) as { notes: SavedNote[] }).notes;
}

test("extracting the only page to a new note leaves the source note with one blank page", async ({ page }) => {
  const editor = await newHandwrittenLongForm(page, "Only page");
  const details = editor.getByRole("img", { name: "Details of the long note" });
  await draw(page, details, 0.2, 0.6);
  expect(await inkPixels(details)).toBeGreaterThan(0);
  await pageMenu(page, "Extract this page to a new note");
  const ask = page.getByRole("dialog", { name: "Title of the new note" });
  await ask.getByRole("textbox").fill("Taken out");
  await ask.getByRole("button", { name: "Create note" }).click();
  await expect(ask).toBeHidden();
  await expect(pageCount(page)).toHaveText("1/1");
  // The page is a fresh blank canvas, which takes a moment to be sized.
  await expect.poll(() => inkPixelsOrUnsized(details)).toBe(0);
  await expect.poll(async () => (await savedNotes(page)).find((n) => n.titleText === "Taken out")?.detailsImage).toMatch(/^data:image\/png;base64,/);
  await expect.poll(async () => (await savedNotes(page)).find((n) => n.titleText === "Only page")?.detailsImage).toBe("");
});

test("Save and set parent saves the extracted note, then asks for its parent", async ({ page }) => {
  const editor = await newHandwrittenLongForm(page, "Source note");
  const details = editor.getByRole("img", { name: "Details of the long note" });
  await draw(page, details, 0.2, 0.6);
  await pageMenu(page, "Extract this page to a new note");
  const ask = page.getByRole("dialog", { name: "Title of the new note" });
  await ask.getByRole("textbox").fill("Child page");
  await ask.getByRole("button", { name: "Save and set parent" }).click();
  await expect(ask).toBeHidden();
  // The note is saved, and the Parent pop-up for it opens.
  const parents = page.getByRole("dialog", { name: "Parent note" });
  await expect(parents).toBeVisible();
  await expect.poll(async () => (await savedNotes(page)).find((n) => n.titleText === "Child page")?.detailsImage).toMatch(/^data:image\/png;base64,/);
  expect((await savedNotes(page)).find((n) => n.titleText === "Child page")!.parentId ?? null).toBeNull();
  // The new note can't be its own parent; the source note can.
  await expect(parents.getByRole("checkbox", { name: "Child page" })).toBeDisabled();
  await parents.getByRole("checkbox", { name: "Source note" }).check();
  await parents.getByRole("button", { name: "Set Parent" }).click();
  await expect(parents).toBeHidden();
  await expect.poll(async () => {
    const notes = await savedNotes(page);
    return notes.find((n) => n.titleText === "Child page")?.parentId === notes.find((n) => n.titleText === "Source note")?.id;
  }).toBe(true);
});

test("the page menu adds a page before, switches pages, and extracts a page to a new or another note", async ({ page }) => {
  const editor = await newHandwrittenLongForm(page, "Source pages");
  const details = editor.getByRole("img", { name: "Details of the long note" });
  const menu = page.getByRole("menu", { name: "Page options" });
  const open = () => editor.getByRole("button", { name: "Page options" }).click();

  // One page: nothing to switch, but it can still be extracted (the note is left with a blank page).
  await open();
  await expect(menu.getByRole("menuitem", { name: "Switch with next page" })).toHaveCount(0);
  await expect(menu.getByRole("menuitem", { name: "Switch with previous page" })).toHaveCount(0);
  await expect(menu.getByRole("menuitem", { name: "Extract this page to a new note" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Extract this page to another note" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Page 1 has writing; adding a page before it puts a blank one first and shows it.
  await draw(page, details, 0.2, 0.6);
  const ink = await inkPixels(details);
  await pageMenu(page, "Add page before this one");
  await expect(pageCount(page)).toHaveText("1/2");
  expect(await inkPixels(details)).toBe(0);

  // Switching with the next page moves the blank page back, and the view goes with it.
  await open();
  await expect(menu.getByRole("menuitem", { name: "Switch with previous page" })).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "Switch with next page" }).click();
  await expect(pageCount(page)).toHaveText("2/2");
  expect(await inkPixels(details)).toBe(0);
  await open();
  await expect(menu.getByRole("menuitem", { name: "Switch with next page" })).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "Switch with previous page" }).click();
  await expect(pageCount(page)).toHaveText("1/2");
  expect(await inkPixels(details)).toBe(0);
  await pageMenu(page, "Next page");
  expect(await inkPixels(details)).toBe(ink);

  // Extract the written page into a new note.
  await pageMenu(page, "Extract this page to a new note");
  const ask = page.getByRole("dialog", { name: "Title of the new note" });
  await ask.getByRole("textbox").fill("Extracted");
  // The tags start as the source note's (none here), and can be changed in the dialog.
  const askTags = ask.getByRole("group", { name: "Tags of the new note" });
  await askTags.getByRole("button", { name: "Area" }).click();
  await ask.getByRole("group", { name: "Area", exact: true }).getByRole("button", { name: "Work" }).click();
  await expect(askTags.getByRole("button", { name: "Work" })).toBeVisible();
  await ask.getByRole("button", { name: "Create note" }).click();
  await expect(ask).toBeHidden();
  await expect(pageCount(page)).toHaveText("1/1");
  await expect.poll(async () => (await savedNotes(page)).find((n) => n.titleText === "Extracted")?.detailsImage).toMatch(/^data:image\/png;base64,/);
  let notes = await savedNotes(page);
  const source = notes.find((n) => n.titleText === "Source pages")!;
  const extracted = notes.find((n) => n.titleText === "Extracted")!;
  // The new note got the tag chosen in the dialog, not the source note's.
  expect(extracted.tagIds).toHaveLength(source.tagIds.length + 1);
  expect(extracted.tagIds).toEqual(expect.arrayContaining(source.tagIds));
  await expect.poll(async () => (await savedNotes(page)).find((n) => n.titleText === "Source pages")?.detailsImage).toBe("");

  // Extract another page into the existing note.
  await draw(page, details, 0.2, 0.7);
  await pageMenu(page, "Add page after this one");
  await pageMenu(page, "Previous page");
  await pageMenu(page, "Extract this page to another note");
  const choose = page.getByRole("dialog", { name: "Add this page to" });
  await expect(choose.getByText("Source pages")).toHaveCount(0);
  await choose.getByRole("radio", { name: /Extracted/ }).check();
  await choose.getByRole("button", { name: "Add page" }).click();
  await expect(choose).toBeHidden();
  await expect(pageCount(page)).toHaveText("1/1");
  await expect.poll(async () => (await savedNotes(page)).find((n) => n.titleText === "Extracted")?.detailsMorePages).toHaveLength(1);
  notes = await savedNotes(page);
  expect(notes.find((n) => n.titleText === "Extracted")!.detailsMorePages![0]).toMatch(/^data:image\/png;base64,/);

  // The only page can go to another note too, leaving this one with a blank page.
  await draw(page, details, 0.2, 0.5);
  await pageMenu(page, "Extract this page to another note");
  await choose.getByRole("radio", { name: /Extracted/ }).check();
  await choose.getByRole("button", { name: "Add page" }).click();
  await expect(choose).toBeHidden();
  await expect(pageCount(page)).toHaveText("1/1");
  await expect.poll(() => inkPixelsOrUnsized(details)).toBe(0);
  await expect.poll(async () => (await savedNotes(page)).find((n) => n.titleText === "Extracted")?.detailsMorePages).toHaveLength(2);
  await expect.poll(async () => (await savedNotes(page)).find((n) => n.titleText === "Source pages")?.detailsImage).toBe("");
});

test("Print prints the title and every handwritten page with writing, packed together", async ({ page }) => {
  const editor = await newHandwrittenLongForm(page, "Garden print");
  await page.evaluate(() => {
    window.print = () => {};
  });
  await draw(page, editor.getByRole("img", { name: "Details of the long note" }), 0.2, 0.6);
  // A blank second page, then a third with writing.
  await editor.getByRole("button", { name: "Next page" }).click();
  await editor.getByRole("button", { name: "Next page" }).click();
  await expect(pageCount(page)).toHaveText("3/3");
  await draw(page, editor.getByRole("img", { name: "Details of the long note" }), 0.3, 0.5);

  await (await editorMenuItem(editor, "Print")).click();
  await page.emulateMedia({ media: "print" });
  const view = page.getByTestId("print-view");
  await expect(view.getByRole("heading", { name: "Garden print" })).toBeVisible();
  const pages = view.locator("canvas");
  await expect(pages).toHaveCount(2);
  for (const printed of await pages.all()) {
    await expect(printed).toBeVisible();
    expect(await inkPixels(printed)).toBeGreaterThan(0);
  }
  // One under the other, with no sheet each.
  const first = (await pages.nth(0).boundingBox())!;
  const second = (await pages.nth(1).boundingBox())!;
  expect(second.y).toBeGreaterThan(first.y + first.height - 1);
  expect(second.y - (first.y + first.height)).toBeLessThan(30);
  // The editor itself isn't printed.
  await expect(editor).toBeHidden();
});
