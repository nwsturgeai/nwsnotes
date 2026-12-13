import type { Page } from "@playwright/test";
import { expect, filterRow, noteRow, openNotes, test } from "./fixtures";

/*
 * The Zoom setting (Specs/notes.md, "Zoom"): the size of the app's text, set in Settings or by pinching the
 * notes page.
 */

async function openSettings(page: Page) {
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
}

const zoomGroup = (page: Page) => page.getByRole("group", { name: "Zoom" });
/** The root font size (px), which everything sized in rem follows. */
const rootFontSize = (page: Page) => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));

/** Two fingers moving apart (or together) from `gap` to `to` px apart, centred on (x, y). */
async function pinch(page: Page, x: number, y: number, gap: number, to: number) {
  const cdp = await page.context().newCDPSession(page);
  const points = (distance: number) => [
    { x: x - distance / 2, y, id: 1 },
    { x: x + distance / 2, y, id: 2 },
  ];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(gap) });
  const steps = 8;
  for (let step = 1; step <= steps; step++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(gap + ((to - gap) * step) / steps) });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

test.beforeEach(async ({ page }) => {
  await openNotes(page);
});

test("Zoom in Settings: − and + change the text size in steps of 10%, remembered on this device; Reset goes back to 100%", async ({ page }) => {
  await openSettings(page);
  const group = zoomGroup(page);
  await expect(group.locator(".zoom-value")).toHaveText("100%");
  await expect(group.getByRole("button", { name: "Reset" })).toBeDisabled();
  expect(await rootFontSize(page)).toBe(16);

  await group.getByRole("button", { name: "Zoom in" }).click();
  await group.getByRole("button", { name: "Zoom in" }).click();
  await expect(group.locator(".zoom-value")).toHaveText("120%");
  expect(await rootFontSize(page)).toBeCloseTo(19.2);

  // Kept after a reload, and used on the notes page too.
  await page.reload();
  await openNotes(page);
  expect(await rootFontSize(page)).toBeCloseTo(19.2);

  await openSettings(page);
  await zoomGroup(page).getByRole("button", { name: "Reset" }).click();
  await expect(zoomGroup(page).locator(".zoom-value")).toHaveText("100%");
  expect(await rootFontSize(page)).toBe(16);
});

test("Zoom stops at 80% and 160%", async ({ page }) => {
  await openSettings(page);
  const group = zoomGroup(page);
  for (let i = 0; i < 2; i++) await group.getByRole("button", { name: "Zoom out" }).click();
  await expect(group.locator(".zoom-value")).toHaveText("80%");
  await expect(group.getByRole("button", { name: "Zoom out" })).toBeDisabled();
  for (let i = 0; i < 8; i++) await group.getByRole("button", { name: "Zoom in" }).click();
  await expect(group.locator(".zoom-value")).toHaveText("160%");
  await expect(group.getByRole("button", { name: "Zoom in" })).toBeDisabled();
});

test("a bigger zoom gives fewer, wider columns", async ({ page }) => {
  const list = page.locator(".note-list ul").first();
  const listWidth = () => page.locator(".note-list").first().evaluate((el) => el.clientWidth);
  // Narrow columns are at least 300px wide; at 160%, at least 480px.
  await page.evaluate(() => localStorage.setItem("nwsnotes.columns", "narrow"));
  await page.reload();
  await openNotes(page);
  await expect(list).toHaveCSS("column-count", String(Math.max(1, Math.floor((await listWidth()) / 300))));
  await page.evaluate(() => localStorage.setItem("nwsnotes.zoom", "160"));
  await page.reload();
  await openNotes(page);
  await expect(list).toHaveCSS("column-count", String(Math.max(1, Math.floor((await listWidth()) / 480))));
});

test.describe("pinching", () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(!isMobile, "Pinching needs the touchscreen");
  });

  test("the browser's own pinch-zoom is off on the notes page only", async ({ page }) => {
    await expect(page.locator(".app")).toHaveCSS("touch-action", "pan-x pan-y");
    await openSettings(page);
    await expect(page.locator(".app")).toHaveCSS("touch-action", "auto");
  });

  test("pinching out on the notes page zooms in, to the nearest 10%, and Settings shows it", async ({ page }) => {
    const box = (await noteRow(page, "Buy milk").boundingBox())!;
    await pinch(page, box.x + box.width / 2, box.y + box.height / 2, 100, 130);
    await expect.poll(() => rootFontSize(page)).toBeCloseTo(16 * 1.3);
    // Only a preview while pinching: nothing is left scaled afterwards.
    await expect(page.locator(".app")).toHaveCSS("transform", "none");

    await openSettings(page);
    await expect(zoomGroup(page).locator(".zoom-value")).toHaveText("130%");
  });

  test("the note between the fingers stays in view, with the list scrolled to keep it there", async ({ page }) => {
    // A short window, so the list scrolls.
    await page.setViewportSize({ width: 768, height: 560 });
    await openNotes(page);
    const list = page.locator(".note-list").first();
    await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
    const before = (await noteRow(page, "Garden ideas").boundingBox())!;
    await pinch(page, before.x + before.width / 2, before.y + before.height / 2, 100, 140);
    await expect.poll(() => rootFontSize(page)).toBeCloseTo(16 * 1.4);
    // All of it shows above the add area, which is taller now too.
    await expect(async () => {
      const shown = await list.evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
      const after = (await noteRow(page, "Garden ideas").boundingBox())!;
      expect(after.height).toBeGreaterThan(before.height);
      expect(after.y).toBeGreaterThanOrEqual(shown.top - 1);
      expect(after.y + after.height).toBeLessThanOrEqual(shown.bottom + 1);
    }).toPass();
  });

  test("pinching in zooms out, no further than 80%", async ({ page }) => {
    const box = (await noteRow(page, "Buy milk").boundingBox())!;
    await pinch(page, box.x + box.width / 2, box.y + box.height / 2, 300, 60);
    await expect.poll(() => rootFontSize(page)).toBeCloseTo(16 * 0.8);
  });

  test("a pinch that starts on a drag grip is left alone", async ({ page }) => {
    await filterRow(page).getByRole("button", { name: "Edit order" }).click();
    const grip = noteRow(page, "Buy milk").locator(".note-grip, .drag-grip").first();
    await expect(grip).toBeVisible();
    const box = (await grip.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x, y, id: 1 },
        { x: x + 100, y, id: 2 },
      ],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        { x, y, id: 1 },
        { x: x + 200, y, id: 2 },
      ],
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
    expect(await rootFontSize(page)).toBe(16);
  });
});
