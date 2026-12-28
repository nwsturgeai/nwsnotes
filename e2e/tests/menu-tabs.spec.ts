import type { Page } from "@playwright/test";
import { expect, expectTitles, openNotes, selectTab, test } from "./fixtures";

/*
 * Menu tabs (Specs/tabs.md, "Menu tabs"): a tab that holds other tabs, which then show only in its dropdown.
 * The seed has the tabs "Work" (1), "Home" (2) and "On hold" (3).
 */

const WORK = ["Plan the team meeting", "Read the quarterly report", "Old invoice"];
const topStrip = (page: Page) => page.getByRole("tablist", { name: "Tabs", exact: true });
const topTabs = (page: Page) => topStrip(page).getByRole("tab");
const leftStrip = (page: Page) => page.getByRole("tablist", { name: "Left tabs" });
const tabsSection = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Tabs", exact: true }) });
const menuList = (page: Page, name: string) => page.getByRole("menu", { name, exact: true });

async function addMenu(page: Page, name: string, placement?: "left"): Promise<number> {
  const response = await page.request.post("/api/tabs", { data: { name, categories: [], menu: true, ...(placement && { placement }) } });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { id: number }).id;
}

/** Puts one of the seed's tabs in a menu (or takes it out, with undefined), keeping its filter. */
async function putInMenu(page: Page, tabId: number, name: string, tagId: number, menuId: number | undefined) {
  const response = await page.request.put(`/api/tabs/${tabId}`, {
    data: { name, categories: [{ categoryId: 1, tagIds: [tagId] }], ...(menuId !== undefined && { menuId }) },
  });
  expect(response.status()).toBe(200);
}

/** A menu "Projects" holding Work and Home. */
async function projectsMenu(page: Page): Promise<number> {
  const menuId = await addMenu(page, "Projects");
  await putInMenu(page, 1, "Work", 1, menuId);
  await putInMenu(page, 2, "Home", 2, menuId);
  return menuId;
}

test.describe("the API", () => {
  test("makes a menu tab, and puts tabs in it", async ({ page }) => {
    const menuId = await projectsMenu(page);
    const data = (await (await page.request.get("/api/notes")).json()) as { tabs: { id: number; name: string; menu?: boolean; menuId?: number }[] };
    expect(data.tabs.map((tab) => [tab.name, tab.menu ?? null, tab.menuId ?? null])).toEqual([
      ["Work", null, menuId],
      ["Home", null, menuId],
      ["On hold", null, null],
      ["Projects", true, null],
    ]);
  });

  test("refuses a menu in a menu, a tab in a tab that isn't a menu, changing a tab's kind, and notes moved into a menu", async ({ page }) => {
    const menuId = await addMenu(page, "Projects");
    expect((await page.request.post("/api/tabs", { data: { name: "Inner", categories: [], menu: true, menuId } })).status()).toBe(400);
    const notMenu = await page.request.put("/api/tabs/1", { data: { name: "Work", categories: [{ categoryId: 1, tagIds: [1] }], menuId: 2 } });
    expect(notMenu.status()).toBe(400);
    expect(((await notMenu.json()) as { error: string }).error).toContain("isn't a menu");
    expect((await page.request.put(`/api/tabs/${menuId}`, { data: { name: "Projects", categories: [{ categoryId: 1, tagIds: [1] }] } })).status()).toBe(400);
    expect((await page.request.put("/api/tabs/1", { data: { name: "Work", categories: [], menu: true } })).status()).toBe(400);
    expect((await page.request.put("/api/notes/2/tab-move", { data: { toTabId: menuId } })).status()).toBe(400);
    // Renaming it and moving it to the left strip is fine.
    const renamed = await page.request.put(`/api/tabs/${menuId}`, { data: { name: "Jobs", categories: [], menu: true, placement: "left" } });
    expect(renamed.status()).toBe(200);
    expect(await renamed.json()).toEqual({ id: menuId, name: "Jobs", categories: [], menu: true, placement: "left" });
  });

  test("deleting a menu puts its tabs back in the tab bars", async ({ page }) => {
    const menuId = await projectsMenu(page);
    expect((await page.request.delete(`/api/tabs/${menuId}`)).status()).toBe(200);
    const data = (await (await page.request.get("/api/notes")).json()) as { tabs: { name: string; menuId?: number }[] };
    expect(data.tabs.map((tab) => [tab.name, tab.menuId ?? null])).toEqual([
      ["Work", null],
      ["Home", null],
      ["On hold", null],
    ]);
  });
});

test.describe("on the notes page", () => {
  test("a menu's tabs show only in its dropdown; choosing one shows \"P → Work\" on the menu tab", async ({ page }) => {
    await projectsMenu(page);
    await openNotes(page);
    // The menu is where it is in the tabs' order (last), and its tabs aren't in the bar.
    await expect(topTabs(page)).toHaveText(["All", "On hold", "Projects"]);

    const menu = topTabs(page).filter({ hasText: "Projects" });
    await expect(menu).toHaveAttribute("aria-selected", "false");
    await menu.click();
    await expect(menuList(page, "Projects").getByRole("menuitem")).toHaveText(["Work", "Home"]);
    await menuList(page, "Projects").getByRole("menuitem", { name: "Work" }).click();
    await expect(menuList(page, "Projects")).toHaveCount(0);
    await expectTitles(page, WORK);
    await expect(page).toHaveURL(/\/\?tab=1$/);

    const chosen = topTabs(page).filter({ hasText: "Work" });
    await expect(chosen).toHaveText("P → Work");
    await expect(chosen).toHaveAttribute("aria-selected", "true");
    await expect(chosen).toHaveAttribute("title", "Projects → Work");

    // Another tab outside the menu: the menu tab shows its own name again.
    await selectTab(page, "On hold");
    await expect(topTabs(page)).toHaveText(["All", "On hold", "Projects"]);

    // Escape closes the dropdown without choosing.
    await topTabs(page).filter({ hasText: "Projects" }).click();
    await expect(menuList(page, "Projects")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menuList(page, "Projects")).toHaveCount(0);
  });

  test("with tab counts on, the dropdown shows its tabs' counts but the menu tab has none", async ({ page }) => {
    await projectsMenu(page);
    await page.goto("/settings");
    await page.locator("label.switch").filter({ hasText: "Tab counts" }).click();
    await openNotes(page);
    await expect(topTabs(page).filter({ hasText: "Projects" })).toHaveText("Projects");
    await topTabs(page).filter({ hasText: "Projects" }).click();
    await expect(menuList(page, "Projects").getByRole("menuitem")).toHaveText([/^Work \(\d+\)$/, /^Home \(\d+\)$/]);
  });

  test("an empty menu isn't shown, and a menu tab's address shows All", async ({ page }) => {
    const menuId = await addMenu(page, "Empty");
    await openNotes(page);
    await expect(topTabs(page)).toHaveText(["All", "Work", "Home", "On hold"]);
    await page.goto(`/?tab=${menuId}`);
    await expect(page).toHaveURL(/\/$/);
    await expect(topTabs(page).filter({ hasText: "All" })).toHaveAttribute("aria-selected", "true");
  });

  test("a menu in the left strip opens the same dropdown, with horizontal text", async ({ page }) => {
    const menuId = await addMenu(page, "Projects", "left");
    await putInMenu(page, 1, "Work", 1, menuId);
    await openNotes(page);
    await expect(topTabs(page)).toHaveText(["All", "Home", "On hold"]);
    const menu = leftStrip(page).getByRole("tab", { name: "Projects" });
    await menu.click();
    const list = menuList(page, "Projects");
    await expect(list).toHaveCSS("writing-mode", "horizontal-tb");
    // It opens to the right of the menu tab.
    const tabBox = (await menu.boundingBox())!;
    const listBox = (await list.boundingBox())!;
    expect(listBox.x).toBeGreaterThanOrEqual(tabBox.x + tabBox.width);
    await list.getByRole("menuitem", { name: "Work" }).click();
    await expectTitles(page, WORK);
    await expect(leftStrip(page).getByRole("tab", { name: "P → Work" })).toHaveAttribute("aria-selected", "true");
  });

  test("when the menu doesn't fit, its tabs are in the … menu in its place; choosing one brings the menu tab back", async ({ page }) => {
    // Projects (holding Work and Home) comes before On hold.
    const menuId = await addMenu(page, "Projects");
    const order = await page.request.put("/api/tabs/order", { data: { ids: [menuId, 1, 2, 3] } });
    expect(order.status()).toBe(200);
    await putInMenu(page, 1, "Work", 1, menuId);
    await putInMenu(page, 2, "Home", 2, menuId);
    await openNotes(page);
    await page.setViewportSize({ width: 200, height: 800 });
    await expect(topTabs(page).filter({ hasText: "Projects" })).toHaveCount(0);

    await page.getByRole("button", { name: /^\d+ more tabs?$/ }).click();
    const more = page.getByRole("menu", { name: /more tabs?$/ });
    await expect(more.getByRole("menuitem")).toHaveText(["Work", "Home", "On hold", "Side by side", "Conversation"]);
    await more.getByRole("menuitem", { name: "Home" }).click();
    await expect(topTabs(page).filter({ hasText: "P → Home" })).toHaveAttribute("aria-selected", "true");
  });
});

test.describe("Settings", () => {
  test("Add menu, then \"In menu\" on a tab's page, which hides its Top / Left switch", async ({ page }) => {
    await page.goto("/settings");
    await tabsSection(page).getByRole("link", { name: "Add menu" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("Projects");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(tabsSection(page).locator("li").filter({ hasText: "Projects" })).toContainText("No tabs yet");

    await tabsSection(page).getByRole("link", { name: /^Work\b/ }).click();
    await expect(page.getByRole("switch", { name: "Show on the left" })).toBeVisible();
    await page.getByRole("combobox", { name: "In menu:" }).selectOption({ label: "Projects" });
    await expect(page.getByRole("switch", { name: "Show on the left" })).toHaveCount(0);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(tabsSection(page).locator("li").filter({ hasText: /^.*Work/ }).first()).toContainText("in Projects");
    await expect(tabsSection(page).locator("li").filter({ hasText: "Projects" }).last()).toContainText("Work");

    await page.getByRole("link", { name: "← Notes" }).click();
    await expect(topTabs(page)).toHaveText(["All", "Home", "On hold", "Projects"]);
  });

  test("deleting a menu puts its tabs back, and going back in the History restores it", async ({ page }) => {
    const menuId = await projectsMenu(page);
    await page.goto(`/settings/tabs/${menuId}`);
    page.once("dialog", (dialog) => {
      expect(dialog.message()).toBe('Delete the menu "Projects"? Its tabs go back to the tab bars.');
      void dialog.accept();
    });
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    await page.getByRole("link", { name: "← Notes" }).click();
    await expect(topTabs(page)).toHaveText(["All", "Work", "Home", "On hold"]);

    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("link", { name: "History", exact: true }).click();
    await expect(page.locator(".history-list .history-summary").first()).toHaveText('Deleted menu "Projects"');
    await page.locator(".history-list > li").nth(1).getByRole("button", { name: "Go back to here" }).click();
    await page.locator("dialog.confirm-dialog").getByRole("button", { name: "Go back" }).click();
    await expect(page.getByRole("status")).toContainText("1 change undone.");
    await page.getByRole("link", { name: "← Settings" }).click();
    await page.getByRole("link", { name: "← Notes" }).click();
    await expect(topTabs(page)).toHaveText(["All", "On hold", "Projects"]);
  });
});
