import type { Page } from "@playwright/test";
import { addArea, expect, noteRow, openNotes, seed, test } from "./fixtures";

/*
 * Paging sideways (Specs/notes.md, "Columns"): with several columns and more notes than they hold, the rest
 * go on to further pages of columns off to the right.
 */

type SeedNote = { id: number; titleText: string; tagIds: number[] };
type Seed = { notes: SeedNote[]; noteOrder: number[]; lastNoteId: number };

/** The seed with `count` more notes ("Extra note 1", ...), after the seeded ones and so newer. */
async function seedMany(page: Page, count: number, title = (n: number) => `Extra note ${n}`) {
  const data = structuredClone(seed) as Seed;
  const template = data.notes[0]!;
  for (let n = 1; n <= count; n++) {
    const id = data.lastNoteId + n;
    data.notes.push({ ...template, id, titleText: title(n), tagIds: [-2] });
  }
  data.lastNoteId += count;
  data.noteOrder = [];
  expect((await page.request.post("/api/test/reset", { data })).ok()).toBe(true);
}

const list = (page: Page) => page.locator(".note-list");
const pager = (page: Page) => page.getByRole("group", { name: "Pages of notes" });
const scrollLeft = (page: Page) => list(page).evaluate((element) => element.scrollLeft);
const pageWidth = (page: Page) => list(page).evaluate((element) => element.clientWidth + 1);

/** Opens the notes page with Narrow columns (3 in a 1000px window). */
async function openNarrow(page: Page, height = 700) {
  await page.addInitScript(() => localStorage.setItem("nwsnotes.columns", "narrow"));
  await page.setViewportSize({ width: 1000, height });
  await openNotes(page);
  await expect(list(page).locator("> ul")).toHaveCSS("column-count", "3");
}

test("with more notes than the columns hold, the list pages sideways and opens on the last page", async ({ page }) => {
  await seedMany(page, 60);
  await openNarrow(page);

  await expect(list(page)).toHaveAttribute("data-paged", "");
  const count = Number((await pager(page).textContent())!.split("/")[1]);
  expect(count).toBeGreaterThan(1);
  await expect(pager(page)).toContainText(`${count} / ${count}`);
  // The newest note shows, on the last page, and the list doesn't scroll up and down.
  await expect(noteRow(page, "Extra note 60")).toBeInViewport();
  await expect.poll(() => scrollLeft(page)).toBe((count - 1) * (await pageWidth(page)));
  expect(await list(page).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
  // The first page's notes are off to the left.
  await expect(noteRow(page, "Plan the team meeting")).not.toBeInViewport();

  // Each page's columns are full before the next page starts: the notes on the first page reach its bottom.
  const columnsOnPage = await list(page).evaluate((element) => {
    const start = element.getBoundingClientRect().left - element.scrollLeft;
    const lefts = [...element.querySelectorAll(":scope > ul > li")].map((li) => Math.round(li.getBoundingClientRect().left - start));
    return new Set(lefts.filter((left) => left < element.clientWidth)).size;
  });
  expect(columnsOnPage).toBe(3);
});

test("the pager's buttons and the mouse wheel move a page at a time", async ({ page }) => {
  await seedMany(page, 60);
  await openNarrow(page);
  const count = Number((await pager(page).textContent())!.split("/")[1]);
  const width = await pageWidth(page);
  await expect(pager(page).getByRole("button", { name: "Next page" })).toBeDisabled();

  await pager(page).getByRole("button", { name: "Previous page" }).click();
  await expect(pager(page)).toContainText(`${count - 1} / ${count}`);
  await expect.poll(() => scrollLeft(page)).toBe((count - 2) * width);

  // Turning the wheel down moves on a page; up goes back.
  const box = (await list(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 100);
  await expect(pager(page)).toContainText(`${count} / ${count}`);
  await expect.poll(() => scrollLeft(page)).toBe((count - 1) * width);
  await page.waitForTimeout(300);
  await page.mouse.wheel(0, -100);
  await expect(pager(page)).toContainText(`${count - 1} / ${count}`);
});

test("a turn of the wheel slides to the next page without snapping back part way", async ({ page }) => {
  await seedMany(page, 100);
  await openNarrow(page);
  const count = Number((await pager(page).textContent())!.split("/")[1]);
  const width = await pageWidth(page);
  await pager(page).getByRole("button", { name: "First page" }).click();
  await expect.poll(() => scrollLeft(page)).toBe(0);
  await expect(list(page)).not.toHaveAttribute("data-slide-to");

  const box = (await list(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 100);
  // On the way, the list doesn't snap to page starts (a browser re-snapping would pull it back), and the
  // pager already shows the page it's going to.
  await expect(list(page)).toHaveAttribute("data-slide-to", "1");
  await expect(list(page)).toHaveCSS("scroll-snap-type", "none");
  await expect(pager(page)).toContainText(`2 / ${count}`);
  // A stray sideways wheel event (some mice send them after a turn) doesn't stop it part way.
  await page.mouse.wheel(1, 0);
  await expect.poll(() => scrollLeft(page)).toBe(width);
  // Arrived: it snaps to page starts again.
  await expect(list(page)).not.toHaveAttribute("data-slide-to");
  await expect(list(page)).toHaveCSS("scroll-snap-type", "x mandatory");
  await page.waitForTimeout(500);
  expect(await scrollLeft(page)).toBe(width);
  await expect(pager(page)).toContainText(`2 / ${count}`);
});

test("the pager's First page and Last page buttons jump straight to either end", async ({ page }) => {
  await seedMany(page, 100);
  await openNarrow(page);
  const count = Number((await pager(page).textContent())!.split("/")[1]);
  expect(count).toBeGreaterThan(2);
  const first = pager(page).getByRole("button", { name: "First page" });
  const last = pager(page).getByRole("button", { name: "Last page" });
  // On the last page, Last page goes nowhere.
  await expect(last).toBeDisabled();
  await expect(first).toBeEnabled();

  await first.click();
  await expect(pager(page)).toContainText(`1 / ${count}`);
  await expect.poll(() => scrollLeft(page)).toBe(0);
  await expect(noteRow(page, "Plan the team meeting")).toBeInViewport();
  await expect(first).toBeDisabled();
  await expect(pager(page).getByRole("button", { name: "Previous page" })).toBeDisabled();

  await last.click();
  await expect(pager(page)).toContainText(`${count} / ${count}`);
  await expect.poll(async () => scrollLeft(page)).toBe((count - 1) * (await pageWidth(page)));
  await expect(noteRow(page, "Extra note 100")).toBeInViewport();
});

test("adding a note shows the last page, with the new note on it", async ({ page }) => {
  await seedMany(page, 60);
  await openNarrow(page);
  const count = Number((await pager(page).textContent())!.split("/")[1]);
  await pager(page).getByRole("button", { name: "Previous page" }).click();
  await expect(pager(page)).toContainText(`${count - 1} / ${count}`);

  await page.getByRole("textbox", { name: "New note" }).fill("The newest one");
  await addArea(page).getByRole("button", { name: "Add" }).click();
  await expect(noteRow(page, "The newest one")).toBeInViewport();
  await expect(pager(page)).toContainText(/(\d+) \/ \1$/);
});

test("the list stays on its page when the page re-renders by itself (the once-a-minute due-date check)", async ({ page }) => {
  await page.clock.install();
  await seedMany(page, 60);
  await openNarrow(page);
  const count = Number((await pager(page).textContent())!.split("/")[1]);
  await pager(page).getByRole("button", { name: "Previous page" }).click();
  const was = (count - 2) * (await pageWidth(page));
  await expect.poll(() => scrollLeft(page)).toBe(was);
  const text = await pager(page).textContent();

  await page.clock.runFor(61_000);
  await page.clock.runFor(1_000);
  expect(await scrollLeft(page)).toBe(was);
  await expect(pager(page)).toHaveText(text!);
});

test("in a single column the list still scrolls up and down, with no pages", async ({ page }) => {
  await seedMany(page, 60);
  await page.addInitScript(() => localStorage.setItem("nwsnotes.columns", "single"));
  await page.setViewportSize({ width: 1000, height: 700 });
  await openNotes(page);
  await expect(list(page)).not.toHaveAttribute("data-paged");
  await expect(pager(page)).toHaveCount(0);
  expect(await list(page).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(100);
  await expect(noteRow(page, "Extra note 60")).toBeInViewport();
});

test("a note taller than the list: the columns are balanced and scroll up and down instead", async ({ page }) => {
  const long = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ");
  // About 800px tall in the 1000px-wide window below, well within its list (about 1150px), however wide the
  // notes' dates are (they gain the year once the seed's dates are in an earlier year, narrowing the text).
  await seedMany(page, 60, (n) => (n === 30 ? `A very long note ${long} ${long}` : `Extra note ${n}`));
  // Short enough that the long note doesn't fit in a column.
  await openNarrow(page, 380);
  await expect(list(page)).not.toHaveAttribute("data-paged");
  await expect(pager(page)).toHaveCount(0);
  await expect(list(page).locator("> ul")).toHaveCSS("column-fill", "balance");
  expect(await list(page).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(0);

  // Taller, it fits on a page, so the list pages again.
  await page.setViewportSize({ width: 1000, height: 1400 });
  await expect(list(page)).toHaveAttribute("data-paged", "");
  await expect(pager(page)).toBeVisible();
});

test("in edit-order mode, holding a dragged note at the list's left edge moves back a page", async ({ page }) => {
  await seedMany(page, 60);
  await openNarrow(page);
  const count = Number((await pager(page).textContent())!.split("/")[1]);
  await page.getByRole("button", { name: "Edit order" }).click();

  const grip = noteRow(page, "Extra note 60").getByTitle("Drag to reorder");
  const from = (await grip.boundingBox())!;
  const box = (await list(page).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 10, box.y + box.height / 2, { steps: 10 });
  await expect(pager(page)).toContainText(`${count - 1} / ${count}`, { timeout: 3_000 });
  await page.mouse.move(box.x + box.width / 2, box.y + 20, { steps: 5 });
  await page.mouse.up();
  // Dropped on the earlier page.
  await expect(noteRow(page, "Extra note 60")).toBeInViewport();
  await expect(pager(page)).toContainText(`${count - 1} / ${count}`);
});
