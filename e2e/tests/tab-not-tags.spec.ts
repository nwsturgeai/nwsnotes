import { addAreaPills, expect, expectTitles, filterRow, openFilter, selectTab, test } from "./fixtures";

/*
 * Crossed ("not") tags in a tab's definition (Specs/tabs.md, "Crossed ("not") tags"): a second click on a
 * tag in the tab editor crosses it, and the tab leaves out notes with that tag. In the seed, Area is
 * Work (1) or Home (2); "Old invoice" (4) is a Work note that's Archived.
 */

const LIFETIME = -1;
const ACTIVE = -2;
const ARCHIVED = -3;

test("crossing a tag in the tab editor leaves those notes out, keeps the rest of the category in the filter row and greys it out for new notes", async ({ page }) => {
  await page.goto("/settings/tabs/new");
  await page.getByLabel("Name", { exact: true }).fill("Not work");
  await page.getByRole("button", { name: /^Area: / }).click();
  const area = page.getByRole("group", { name: "Area" });
  // Ticked, then crossed.
  await area.locator("label").filter({ hasText: /^Work/ }).locator("input").click();
  await area.locator("label").filter({ hasText: /^Work/ }).locator("input").click();
  await expect(page.getByRole("button", { name: /^Area: / })).toHaveText("not Work");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Save" }).click();

  // The settings list strikes it through.
  const tabs = page.locator("section").filter({ has: page.getByRole("heading", { name: "Tabs", exact: true }) });
  const pill = tabs.getByRole("link", { name: /^Not work/ }).locator(".pills li");
  await expect(pill).toHaveText(["not Work"]);
  await expect(pill).toHaveClass(/crossed/);
  expect(await pill.evaluate((li) => getComputedStyle(li).textDecorationLine)).toBe("line-through");
  const saved = ((await (await page.request.get("/api/notes")).json()) as { tabs: { name: string; categories: unknown }[] }).tabs.find(
    (tab) => tab.name === "Not work",
  );
  expect(saved?.categories).toEqual([{ categoryId: 1, tagIds: [], notTagIds: [1] }]);

  // Opened again, it's still crossed.
  await tabs.getByRole("link", { name: /^Not work/ }).click();
  await expect(page.getByRole("button", { name: /^Area: / })).toHaveText("not Work");

  await page.goto("/");
  await selectTab(page, "Not work");
  // Every note but the Work ones (and the Bin's "Broken lamp"); the handwritten note has no title.
  await expectTitles(page, ["Buy milk", "", "Holiday plans", "Book flights", "Garden ideas"]);

  // The filter row still has Area, without Work.
  const list = await openFilter(page, "Area");
  await expect(list.getByRole("checkbox", { name: /^Home/ })).toBeVisible();
  await expect(list.getByRole("checkbox", { name: /^Work/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(filterRow(page)).toBeVisible();

  // New notes can't have Work.
  await expect(addAreaPills(page, "Area").getByRole("button", { name: "Work", exact: true })).toBeDisabled();
  await expect(addAreaPills(page, "Area").getByRole("button", { name: "Home", exact: true })).toBeEnabled();
});

test("dragging a note onto a tab that crosses its Lifetime makes it Active, and the server checks crossed tags", async ({ page }) => {
  const created = await page.request.post("/api/tabs", {
    data: { name: "Current", categories: [{ categoryId: LIFETIME, tagIds: [], notTagIds: [ARCHIVED] }] },
  });
  expect(created.status(), await created.text()).toBe(201);
  const tab = (await created.json()) as { id: number };

  const moved = await page.request.put("/api/notes/4/tab-move", { data: { toTabId: tab.id } });
  expect(moved.status(), await moved.text()).toBe(200);
  expect(((await moved.json()) as { tagIds: number[] }).tagIds).toEqual([1, ACTIVE]);

  // A tag can't be both ticked and crossed.
  const both = await page.request.post("/api/tabs", { data: { name: "Both", categories: [{ categoryId: 1, tagIds: [1], notTagIds: [1] }] } });
  expect(both.status()).toBe(400);
});
