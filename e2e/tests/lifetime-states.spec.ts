import { request as newRequest, type APIRequestContext, type Page } from "@playwright/test";
import { addArea, addAreaPills, expect, noteRow, openNotes, openSettings, pills, shareTag, test } from "./fixtures";

/*
 * Custom Active states (Specs/lifetime.md, "Custom Active states"): a Personal notebook's own Lifetime tags, with the
 * reserved ids -6 to -10, that behave exactly like Active. The seed is the admin's: "Buy milk" (note 2) is New, with
 * Home (tag 2) and Shopping (tag 4); "Garden ideas" (9) is Active.
 */

const ACTIVE = -2;
const WAITING = -5;
const LIFETIME = -1;
const SHOPPING = 4;
const BUY_MILK = 2;
const GARDEN_IDEAS = 9;

interface ApiNote {
  id: number;
  titleText?: string;
  tagIds: number[];
  shared?: unknown;
}
interface ApiCategory {
  id: number;
  name: string;
  tags: { id: number; name: string; hue?: number }[];
}
interface ApiData {
  notes: ApiNote[];
  categories: ApiCategory[];
  tabs: { id: number; name: string; categories: { categoryId: number; tagIds: number[]; notTagIds?: number[] }[] }[];
}

const data = async (session: APIRequestContext) => (await (await session.get("/api/notes")).json()) as ApiData;
const lifetimeTags = async (session: APIRequestContext) => (await data(session)).categories.find((c) => c.id === LIFETIME)!.tags;
const noteOf = async (session: APIRequestContext, id: number) => (await data(session)).notes.find((note) => note.id === id)!;
const setStates = (session: APIRequestContext, states: { id?: number; name: string; hue?: number }[], options: { headers?: Record<string, string> } = {}) =>
  session.put("/api/categories/lifetime-states", { data: { states }, ...options });
const edit = (session: APIRequestContext, note: ApiNote, change: Record<string, unknown>) =>
  session.put(`/api/notes/${note.id}`, { data: { titleText: note.titleText, tagIds: note.tagIds, ...change } });

/** Opens the Lifetime page from Settings (the link in the Lifetime section). */
async function openStates(page: Page) {
  await openSettings(page);
  await page.getByRole("link", { name: "custom Active states" }).click();
  await expect(page.getByRole("heading", { name: "Lifetime" })).toBeVisible();
}

test("custom Active states are made in Settings, given by editing a note, and undone by Reinstate", async ({ page }) => {
  await openNotes(page);
  await openStates(page);
  await page.getByRole("button", { name: "Add state" }).click();
  await page.getByRole("textbox", { name: "State 1" }).fill("Urgent");
  await page.getByRole("button", { name: "Add state" }).click();
  await page.getByRole("textbox", { name: "State 2" }).fill("Someday");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  // Lifetime lists them, between Active and Waiting.
  await expect(page.locator("li").filter({ has: page.locator(".category-name", { hasText: /^Lifetime$/ }) })).toContainText(
    "New, Active, Urgent, Someday, Waiting, Archived, Bin",
  );

  await page.goto("/");
  const row = noteRow(page, "Garden ideas");
  await row.getByRole("button", { name: "Edit note" }).click();
  // Editing an Active note offers Active and the custom states (not New).
  const lifetime = addAreaPills(page, "Lifetime");
  await expect(lifetime.locator("button.tag-pill")).toHaveText(["Active", "Urgent", "Someday"]);
  await expect(lifetime.getByRole("button", { name: "Active", exact: true })).toHaveAttribute("aria-pressed", "true");
  await lifetime.getByRole("button", { name: "Urgent", exact: true }).click();
  await addArea(page).getByRole("button", { name: "Update" }).click();

  // It shows as a pill, and the note keeps Active's buttons.
  await expect(pills(row)).toHaveText(["Home", "Ideas", "Urgent"]);
  await expect(row.getByRole("button", { name: "Waiting" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Archive" })).toBeVisible();
  await page.reload();
  await expect(pills(noteRow(page, "Garden ideas"))).toHaveText(["Home", "Ideas", "Urgent"]);

  // Waiting, then Reinstate, makes it plain Active.
  await noteRow(page, "Garden ideas").getByRole("button", { name: "Waiting" }).click();
  await noteRow(page, "Garden ideas").getByRole("button", { name: "Reinstate" }).click();
  await expect(pills(noteRow(page, "Garden ideas"))).toHaveText(["Home", "Ideas"]);
  await expect(noteRow(page, "Garden ideas").getByRole("button", { name: "Waiting" })).toBeVisible();
});

test("multi-select gives New and Active notes a custom state, leaving Waiting ones as they are", async ({ page }) => {
  const admin = page.request;
  expect((await setStates(admin, [{ name: "Urgent" }])).ok()).toBe(true);
  const plan = (await data(admin)).notes.find((note) => note.titleText === "Plan the team meeting")!;
  expect((await admin.put(`/api/notes/${plan.id}/lifetime`, { data: { lifetime: "Waiting" } })).ok()).toBe(true);
  await openNotes(page);

  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Select notes to change their tags" }).click();
  for (const title of ["Buy milk", "Garden ideas", "Plan the team meeting"]) await noteRow(page, title).locator(".note-body").click();
  const lifetime = addArea(page).getByRole("group", { name: "Lifetime" });
  await expect(lifetime.locator("button.tag-pill")).toHaveText(["Active", "Urgent"]);
  await lifetime.getByRole("button", { name: "Urgent", exact: true }).click();
  await addArea(page).getByRole("button", { name: "Accept bulk tag updates" }).click();
  await expect(page.getByRole("status")).toHaveText("3 notes updated.");

  const after = await data(admin);
  const lifetimeOf = (id: number) => after.notes.find((note) => note.id === id)!.tagIds.at(-1);
  expect(lifetimeOf(BUY_MILK)).toBe(-6);
  expect(lifetimeOf(GARDEN_IDEAS)).toBe(-6);
  expect(lifetimeOf(plan.id)).toBe(WAITING);
  await expect(pills(noteRow(page, "Buy milk"))).toHaveText(["Home", "Shopping", "Urgent"]);
});

test("the states' rules, through the API", async ({ page }) => {
  const admin = page.request;
  // At most 5, with names of their own; new ones get the lowest free reserved ids, and keep their colours.
  const six = ["A", "B", "C", "D", "E", "F"].map((name) => ({ name }));
  expect((await setStates(admin, six)).status()).toBe(400);
  expect((await setStates(admin, [{ name: "Archived" }])).status()).toBe(400);
  expect((await setStates(admin, [{ name: "Soon" }, { name: "soon" }])).status()).toBe(400);
  const saved = await setStates(admin, [{ name: "Urgent", hue: 10 }, { name: "Someday" }]);
  expect(saved.ok(), await saved.text()).toBe(true);
  expect(((await saved.json()) as ApiCategory).tags.map((tag) => [tag.id, tag.name, tag.hue])).toEqual([
    [-1, "New", undefined],
    [-2, "Active", undefined],
    [-6, "Urgent", 10],
    [-7, "Someday", undefined],
    [-5, "Waiting", undefined],
    [-3, "Archived", undefined],
    [-4, "Bin", undefined],
  ]);

  // Editing: only Active or one of the notebook's states, and only for a New, Active or custom note.
  const garden = await noteOf(admin, GARDEN_IDEAS);
  expect((await edit(admin, garden, { lifetime: -8 })).status()).toBe(400);
  expect((await edit(admin, garden, { lifetime: WAITING })).status()).toBe(400);
  let edited = await edit(admin, garden, { lifetime: -7 });
  expect(((await edited.json()) as ApiNote).tagIds.at(-1)).toBe(-7);
  // An edit without it keeps the state; a tag sent for it is ignored, as Lifetime tags always are.
  edited = await edit(admin, await noteOf(admin, GARDEN_IDEAS), { tagIds: [2, 3, -6] });
  expect(((await edited.json()) as ApiNote).tagIds.at(-1)).toBe(-7);
  expect((await admin.put(`/api/notes/${GARDEN_IDEAS}/lifetime`, { data: { lifetime: "Waiting" } })).ok()).toBe(true);
  edited = await edit(admin, await noteOf(admin, GARDEN_IDEAS), { lifetime: -6 });
  expect(((await edited.json()) as ApiNote).tagIds.at(-1)).toBe(WAITING);
  expect((await admin.put(`/api/notes/${GARDEN_IDEAS}/lifetime`, { data: { lifetime: "Active" } })).ok()).toBe(true);

  // A tab filtering on Active shows them; dragging a note onto a tab never gives one.
  const tab = await admin.post("/api/tabs", { data: { name: "Urgent", categories: [{ categoryId: LIFETIME, tagIds: [-6] }] } });
  expect(tab.ok(), await tab.text()).toBe(true);
  const urgentTab = (await tab.json()) as { id: number };
  const moved = await admin.put(`/api/notes/${GARDEN_IDEAS}/tab-move`, { data: { toTabId: urgentTab.id } });
  expect(moved.status()).toBe(400);
  expect(await moved.text()).toContain("only put in a custom Active state by editing");

  // Deleting a state makes its notes Active and takes it out of the tabs, in one change that going back in the History undoes.
  await edit(admin, await noteOf(admin, BUY_MILK), { lifetime: -6 });
  expect((await setStates(admin, [{ id: -7, name: "Someday" }])).ok()).toBe(true);
  expect((await noteOf(admin, BUY_MILK)).tagIds.at(-1)).toBe(ACTIVE);
  expect((await data(admin)).tabs.find((t) => t.id === urgentTab.id)!.categories).toEqual([]);
  expect((await lifetimeTags(admin)).map((tag) => tag.name)).toEqual(["New", "Active", "Someday", "Waiting", "Archived", "Bin"]);
  const history = (await (await admin.get("/api/history")).json()) as { changes: { id: number; summary: string }[] };
  expect(history.changes[0]!.summary).toBe('Deleted the custom Active state "Urgent" (1 note made Active)');
  expect((await admin.post("/api/history/revert", { data: { toChangeId: history.changes[1]!.id } })).ok()).toBe(true);
  expect((await noteOf(admin, BUY_MILK)).tagIds.at(-1)).toBe(-6);
  expect((await lifetimeTags(admin)).map((tag) => tag.name)).toEqual(["New", "Active", "Urgent", "Someday", "Waiting", "Archived", "Bin"]);

  // They're in the backup (version 9).
  const backup = (await (await admin.get("/api/notes/download")).json()) as { version: number; lifetimeStates: { id: number; name: string }[] };
  expect(backup.version).toBe(9);
  expect(backup.lifetimeStates.map((state) => [state.id, state.name])).toEqual([
    [-6, "Urgent"],
    [-7, "Someday"],
  ]);

  // Teams have none.
  const team = await admin.post("/api/teams", { data: { displayName: "Home team", initials: "HT" } });
  expect(team.ok(), await team.text()).toBe(true);
  const { id: teamId } = (await team.json()) as { id: number };
  expect((await setStates(admin, [{ name: "Urgent" }], { headers: { "X-Account": String(teamId) } })).status()).toBe(403);
});

test("someone a note is shared with sees its custom state as Active, and can't give it one of theirs", async ({ page, baseURL }) => {
  const admin = page.request;
  const made = await admin.post("/api/users", { data: { displayName: "Sam Smith", loginName: "sam@example.com" } });
  const { password } = (await made.json()) as { password: string };
  const sam = await newRequest.newContext({ baseURL });
  expect((await sam.post("/api/login", { data: { loginName: "sam@example.com", password } })).ok()).toBe(true);
  await shareTag(admin, SHOPPING, [{ loginName: "sam@example.com", permission: "edit" }]);

  await setStates(admin, [{ name: "Urgent" }]);
  await edit(admin, await noteOf(admin, BUY_MILK), { lifetime: -6 });
  expect((await setStates(sam, [{ name: "Mine" }])).ok()).toBe(true);

  const seen = await noteOf(sam, BUY_MILK);
  expect(seen.tagIds).toEqual([SHOPPING, ACTIVE]);
  expect((await edit(sam, seen, { titleText: "Buy oat milk", lifetime: -6 })).status()).toBe(400);
  // An edit without one keeps the owner's state.
  expect((await edit(sam, seen, { titleText: "Buy oat milk" })).ok()).toBe(true);
  expect((await noteOf(admin, BUY_MILK)).tagIds.at(-1)).toBe(-6);
  // Multi-select leaves its Lifetime alone.
  expect((await sam.put("/api/notes/bulk-tags", { data: { noteIds: [BUY_MILK], addTagIds: [], removeTagIds: [], lifetime: -6 } })).ok()).toBe(true);
  expect((await noteOf(admin, BUY_MILK)).tagIds.at(-1)).toBe(-6);
  await sam.dispose();
});
