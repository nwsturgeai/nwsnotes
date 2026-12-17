import type { Locator, Page } from "@playwright/test";
import { expect, noteRow, openNotes, test } from "./fixtures";

/*
 * The long editor's colour pane (Specs/long-form.md, "The colour pane"): why the note isn't white in the
 * notes list, in that colour. The seed's Holiday plans (7) is long, Active, tagged Home (hue 120); Ideas (3)
 * has no hue.
 */

const HOLIDAY_PLANS = 7;
const IDEAS = 3;

const editor = (page: Page) => page.getByRole("dialog", { name: "Long note" });
const pane = (page: Page) => editor(page).getByTestId("long-note-colour");

/** Whether the pane is shown: it's in the row, not wrapped onto its slot's hidden second line. */
async function paneShown(page: Page): Promise<boolean> {
  if ((await pane(page).count()) === 0) return false;
  const box = (await pane(page).boundingBox())!;
  const slot = (await editor(page).locator(".lf-colour-slot").boundingBox())!;
  return box.y >= slot.y && box.y + box.height <= slot.y + slot.height + 0.5;
}

async function openEditor(page: Page, title: RegExp) {
  await noteRow(page, title).getByRole("button", { name: "Edit note" }).first().click();
  await expect(editor(page)).toBeVisible();
}

async function closeEditor(page: Page) {
  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect(editor(page)).toBeHidden();
}

async function setLifetime(page: Page, id: number, lifetime: string) {
  expect((await page.request.put(`/api/notes/${id}/lifetime`, { data: { lifetime } })).ok()).toBe(true);
}

const background = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).backgroundColor);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
});

test("a long note tinted by a tag shows the tag's name in the list's colour, with Waiting or Archived when they shade it", async ({ page }) => {
  await openEditor(page, /^Holiday plans/);
  await expect(pane(page)).toHaveText("Home");
  expect(await paneShown(page)).toBe(true);
  expect(await background(pane(page))).toBe(await background(noteRow(page, /^Holiday plans/)));
  // A thin black outline.
  expect(await pane(page).evaluate((element) => getComputedStyle(element).border)).toBe("1px solid rgb(0, 0, 0)");
  await closeEditor(page);

  await setLifetime(page, HOLIDAY_PLANS, "Waiting");
  await page.reload();
  await openEditor(page, /^Holiday plans/);
  await expect(pane(page)).toHaveText("Home, Waiting");
  expect(await background(pane(page))).toBe(await background(noteRow(page, /^Holiday plans/)));
});

test("an untinted long note shows Waiting or Archived in their colours, and nothing while it's Active", async ({ page }) => {
  const { id } = (await (
    await page.request.post("/api/notes", { data: { titleText: "Reading list", tagIds: [IDEAS], detailsText: "" } })
  ).json()) as { id: number };
  await setLifetime(page, id, "Active");
  await page.reload();
  await openEditor(page, /^Reading list/);
  await expect(editor(page).getByRole("button", { name: "Finish" })).toBeVisible();
  await expect(pane(page)).toHaveCount(0);
  await closeEditor(page);

  await setLifetime(page, id, "Waiting");
  await page.reload();
  await openEditor(page, /^Reading list/);
  await expect(pane(page)).toHaveText("Waiting");
  expect(await background(pane(page))).toBe("rgb(192, 192, 192)");
  await closeEditor(page);

  await setLifetime(page, id, "Archived");
  await page.reload();
  await openEditor(page, /^Reading list/);
  await expect(pane(page)).toHaveText("Archived");
  expect(await background(pane(page))).toBe("rgb(96, 96, 96)");
  expect(await background(pane(page))).toBe(await background(noteRow(page, /^Reading list/)));
});

test("in a handwritten note the pane is just right of the pages; in a typed one, of the scissors", async ({ page }) => {
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 100;
    canvas.getContext("2d")!.fillRect(10, 10, 80, 80);
    return canvas.toDataURL("image/png");
  });
  expect((await page.request.post("/api/notes", { data: { titleText: "Sketches", tagIds: [2], detailsImage: image } })).ok()).toBe(true);
  await page.reload();
  await openEditor(page, /^Sketches/);
  const pages = (await editor(page).getByRole("group", { name: "Pages" }).boundingBox())!;
  const box = (await pane(page).boundingBox())!;
  expect(box.x - (pages.x + pages.width)).toBeGreaterThanOrEqual(12);
  expect(box.x - (pages.x + pages.width)).toBeLessThanOrEqual(20);
  expect(await paneShown(page)).toBe(true);
  await closeEditor(page);

  await openEditor(page, /^Holiday plans/);
  const scissors = (await editor(page).locator(".lf-scissors").boundingBox())!;
  const typedBox = (await pane(page).boundingBox())!;
  expect(typedBox.x - (scissors.x + scissors.width)).toBeGreaterThanOrEqual(12);
  expect(typedBox.x - (scissors.x + scissors.width)).toBeLessThanOrEqual(20);
});

test("where the button row has no room for it, the pane isn't shown, and every button still is", async ({ page }) => {
  await setLifetime(page, HOLIDAY_PLANS, "Waiting");
  await page.reload();
  await openEditor(page, /^Holiday plans/);
  expect(await paneShown(page)).toBe(true);
  // The row narrows: the pane goes as a whole, not cut short, and the buttons stay.
  await page.setViewportSize({ width: 260, height: 800 });
  await expect.poll(() => paneShown(page)).toBe(false);
  await expect(editor(page).getByRole("button", { name: "Finish" })).toBeInViewport({ ratio: 1 });
  await expect(editor(page).getByRole("button", { name: "More options" })).toBeInViewport({ ratio: 1 });
  // Wide again: back.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => paneShown(page)).toBe(true);
});
