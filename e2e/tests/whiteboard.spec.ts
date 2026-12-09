import { request as newRequest, type APIRequestContext } from "@playwright/test";
import { expect, openNotes, seed, shareTag, test } from "./fixtures";

/*
 * Whiteboard tabs (Specs/whiteboard.md). Stage 1: the data, through the API. The seed's tabs are Work (1),
 * Home (2) and On hold (3); "Buy milk" (note 2) has Home and Shopping (tag 4); "Broken lamp" (5) is in the
 * Bin; "Holiday plans" (7) is a long note; "Garden ideas" (9) has Home.
 */

const WORK = 1;
const HOME = 2;
const BUY_MILK = 2;
const BROKEN_LAMP = 5;
const HOLIDAY_PLANS = 7;
const GARDEN_IDEAS = 9;
const SHOPPING = 4;

interface Placed {
  tabId: number;
  noteId: number;
  x: number;
  y: number;
  z: number;
}
interface ApiTab {
  id: number;
  name: string;
  categories: { categoryId: number; tagIds: number[] }[];
  layout?: string;
}
interface ApiData {
  notes: { id: number }[];
  tabs: ApiTab[];
  whiteboards: Placed[];
}

const data = async (session: APIRequestContext) => (await (await session.get("/api/notes")).json()) as ApiData;
const place = (session: APIRequestContext, tabId: number, noteId: number, where: { x: unknown; y: unknown; z: unknown }) =>
  session.put(`/api/tabs/${tabId}/whiteboard/${noteId}`, { data: where });
const bench = (session: APIRequestContext, tabId: number, noteId: number) => session.delete(`/api/tabs/${tabId}/whiteboard/${noteId}`);
const historyCount = async (session: APIRequestContext) =>
  ((await (await session.get("/api/history?limit=200")).json()) as { changes: unknown[] }).changes.length;

test("a tab's layout is saved with it, and a list is the usual layout", async ({ page }) => {
  const api = page.request;
  const home = (await data(api)).tabs.find((tab) => tab.id === HOME)!;
  const { id: _id, ...request } = home;

  const saved = await api.put(`/api/tabs/${HOME}`, { data: { ...request, layout: "whiteboard" } });
  expect(saved.ok(), await saved.text()).toBe(true);
  expect(await saved.json()).toEqual({ ...home, layout: "whiteboard" });
  expect((await data(api)).tabs.find((tab) => tab.id === HOME)).toEqual({ ...home, layout: "whiteboard" });

  // Back to a list: the field goes.
  expect(await (await api.put(`/api/tabs/${HOME}`, { data: { ...request, layout: "list" } })).json()).toEqual(home);

  const wrong = await api.put(`/api/tabs/${HOME}`, { data: { ...request, layout: "grid" } });
  expect(wrong.status()).toBe(400);
  expect(await wrong.json()).toEqual({ error: '"layout" must be "list" or "whiteboard".' });

  // A pinned note's tab can't be a whiteboard.
  const pinned = await api.post("/api/tabs", { data: { name: "Trip", categories: [], noteId: HOLIDAY_PLANS, layout: "whiteboard" } });
  expect(pinned.status()).toBe(400);
});

test("saving a whiteboard tab in Settings keeps it a whiteboard", async ({ page }) => {
  const api = page.request;
  const home = (await data(api)).tabs.find((tab) => tab.id === HOME)!;
  const { id: _id, ...request } = home;
  expect((await api.put(`/api/tabs/${HOME}`, { data: { ...request, layout: "whiteboard" } })).ok()).toBe(true);

  await page.goto(`/settings/tabs/${HOME}`);
  await page.getByLabel("Name", { exact: true }).fill("House");
  const saved = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/tabs/${HOME}` && response.request().method() === "PUT");
  await page.getByRole("button", { name: "Save" }).click();
  expect((await saved).ok()).toBe(true);
  expect((await data(api)).tabs.find((tab) => tab.id === HOME)).toEqual({ ...home, name: "House", layout: "whiteboard" });
});

test("notes are placed, moved and benched, not in the History, and kept after a restart", async ({ page }) => {
  const api = page.request;
  expect((await data(api)).whiteboards).toEqual([]);
  const changes = await historyCount(api);

  const placed = await place(api, HOME, BUY_MILK, { x: -120, y: 40, z: 1 });
  expect(placed.ok(), await placed.text()).toBe(true);
  expect(await placed.json()).toEqual({ tabId: HOME, noteId: BUY_MILK, x: -120, y: 40, z: 1 });
  expect((await place(api, HOME, GARDEN_IDEAS, { x: 300, y: 0, z: 2 })).ok()).toBe(true);
  expect((await place(api, WORK, BUY_MILK, { x: 0, y: 0, z: 1 })).ok()).toBe(true);
  // Moved: the same row, with its new place.
  expect((await place(api, HOME, BUY_MILK, { x: 10, y: 20, z: 3 })).ok()).toBe(true);
  expect((await data(api)).whiteboards).toEqual(
    expect.arrayContaining([
      { tabId: HOME, noteId: BUY_MILK, x: 10, y: 20, z: 3 },
      { tabId: HOME, noteId: GARDEN_IDEAS, x: 300, y: 0, z: 2 },
      { tabId: WORK, noteId: BUY_MILK, x: 0, y: 0, z: 1 },
    ]),
  );
  expect((await data(api)).whiteboards).toHaveLength(3);

  // Benched: off this tab's board only. Benching a note that isn't on the board is fine (sent again from offline).
  expect((await bench(api, HOME, BUY_MILK)).ok()).toBe(true);
  expect((await bench(api, HOME, BUY_MILK)).ok()).toBe(true);
  expect((await data(api)).whiteboards).toEqual(
    expect.arrayContaining([
      { tabId: HOME, noteId: GARDEN_IDEAS, x: 300, y: 0, z: 2 },
      { tabId: WORK, noteId: BUY_MILK, x: 0, y: 0, z: 1 },
    ]),
  );
  expect((await data(api)).whiteboards).toHaveLength(2);

  // None of it is in the History.
  expect(await historyCount(api)).toBe(changes);

  // The server forgets everything and loads it again from the database.
  const before = await data(api);
  expect((await api.post("/api/test/reload")).ok()).toBe(true);
  expect(await data(api)).toEqual(before);
});

test("placing is refused for an unknown tab or note, a pinned note's tab, or a bad place", async ({ page }) => {
  const api = page.request;
  expect((await place(api, 99, BUY_MILK, { x: 0, y: 0, z: 0 })).status()).toBe(404);
  expect((await place(api, HOME, 999, { x: 0, y: 0, z: 0 })).status()).toBe(404);
  expect((await place(api, HOME, BUY_MILK, { x: 1.5, y: 0, z: 0 })).status()).toBe(400);
  expect((await place(api, HOME, BUY_MILK, { x: 0, y: "0", z: 0 })).status()).toBe(400);
  expect((await place(api, HOME, BUY_MILK, { x: 0, y: 0, z: undefined })).status()).toBe(400);
  expect((await place(api, HOME, BUY_MILK, { x: 2_000_000, y: 0, z: 0 })).status()).toBe(400);
  expect((await bench(api, 99, BUY_MILK)).status()).toBe(404);

  const pinned = await api.post("/api/tabs", { data: { name: "Trip", categories: [], noteId: HOLIDAY_PLANS } });
  expect(pinned.ok(), await pinned.text()).toBe(true);
  const { id } = (await pinned.json()) as ApiTab;
  const refused = await place(api, id, BUY_MILK, { x: 0, y: 0, z: 0 });
  expect(refused.status()).toBe(400);
  expect(await refused.json()).toEqual({ error: '"Trip" is a pinned note, so it has no whiteboard.' });
  expect((await data(api)).whiteboards).toEqual([]);
});

test("a deleted tab takes its layout with it, so a new tab given its id starts empty", async ({ page }) => {
  const api = page.request;
  const added = await api.post("/api/tabs", { data: { name: "Board", categories: [{ categoryId: 1, tagIds: [2] }], layout: "whiteboard" } });
  expect(added.ok(), await added.text()).toBe(true);
  const { id } = (await added.json()) as ApiTab;
  expect((await place(api, id, BUY_MILK, { x: 0, y: 0, z: 1 })).ok()).toBe(true);
  expect((await place(api, HOME, BUY_MILK, { x: 5, y: 5, z: 1 })).ok()).toBe(true);

  expect((await api.delete(`/api/tabs/${id}`)).ok()).toBe(true);
  expect((await data(api)).whiteboards).toEqual([{ tabId: HOME, noteId: BUY_MILK, x: 5, y: 5, z: 1 }]);

  // Tab ids count on from the highest, so the next tab gets the same id.
  const again = (await (await api.post("/api/tabs", { data: { name: "Board 2", categories: [{ categoryId: 1, tagIds: [2] }] } })).json()) as ApiTab;
  expect(again.id).toBe(id);
  expect((await data(api)).whiteboards.filter((row) => row.tabId === id)).toEqual([]);

  // Going back in the History to before a tab was added removes its layout too.
  expect((await place(api, id, GARDEN_IDEAS, { x: 0, y: 0, z: 1 })).ok()).toBe(true);
  const history = (await (await api.get("/api/history?limit=2")).json()) as { changes: { id: number; summary: string }[] };
  expect(history.changes[0]!.summary).toBe('Added tab "Board 2"');
  expect((await api.post("/api/history/revert", { data: { toChangeId: history.changes[1]!.id } })).ok()).toBe(true);
  expect((await data(api)).whiteboards).toEqual([{ tabId: HOME, noteId: BUY_MILK, x: 5, y: 5, z: 1 }]);
  expect((await api.post("/api/test/reload")).ok()).toBe(true);
  expect((await data(api)).whiteboards).toEqual([{ tabId: HOME, noteId: BUY_MILK, x: 5, y: 5, z: 1 }]);
});

test("emptying the Bin takes the deleted notes off every board", async ({ page }) => {
  const api = page.request;
  expect((await place(api, HOME, BROKEN_LAMP, { x: 0, y: 0, z: 1 })).ok()).toBe(true);
  expect((await place(api, HOME, GARDEN_IDEAS, { x: 50, y: 0, z: 2 })).ok()).toBe(true);
  expect(((await (await api.post("/api/notes/empty-bin")).json()) as { count: number }).count).toBe(1);
  expect((await data(api)).whiteboards).toEqual([{ tabId: HOME, noteId: GARDEN_IDEAS, x: 50, y: 0, z: 2 }]);
  expect((await api.post("/api/test/reload")).ok()).toBe(true);
  expect((await data(api)).whiteboards).toEqual([{ tabId: HOME, noteId: GARDEN_IDEAS, x: 50, y: 0, z: 2 }]);
});

test("a note shared read-only can be placed on the recipient's own board, and goes when it's no longer shared", async ({ page, baseURL }) => {
  const admin = page.request;
  const made = await admin.post("/api/users", { data: { displayName: "Sam Smith", loginName: "sam@example.com" } });
  expect(made.status()).toBe(201);
  const { password } = (await made.json()) as { password: string };
  const sam = await newRequest.newContext({ baseURL });
  expect((await sam.post("/api/login", { data: { loginName: "sam@example.com", password } })).ok()).toBe(true);

  await shareTag(admin, SHOPPING, [{ loginName: "sam@example.com", permission: "read" }]);
  const tab = await sam.post("/api/tabs", { data: { name: "Shared", categories: [{ categoryId: -2, tagIds: [SHOPPING] }], layout: "whiteboard" } });
  expect(tab.ok(), await tab.text()).toBe(true);
  const { id } = (await tab.json()) as ApiTab;

  // Placing it changes nothing about the note, so read-only is enough. Other notes of the admin's stay out of reach.
  const placed = await place(sam, id, BUY_MILK, { x: 1, y: 2, z: 3 });
  expect(placed.ok(), await placed.text()).toBe(true);
  expect((await place(sam, id, GARDEN_IDEAS, { x: 0, y: 0, z: 0 })).status()).toBe(404);
  expect((await data(sam)).whiteboards).toEqual([{ tabId: id, noteId: BUY_MILK, x: 1, y: 2, z: 3 }]);
  // The admin's own data is unchanged.
  expect((await data(admin)).whiteboards).toEqual([]);

  // No longer shared: the row isn't sent.
  await shareTag(admin, SHOPPING, []);
  expect((await data(sam)).whiteboards).toEqual([]);
  await sam.dispose();
});

test("the layout is in the backup (version 3), and restored from one", async ({ page }) => {
  const api = page.request;
  expect((await place(api, HOME, GARDEN_IDEAS, { x: 7, y: 8, z: 9 })).ok()).toBe(true);
  const file = (await (await api.get("/api/notes/download")).json()) as Record<string, unknown>;
  expect(file.version).toBe(3);
  expect(file.whiteboards).toEqual([{ tabId: HOME, noteId: GARDEN_IDEAS, x: 7, y: 8, z: 9 }]);

  // Restored the way --restore reads a file (as the tests' seed is). Rows for tabs it doesn't have, and
  // badly formed ones, are left out.
  const restored = {
    ...file,
    whiteboards: [
      { tabId: HOME, noteId: BUY_MILK, x: -1, y: -2, z: 4 },
      { tabId: 42, noteId: BUY_MILK, x: 0, y: 0, z: 0 },
      { tabId: HOME, noteId: GARDEN_IDEAS, x: 0.5, y: 0, z: 0 },
    ],
  };
  expect((await api.post("/api/test/reset", { data: restored })).ok()).toBe(true);
  expect((await data(api)).whiteboards).toEqual([{ tabId: HOME, noteId: BUY_MILK, x: -1, y: -2, z: 4 }]);

  // A version 2 file (the seed) has none.
  expect((await api.post("/api/test/reset", { data: seed })).ok()).toBe(true);
  expect((await data(api)).whiteboards).toEqual([]);
});

test("other open pages are told when a note is placed or benched", async ({ page }) => {
  await openNotes(page);
  const reload = () =>
    page.waitForResponse((response) => new URL(response.url()).pathname === "/api/notes" && response.request().method() === "GET", { timeout: 10_000 });

  let reloaded = reload();
  expect((await place(page.request, HOME, GARDEN_IDEAS, { x: 1, y: 1, z: 1 })).ok()).toBe(true);
  expect(((await (await reloaded).json()) as ApiData).whiteboards).toEqual([{ tabId: HOME, noteId: GARDEN_IDEAS, x: 1, y: 1, z: 1 }]);

  reloaded = reload();
  expect((await bench(page.request, HOME, GARDEN_IDEAS)).ok()).toBe(true);
  expect(((await (await reloaded).json()) as ApiData).whiteboards).toEqual([]);
});
