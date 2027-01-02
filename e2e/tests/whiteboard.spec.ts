import { request as newRequest, type APIRequestContext } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { expect, filterRow, openFilter, openNotes, seed, shareTag, test } from "./fixtures";

/*
 * Whiteboard tabs (Specs/whiteboard.md). Stage 1: the data, through the API. Stage 2: the board's display, panning and
 * remembered position. Stage 3: the bench and new notes. Stage 4: dragging, the note menu, offline, and the Layout
 * switch in Settings (most tests still set the layout and places through the API). Stage 5: zoom. Stages 6 and 7: text
 * labels, their data and on the board. Stages 8 and 9: rectangles, likewise. The seed's tabs are Work (1),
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
interface Label {
  tabId: number;
  id: string;
  x: number;
  y: number;
  text: string;
  size: string;
}
interface Rect {
  tabId: number;
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fill?: string;
}
interface ApiData {
  notes: { id: number }[];
  tabs: ApiTab[];
  whiteboards: Placed[];
  whiteboardLabels: Label[];
  whiteboardRects: Rect[];
}

const data = async (session: APIRequestContext) => (await (await session.get("/api/notes")).json()) as ApiData;
const place = (session: APIRequestContext, tabId: number, noteId: number, where: { x: unknown; y: unknown; z: unknown }) =>
  session.put(`/api/tabs/${tabId}/whiteboard/${noteId}`, { data: where });
const bench = (session: APIRequestContext, tabId: number, noteId: number) => session.delete(`/api/tabs/${tabId}/whiteboard/${noteId}`);
const putLabel = (session: APIRequestContext, tabId: number, id: string, label: Record<string, unknown>) =>
  session.put(`/api/tabs/${tabId}/whiteboard-labels/${id}`, { data: label });
const deleteLabel = (session: APIRequestContext, tabId: number, id: string) => session.delete(`/api/tabs/${tabId}/whiteboard-labels/${id}`);
/** Label ids, in the order they sort in (so they're drawn in this order). */
const LABEL_A = "0a6f1f42-6c4e-4b1e-9d38-0d8a0b1c2d3e";
const LABEL_B = "1b7e2e53-7d5f-4c2f-8e49-1e9b1c2d3e4f";
const LABEL_C = "2c8d3d64-8e6a-4d3a-9f5a-2fac2d3e4f5a";
const putRect = (session: APIRequestContext, tabId: number, id: string, rect: Record<string, unknown>) =>
  session.put(`/api/tabs/${tabId}/whiteboard-rects/${id}`, { data: rect });
const deleteRect = (session: APIRequestContext, tabId: number, id: string) => session.delete(`/api/tabs/${tabId}/whiteboard-rects/${id}`);
/** Rectangle ids (version 7 UUIDs, as the app makes), in the order they sort in: older first, so drawn underneath. */
const RECT_A = "0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b";
const RECT_B = "0190a1b2-c3d5-7f60-9b7c-8d9e0f1a2b3c";
const RECT_C = "0190a1b2-c3d6-7071-ac8d-9e0f1a2b3c4d";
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

test("the layout, labels and rectangles are in the backup (version 9), and restored from one", async ({ page }) => {
  const api = page.request;
  expect((await place(api, HOME, GARDEN_IDEAS, { x: 7, y: 8, z: 9 })).ok()).toBe(true);
  expect((await putLabel(api, HOME, LABEL_A, { x: 1, y: 2, text: "Ideas", size: "heading" })).ok()).toBe(true);
  expect((await putRect(api, HOME, RECT_A, { x: -5, y: 6, width: 300, height: 200, fill: "yellow" })).ok()).toBe(true);
  const file = (await (await api.get("/api/notes/download")).json()) as Record<string, unknown>;
  expect(file.version).toBe(9);
  expect(file.whiteboardRects).toEqual([{ tabId: HOME, id: RECT_A, x: -5, y: 6, width: 300, height: 200, fill: "yellow" }]);
  expect(file.whiteboards).toEqual([{ tabId: HOME, noteId: GARDEN_IDEAS, x: 7, y: 8, z: 9 }]);
  expect(file.whiteboardLabels).toEqual([{ tabId: HOME, id: LABEL_A, x: 1, y: 2, text: "Ideas", size: "heading" }]);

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
  expect((await data(api)).whiteboardLabels).toEqual([{ tabId: HOME, id: LABEL_A, x: 1, y: 2, text: "Ideas", size: "heading" }]);

  // Labels of tabs it doesn't have, badly formed ones, and a second one with the same id, are left out.
  const labelled = {
    ...file,
    whiteboardLabels: [
      { tabId: WORK, id: LABEL_B, x: 0, y: 0, text: "Kept", size: "small" },
      { tabId: 42, id: LABEL_A, x: 0, y: 0, text: "No tab", size: "normal" },
      { tabId: WORK, id: LABEL_B, x: 5, y: 5, text: "Again", size: "normal" },
      { tabId: WORK, id: "not-a-uuid", x: 0, y: 0, text: "Bad id", size: "normal" },
      { tabId: WORK, id: LABEL_C, x: 0, y: 0, text: "", size: "normal" },
    ],
  };
  expect((await api.post("/api/test/reset", { data: labelled })).ok()).toBe(true);
  expect((await data(api)).whiteboardLabels).toEqual([{ tabId: WORK, id: LABEL_B, x: 0, y: 0, text: "Kept", size: "small" }]);
  expect((await data(api)).whiteboardRects).toEqual([{ tabId: HOME, id: RECT_A, x: -5, y: 6, width: 300, height: 200, fill: "yellow" }]);

  // Likewise rectangles; ids are kept in lower case. A fill this version doesn't know makes the rectangle badly formed.
  const boxed = {
    ...file,
    whiteboardRects: [
      { tabId: WORK, id: RECT_B.toUpperCase(), x: 0, y: 0, width: 60, height: 40 },
      { tabId: 42, id: RECT_A, x: 0, y: 0, width: 100, height: 100 },
      { tabId: WORK, id: RECT_B, x: 5, y: 5, width: 100, height: 100 },
      { tabId: WORK, id: "not-a-uuid", x: 0, y: 0, width: 100, height: 100 },
      { tabId: WORK, id: RECT_C, x: 0, y: 0, width: 59, height: 100 },
      { tabId: WORK, id: RECT_A, x: 0, y: 0, width: 100, height: 100, fill: "red" },
    ],
  };
  expect((await api.post("/api/test/reset", { data: boxed })).ok()).toBe(true);
  expect((await data(api)).whiteboardRects).toEqual([{ tabId: WORK, id: RECT_B, x: 0, y: 0, width: 60, height: 40 }]);

  // Version 5 files have no rectangles.
  expect((await api.post("/api/test/reset", { data: { ...file, version: 5, whiteboardRects: undefined } })).ok()).toBe(true);
  expect((await data(api)).whiteboardRects).toEqual([]);
  expect((await data(api)).whiteboardLabels).toHaveLength(1);

  // Version 3 files have no labels, and a version 2 file (the seed) has neither.
  expect((await api.post("/api/test/reset", { data: { ...file, version: 3, whiteboardLabels: undefined } })).ok()).toBe(true);
  expect((await data(api)).whiteboardLabels).toEqual([]);
  expect((await data(api)).whiteboards).toHaveLength(1);
  expect((await api.post("/api/test/reset", { data: seed })).ok()).toBe(true);
  expect((await data(api)).whiteboards).toEqual([]);
  expect((await data(api)).whiteboardLabels).toEqual([]);
  expect((await data(api)).whiteboardRects).toEqual([]);
});

test("other open pages are told when a note is placed or benched", async ({ page }) => {
  await openNotes(page);
  // The page asks for only what changed (Specs/offline-and-updates.md, "Only what changed"): the whiteboard rows come whole.
  const reload = () =>
    page.waitForResponse((response) => new URL(response.url()).pathname === "/api/notes/changes" && response.request().method() === "GET", { timeout: 10_000 });

  let reloaded = reload();
  expect((await place(page.request, HOME, GARDEN_IDEAS, { x: 1, y: 1, z: 1 })).ok()).toBe(true);
  expect(((await (await reloaded).json()) as ApiData).whiteboards).toEqual([{ tabId: HOME, noteId: GARDEN_IDEAS, x: 1, y: 1, z: 1 }]);

  reloaded = reload();
  expect((await bench(page.request, HOME, GARDEN_IDEAS)).ok()).toBe(true);
  expect(((await (await reloaded).json()) as ApiData).whiteboards).toEqual([]);
});

// ---- Stage 2: the board ----

/** Makes tab `tabId` a whiteboard, through the API. */
async function makeWhiteboard(page: Page, tabId: number) {
  const tab = (await data(page.request)).tabs.find((other) => other.id === tabId)!;
  const { id: _id, ...request } = tab;
  const saved = await page.request.put(`/api/tabs/${tabId}`, { data: { ...request, layout: "whiteboard" } });
  expect(saved.ok(), await saved.text()).toBe(true);
}

const board = (page: Page) => page.getByTestId("whiteboard");
/** The note on the board whose title contains `text`. */
const boardNote = (page: Page, text: string | RegExp): Locator => board(page).locator("[data-note-id]").filter({ hasText: text });

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

/** The board coordinate at the top-left of the view, from where two notes at known places are drawn. */
async function viewOf(page: Page, text: string | RegExp, at: { x: number; y: number }) {
  const note = await boxOf(boardNote(page, text));
  const area = await boxOf(board(page));
  return { x: Math.round(at.x - (note.x - area.x)), y: Math.round(at.y - (note.y - area.y)) };
}

const saved = (page: Page, tabId: number) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null") as { cx: number; cy: number; zoom: number } | null, `nwsnotes.whiteboard.${tabId}`);

/** The saved position as the board coordinate at the view's top-left (it's saved as the middle of the view, with the zoom). */
const savedTopLeft = (page: Page, tabId: number) =>
  page.evaluate((key) => {
    const position = JSON.parse(localStorage.getItem(key) ?? "null") as { cx: number; cy: number; zoom: number } | null;
    const element = document.querySelector<HTMLElement>("[data-testid=whiteboard]");
    if (!position || !element) return null;
    return { x: Math.round(position.cx - element.clientWidth / position.zoom / 2), y: Math.round(position.cy - element.clientHeight / position.zoom / 2) };
  }, `nwsnotes.whiteboard.${tabId}`);

test("a whiteboard tab shows its placed notes at their places, in z order, in place of the list", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 100, y: 50, z: 5 });
  await place(page.request, HOME, GARDEN_IDEAS, { x: 400, y: 300, z: 1 });
  await place(page.request, HOME, HOLIDAY_PLANS, { x: -250, y: 700, z: 3 });
  await page.goto(`/?tab=${HOME}`);

  await expect(board(page)).toBeVisible();
  await expect(page.locator(".note-list")).toHaveCount(0);
  // The filter row and the new-note area stay as they are.
  await expect(filterRow(page)).toBeVisible();
  await expect(page.locator(".new-note")).toBeVisible();

  // Only placed notes are drawn: "Book flights" is on the bench.
  await expect(board(page).locator("[data-note-id]")).toHaveCount(3);
  await expect(boardNote(page, "Book flights")).toHaveCount(0);

  // Drawn in z order, so the highest z is on top.
  expect(await board(page).locator("[data-note-id]").evaluateAll((items) => items.map((item) => Number((item as HTMLElement).dataset.noteId)))).toEqual([
    GARDEN_IDEAS,
    HOLIDAY_PLANS,
    BUY_MILK,
  ]);

  // Where they're drawn follows their places (the board's own pixels).
  const milk = await boxOf(boardNote(page, "Buy milk"));
  const garden = await boxOf(boardNote(page, "Garden ideas"));
  const holiday = await boxOf(boardNote(page, "Holiday plans"));
  expect(garden.x - milk.x).toBe(300);
  expect(garden.y - milk.y).toBe(250);
  expect(holiday.x - milk.x).toBe(-350);
  expect(holiday.y - milk.y).toBe(650);
});

test("a note on the board is a bordered rectangle, no wider than 200px, with its title and tags", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  const long = await page.request.post("/api/notes", {
    data: { titleText: "A very long title that has to wrap onto several lines because the note is never wider than two hundred pixels", tagIds: [2] },
  });
  const { id } = (await long.json()) as { id: number };
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await place(page.request, HOME, id, { x: 0, y: 200, z: 2 });
  await page.goto(`/?tab=${HOME}`);

  const milk = boardNote(page, "Buy milk");
  const note = milk.locator(".board-note");
  await expect(note).toHaveCSS("border-top-width", "1px");
  // Tags as the list shows them: Home is what the tab filters on, so only Shopping is left.
  await expect(milk).toContainText("Shopping");
  await expect(milk).not.toContainText("Home");
  // It fits its content, between about 80px and 200px; a long title wraps.
  const milkBox = await boxOf(milk);
  expect(milkBox.width).toBeGreaterThanOrEqual(80);
  expect(milkBox.width).toBeLessThan(200);
  const wide = await boxOf(boardNote(page, "A very long title"));
  expect(wide.width).toBe(200);
  expect(wide.height).toBeGreaterThan(milkBox.height * 2);
  // The ellipsis button is in the top-right corner.
  const button = await boxOf(boardNote(page, "A very long title").getByRole("button", { name: "Note actions" }));
  expect(button.x + button.width).toBeGreaterThan(wide.x + wide.width - 12);
  expect(button.y).toBeLessThan(wide.y + 12);
});

test("a note is tinted with its tag's colour on the board, as in the list", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);
  const note = boardNote(page, "Buy milk").locator(".board-note");
  await expect(note).toHaveClass(/\btinted\b/);
  await expect(note).not.toHaveCSS("background-color", "rgb(255, 255, 255)");
});

test("the board's scroll extent reaches half a view beyond the furthest note, and the bars are always shown", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 3000, y: 2000, z: 1 });
  await place(page.request, HOME, GARDEN_IDEAS, { x: -2000, y: -1500, z: 2 });
  await page.goto(`/?tab=${HOME}`);
  await expect(boardNote(page, "Buy milk")).toBeAttached();

  await expect(board(page)).toHaveCSS("overflow-x", "scroll");
  await expect(board(page)).toHaveCSS("overflow-y", "scroll");
  const extent = await board(page).evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    scrollHeight: element.scrollHeight,
    width: element.clientWidth,
    height: element.clientHeight,
  }));
  // The notes span 5000 x 3500 (plus their own size); a half view lies beyond each end.
  expect(extent.scrollWidth).toBeGreaterThanOrEqual(5000 + extent.width);
  expect(extent.scrollHeight).toBeGreaterThanOrEqual(3500 + extent.height);
  expect(extent.scrollWidth).toBeLessThan(5000 + extent.width + 400);

  // Scrolling right to the end shows the furthest note, with the margin still to come.
  await board(page).evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
    element.scrollTop = element.scrollHeight;
  });
  await expect(boardNote(page, "Buy milk")).toBeInViewport();
});

test("dragging empty board pans it, and a press on a note doesn't", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  // Close enough that the board, which opens centred on the notes, shows both.
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await place(page.request, HOME, GARDEN_IDEAS, { x: 300, y: 200, z: 2 });
  await page.goto(`/?tab=${HOME}`);
  const milk = boardNote(page, "Buy milk");
  await expect(milk).toBeInViewport();

  const area = await boxOf(board(page));
  const before = await boxOf(milk);
  // Empty board, away from the note and the scrollbars.
  const start = { x: area.x + area.width / 2, y: area.y + area.height - 80 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y - 30, { steps: 5 });
  await page.mouse.move(start.x + 120, start.y - 50, { steps: 5 });
  await page.mouse.up();
  // The board followed the pointer: the notes moved with it.
  await expect.poll(async () => (await boxOf(milk)).x - before.x).toBe(120);
  expect((await boxOf(milk)).y - before.y).toBe(-50);

  // Pressing on a note and dragging moves the note (stage 4), but leaves the board where it is.
  const garden = await boxOf(boardNote(page, "Garden ideas"));
  const now = await boxOf(milk.locator(".board-note-title"));
  await page.mouse.move(now.x + 5, now.y + 5);
  await page.mouse.down();
  await page.mouse.move(now.x + 105, now.y + 105, { steps: 5 });
  await page.mouse.up();
  const gardenAfter = await boxOf(boardNote(page, "Garden ideas"));
  expect(gardenAfter.x).toBe(garden.x);
  expect(gardenAfter.y).toBe(garden.y);
});

test("panning past the furthest notes goes on, as the extent grows", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);
  const milk = boardNote(page, "Buy milk");
  await expect(milk).toBeInViewport();

  const area = await boxOf(board(page));
  const before = await boxOf(milk);
  // Drag left a long way in several goes, each further than the board could scroll from the start.
  for (let go = 0; go < 4; go++) {
    // Along the top, clear of the bench and the button bar in the bottom-left corner.
    await page.mouse.move(area.x + 50, area.y + 60);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width - 60, area.y + 60, { steps: 8 });
    await page.mouse.up();
  }
  const moved = await boxOf(milk);
  expect(moved.x - before.x).toBeGreaterThan(area.width * 2);
});

test("a board opens at the notes' middle, or the origin with none", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await page.goto(`/?tab=${HOME}`);
  await expect(board(page)).toBeVisible();
  // No notes: the view is centred on the origin.
  const empty = await page.evaluate((key) => localStorage.getItem(key), `nwsnotes.whiteboard.${HOME}`);
  expect(empty).toBeNull();

  await place(page.request, HOME, BUY_MILK, { x: 5000, y: 5000, z: 1 });
  await page.reload();
  // The notes are centred: the one note is in the middle of the view (once the board has settled).
  const centreOffset = async () => {
    const area = await boxOf(board(page));
    const milk = await boxOf(boardNote(page, "Buy milk"));
    return Math.max(Math.abs(milk.x + milk.width / 2 - (area.x + area.width / 2)), Math.abs(milk.y + milk.height / 2 - (area.y + area.height / 2)));
  };
  await expect.poll(centreOffset).toBeLessThanOrEqual(2);
});

test("each device remembers its position on each whiteboard, which a reload goes back to", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await place(page.request, HOME, GARDEN_IDEAS, { x: 300, y: 200, z: 2 });
  await page.goto(`/?tab=${HOME}`);
  await expect(boardNote(page, "Buy milk")).toBeInViewport();

  const area = await boxOf(board(page));
  await page.mouse.move(area.x + area.width / 2, area.y + area.height - 80);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width / 2 - 300, area.y + area.height - 140, { steps: 6 });
  await page.mouse.up();
  const where = await viewOf(page, "Buy milk", { x: 0, y: 0 });
  // Written as the board scrolls, a few times a second at most: the last position is there soon after.
  await expect.poll(() => savedTopLeft(page, HOME)).toEqual(where);
  expect((await saved(page, HOME))!.zoom).toBe(1);

  await page.reload();
  await expect(board(page)).toBeVisible();
  await expect(boardNote(page, "Buy milk")).toBeAttached();
  expect(await viewOf(page, "Buy milk", { x: 0, y: 0 })).toEqual(where);

  // Another whiteboard has its own position.
  expect(await saved(page, WORK)).toBeNull();
});

test("a placed note the filter row hides leaves the board, and comes back where it was", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 100, y: 100, z: 1 });
  await place(page.request, HOME, GARDEN_IDEAS, { x: 400, y: 100, z: 2 });
  await page.goto(`/?tab=${HOME}`);
  await expect(board(page).locator("[data-note-id]")).toHaveCount(2);

  // Only Shopping notes: "Garden ideas" (Ideas) goes.
  await (await openFilter(page, "Topic")).getByRole("checkbox", { name: "Shopping" }).check();
  await expect(board(page).locator("[data-note-id]")).toHaveCount(1);
  await expect(boardNote(page, "Garden ideas")).toHaveCount(0);
  expect((await data(page.request)).whiteboards.some((row) => row.noteId === GARDEN_IDEAS)).toBe(true);

  await (await openFilter(page, "Topic")).getByRole("checkbox", { name: "Shopping" }).uncheck();
  await expect(board(page).locator("[data-note-id]")).toHaveCount(2);
  // Back at the same place relative to the other note (the view may have moved meanwhile).
  const milk = await boxOf(boardNote(page, "Buy milk"));
  const after = await boxOf(boardNote(page, "Garden ideas"));
  expect(after.x - milk.x).toBe(300);
  expect(after.y - milk.y).toBe(0);
});

test("another page's placement shows on an open board", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);
  await expect(board(page).locator("[data-note-id]")).toHaveCount(1);

  const other = await newRequest.newContext({ baseURL: page.url().split("/?")[0], storageState: await page.context().storageState() });
  expect((await place(other, HOME, GARDEN_IDEAS, { x: 300, y: 0, z: 2 })).ok()).toBe(true);
  await expect(board(page).locator("[data-note-id]")).toHaveCount(2);
  expect((await bench(other, HOME, BUY_MILK)).ok()).toBe(true);
  await expect(board(page).locator("[data-note-id]")).toHaveCount(1);
  await other.dispose();
});

test("a whiteboard tab in a side-by-side column is a list there, and a board when shown on its own", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/?tab=${HOME}`);
  await expect(board(page)).toBeVisible();

  await page.getByRole("tablist", { name: "Tabs", exact: true }).locator(".tab-more-button").click();
  await page.getByRole("menuitem", { name: "Side by side" }).click();
  await expect(page.locator(".side-column")).toHaveCount(2);
  await expect(board(page)).toHaveCount(0);
  // Every note the tab shows is listed, placed or not.
  const column = page.getByRole("region", { name: /^Column 1: / });
  await expect(column.locator("li[data-note-id]").filter({ hasText: "Buy milk" })).toBeVisible();
  await expect(column.locator("li[data-note-id]").filter({ hasText: "Garden ideas" })).toBeVisible();
});

test("the tab editor shows the Layout switch on, and hides the list's options, for a whiteboard tab", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await page.goto(`/settings/tabs/${HOME}`);
  await expect(page.getByRole("switch", { name: "Show as a whiteboard" })).toBeChecked();
  // While the tab is a whiteboard, the options that only apply to lists aren't offered.
  await expect(page.getByRole("switch", { name: "Show in hierarchy" })).toHaveCount(0);
  await expect(page.getByLabel("Sort by")).toHaveCount(0);
});

// ---- Stage 3: the bench and new notes ----

const benchPanel = (page: Page) => page.getByRole("region", { name: "Bench" });
const benchRows = (page: Page) => benchPanel(page).locator("li[data-bench-note-id]");
const benchToggle = (page: Page) => page.getByRole("button", { name: /^(Show|Hide) the bench$/ });
/** The title text of each bench row, top to bottom. */
const benchTitles = (page: Page) => benchRows(page).locator(".whiteboard-bench-title").allTextContents();

/** Adds a note in the add area (Enter), or at the top (Ctrl+Enter). */
async function addNote(page: Page, title: string, key = "Enter") {
  const box = page.getByRole("textbox", { name: "New note" });
  await box.fill(title);
  await box.press(key);
}

test("the bench lists the tab's notes that aren't on the board, one per row, in the tab's order", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  const long = await page.request.post("/api/notes", { data: { titleText: "A title of more than twenty characters", tagIds: [2] } });
  expect(long.ok()).toBe(true);
  await page.goto(`/?tab=${HOME}`);

  await expect(benchPanel(page)).toBeVisible();
  // Everything the tab shows apart from "Buy milk" (placed), the Bin note (not shown) and by order: newest at the bottom.
  await expect.poll(() => benchTitles(page)).toEqual(["Handwritten note", "Holiday plans", "Book flights", "Garden ideas", "A title of more tha…"]);
  // The start of the title, cut to 20 characters with an ellipsis.
  expect((await benchTitles(page))[4]).toHaveLength(20);
  // A drag handle in each row, which is about half the height of a note in the list, or less.
  await expect(benchRows(page).first().locator(".whiteboard-bench-grip")).toBeVisible();
  const row = (await benchRows(page).nth(2).boundingBox())!;
  expect(row.height).toBeLessThan(32);
  // No tags or buttons in a row.
  await expect(benchPanel(page).getByRole("button")).toHaveCount(0);
  // They aren't on the board.
  await expect(board(page).locator("[data-note-id]")).toHaveCount(1);
});

test("each bench row has its note's background colour: its tag's colour, shaded by its Lifetime", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  const waiting = await page.request.post("/api/notes", { data: { titleText: "On hold", tagIds: [HOME] } });
  expect(waiting.ok()).toBe(true);
  const { id } = (await waiting.json()) as { id: number };
  expect((await page.request.put(`/api/notes/${id}/lifetime`, { data: { lifetime: "Waiting" } })).ok()).toBe(true);
  await page.goto(`/?tab=${HOME}`);

  const milk = benchRows(page).filter({ hasText: "Buy milk" });
  await expect(milk).toHaveClass(/\btinted\b/);
  await expect(milk).not.toHaveCSS("background-color", "rgb(255, 255, 255)");
  const onHold = benchRows(page).filter({ hasText: "On hold" });
  await expect(onHold).toHaveClass(/\btinted\b/);
  // The same tag's colour in the darker Waiting shade, as in the list.
  const background = (row: Locator) => row.evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(await background(onHold)).not.toBe(await background(milk));
});

test("the button bar's toggle shows and hides the bench, with a badge counting what's on it", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);

  // The bar is in the bottom-left corner of the tab area, over the board.
  const area = await boxOf(board(page));
  const bar = await boxOf(page.getByRole("toolbar", { name: "Whiteboard" }));
  expect(bar.x).toBeLessThan(area.x + 40);
  expect(bar.y + bar.height).toBeGreaterThan(area.y + area.height - 60);
  expect(bar.y + bar.height).toBeLessThanOrEqual(area.y + area.height);

  // Four benched: the handwritten note, Holiday plans, Book flights, Garden ideas.
  await expect(benchToggle(page)).toHaveAccessibleName("Hide the bench");
  await expect(page.getByLabel("4 on the bench")).toHaveText("4");
  // The bench floats above the bar.
  const benchBox = await boxOf(benchPanel(page));
  expect(benchBox.y + benchBox.height).toBeLessThanOrEqual(bar.y);

  await benchToggle(page).click();
  await expect(benchPanel(page)).toHaveCount(0);
  await expect(benchToggle(page)).toHaveAccessibleName("Show the bench");
  // The badge stays while the bench is hidden.
  await expect(page.getByLabel("4 on the bench")).toBeVisible();
  await benchToggle(page).click();
  await expect(benchPanel(page)).toBeVisible();

  // Nothing on the bench: no badge.
  for (const note of [7, 8, 9, 6]) await place(page.request, HOME, note, { x: note * 10, y: 0, z: note });
  await page.reload();
  await expect(board(page).locator("[data-note-id]")).toHaveCount(5);
  await expect(page.getByLabel(/on the bench$/)).toHaveCount(0);
  await expect(benchPanel(page).getByText("No notes on the bench.")).toBeVisible();
});

test("with many notes on the bench, it scrolls up and down", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  for (let n = 1; n <= 40; n++) await page.request.post("/api/notes", { data: { titleText: `Bench note ${n}`, tagIds: [2] } });
  await page.goto(`/?tab=${HOME}`);
  await expect(page.getByLabel("45 on the bench")).toBeVisible();

  const scrolls = await benchPanel(page).evaluate((element) => ({
    overflowY: getComputedStyle(element).overflowY,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(scrolls.overflowY).toBe("auto");
  expect(scrolls.scrollHeight).toBeGreaterThan(scrolls.clientHeight);
  // It stays within the board, above the bar.
  const area = await boxOf(board(page));
  const benchBox = await boxOf(benchPanel(page));
  expect(benchBox.y).toBeGreaterThanOrEqual(area.y);
  await benchPanel(page).evaluate((element) => (element.scrollTop = element.scrollHeight));
  await expect(benchRows(page).last()).toBeInViewport();
});

test("a note arriving from elsewhere goes on the bench, not the board", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await page.goto(`/?tab=${HOME}`);
  await expect(page.getByLabel("5 on the bench")).toBeVisible();

  // Tagged Home by another device (the API stands in): the open page hears of it and benches it.
  const made = await page.request.post("/api/notes", { data: { titleText: "From my phone", tagIds: [2] } });
  expect(made.ok()).toBe(true);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.reload();
  await expect(benchRows(page).filter({ hasText: "From my phone" })).toHaveCount(1);
  await expect(boardNote(page, "From my phone")).toHaveCount(0);
  expect((await data(page.request)).whiteboards).toEqual([]);
});

test("a note added in the add area goes on the board, in the middle of the view", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 3 });
  await page.goto(`/?tab=${HOME}`);
  await expect(boardNote(page, "Buy milk")).toBeVisible();

  await addNote(page, "Straight on");
  const added = boardNote(page, "Straight on");
  await expect(added).toBeVisible();
  // Not on the bench.
  await expect(benchRows(page).filter({ hasText: "Straight on" })).toHaveCount(0);
  // Its centre is about the centre of the view (its size is estimated when it's placed).
  const area = await boxOf(board(page));
  const note = await boxOf(added);
  expect(Math.abs(note.x + note.width / 2 - (area.x + area.width / 2))).toBeLessThan(40);
  expect(Math.abs(note.y + note.height / 2 - (area.y + area.height / 2))).toBeLessThan(40);
  // Saved on top (the note, and so its place, is saved in the background).
  await expect.poll(async () => (await data(page.request)).whiteboards.filter((row) => row.tabId === HOME).length).toBe(2);
  const saved = (await data(page.request)).whiteboards.find((row) => row.tabId === HOME && row.noteId !== BUY_MILK)!;
  expect(saved.z).toBe(4);
  expect(saved.x).toBe(Math.round(saved.x));
});

test("notes added one after another, with the same title, fan out down and right", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await page.goto(`/?tab=${HOME}`);
  await expect(board(page)).toBeVisible();

  await addNote(page, "Same");
  await expect(boardNote(page, "Same")).toHaveCount(1);
  await addNote(page, "Same");
  await expect(boardNote(page, "Same")).toHaveCount(2);
  await addNote(page, "Same");
  await expect(boardNote(page, "Same")).toHaveCount(3);

  // The notes, and so their places, are saved in the background.
  await expect.poll(async () => (await data(page.request)).whiteboards.filter((row) => row.tabId === HOME).length).toBe(3);
  const places = (await data(page.request)).whiteboards.filter((row) => row.tabId === HOME).sort((a, b) => a.z - b.z);
  expect(places[1]!.x - places[0]!.x).toBe(16);
  expect(places[1]!.y - places[0]!.y).toBe(16);
  expect(places[2]!.x - places[1]!.x).toBe(16);
  expect(places[2]!.y - places[1]!.y).toBe(16);
});

test("adding at the top adds as usual on a whiteboard, with no edit-order button, and multi-select is greyed out", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await page.goto(`/?tab=${HOME}`);
  await expect(board(page)).toBeVisible();

  await expect(filterRow(page).getByRole("button", { name: /Edit order|Finish ordering/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Show all tags" }).click();
  const select = page.locator(".new-note").getByRole("button", { name: "Select notes to change their tags" });
  await expect(select).toBeDisabled();
  await expect(select).toHaveAttribute("title", "Not available on a whiteboard");

  // Ctrl+Enter is a plain add: on the board, and no order saved.
  let orderSaved = false;
  page.on("request", (request) => {
    if (/\/api\/notes\/order$/.test(request.url())) orderSaved = true;
  });
  await addNote(page, "Not at the top", "Control+Enter");
  await expect(boardNote(page, "Not at the top")).toBeVisible();
  await page.waitForTimeout(300);
  expect(orderSaved).toBe(false);

  // A list tab still has them.
  await page.goto(`/?tab=${WORK}`);
  await expect(page.locator(".note-list")).toBeVisible();
  await expect(filterRow(page).getByRole("button", { name: "Edit order" })).toBeVisible();
  await expect(page.locator(".new-note").getByRole("button", { name: "Select notes to change their tags" })).toBeEnabled();
});

test("a note added offline goes on the board, and its place is saved with it once back online", async ({ page, context }) => {
  await makeWhiteboard(page, HOME);
  await page.goto(`/?tab=${HOME}`);
  await expect(board(page)).toBeVisible();

  await context.setOffline(true);
  await addNote(page, "Written offline");
  await expect(boardNote(page, "Written offline")).toBeVisible();
  await expect(benchRows(page).filter({ hasText: "Written offline" })).toHaveCount(0);
  expect((await data(page.request)).whiteboards).toEqual([]);

  // Back online: the add is sent, then the place, under the note's real id.
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await data(page.request)).whiteboards.length, { timeout: 15_000 }).toBe(1);
  const { notes, whiteboards } = await data(page.request);
  const added = (notes as { id: number; titleText?: string }[]).find((note) => note.titleText === "Written offline")!;
  expect(whiteboards[0]).toMatchObject({ tabId: HOME, noteId: added.id });
  await page.reload();
  await expect(boardNote(page, "Written offline")).toBeVisible();
});

// ---- Stage 4: moving notes, the note menu, offline, and the Layout switch ----

/** A mouse drag from one point to another, in steps, with a pause before letting go (for edge scrolling, `hold` ms). */
async function mouseDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, hold = 0) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y + 10, { steps: 2 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  if (hold > 0) await page.waitForTimeout(hold);
  await page.mouse.up();
}

const centre = (box: { x: number; y: number; width: number; height: number }) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
const row = async (page: Page, noteId: number) => (await data(page.request)).whiteboards.find((other) => other.tabId === HOME && other.noteId === noteId);
const noteMenu = (page: Page) => page.getByRole("menu", { name: "Note actions" });
async function openMenu(page: Page, text: string) {
  await boardNote(page, text).getByRole("button", { name: "Note actions" }).click();
  await expect(noteMenu(page)).toBeVisible();
}

/** The Layout switch's label: clicking it flips the switch, whose own box is hidden under the drawn track. */
const layoutLabel = (page: Page) => page.locator("label.switch").filter({ has: page.getByRole("switch", { name: "Show as a whiteboard" }) });

test("the Layout switch in Settings makes a tab a whiteboard with every note on the bench, and back to a list keeps the places", async ({ page }) => {
  await page.goto(`/settings/tabs/${HOME}`);
  const layout = page.getByRole("switch", { name: "Show as a whiteboard" });
  await expect(layout).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Show in hierarchy" })).toBeVisible();
  await layoutLabel(page).click();
  await expect(layout).toBeChecked();
  await expect(page.getByRole("switch", { name: "Show in hierarchy" })).toHaveCount(0);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  expect((await data(page.request)).tabs.find((tab) => tab.id === HOME)?.layout).toBe("whiteboard");

  await page.goto(`/?tab=${HOME}`);
  await expect(board(page)).toBeVisible();
  await expect(board(page).locator("[data-note-id]")).toHaveCount(0);
  await expect(page.getByLabel("5 on the bench")).toBeVisible();

  // A note placed, then the tab back to a list: the place is kept for next time.
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/settings/tabs/${HOME}`);
  await layoutLabel(page).click();
  await expect(page.getByRole("switch", { name: "Show as a whiteboard" })).not.toBeChecked();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  await page.goto(`/?tab=${HOME}`);
  await expect(page.locator(".note-list")).toBeVisible();
  expect(await row(page, BUY_MILK)).toEqual({ tabId: HOME, noteId: BUY_MILK, x: 0, y: 0, z: 1 });
});

test("a note dragged from the bench is placed where it's let go, on top", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 4 });
  await page.goto(`/?tab=${HOME}`);
  const milk = await boxOf(boardNote(page, "Buy milk"));
  const garden = benchRows(page).filter({ hasText: "Garden ideas" });
  const target = { x: milk.x + 150, y: milk.y + 90 };

  await mouseDrag(page, centre(await boxOf(garden)), target);
  await expect(boardNote(page, "Garden ideas")).toBeVisible();
  await expect(garden).toHaveCount(0);
  await expect(page.getByLabel("3 on the bench")).toBeVisible();
  // Held 16px in and 12px down from its top-left corner, so that's where it lands (Buy milk is at 0, 0).
  const placed = await boxOf(boardNote(page, "Garden ideas"));
  expect(Math.abs(placed.x - (target.x - 16))).toBeLessThanOrEqual(1);
  expect(Math.abs(placed.y - (target.y - 12))).toBeLessThanOrEqual(1);
  await expect.poll(() => row(page, GARDEN_IDEAS)).toMatchObject({ z: 5 });
  const saved = (await row(page, GARDEN_IDEAS))!;
  expect(Math.abs(saved.x - (target.x - 16 - milk.x))).toBeLessThanOrEqual(1);
  expect(Math.abs(saved.y - (target.y - 12 - milk.y))).toBeLessThanOrEqual(1);
});

test("a note let go off the board, over the bench, or after Escape stays where it was", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);
  const garden = benchRows(page).filter({ hasText: "Garden ideas" });
  const start = centre(await boxOf(garden));

  // Over the bench itself.
  await mouseDrag(page, start, { x: start.x + 20, y: start.y - 20 });
  // Off the board: over the add area.
  const addArea = await boxOf(page.locator(".new-note"));
  await mouseDrag(page, start, centre(addArea));
  // Escape before letting go.
  const area = await boxOf(board(page));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2, { steps: 8 });
  await page.keyboard.press("Escape");
  await page.mouse.up();

  await expect(garden).toHaveCount(1);
  await expect(boardNote(page, "Garden ideas")).toHaveCount(0);
  expect(await row(page, GARDEN_IDEAS)).toBeUndefined();

  // A placed note let go off the board goes back to where it was. (The board may have scrolled on the way past its edge.)
  await mouseDrag(page, centre(await boxOf(boardNote(page, "Buy milk").locator(".board-note-title"))), centre(addArea));
  await expect(boardNote(page, "Buy milk")).toBeVisible();
  expect(await row(page, BUY_MILK)).toEqual({ tabId: HOME, noteId: BUY_MILK, x: 0, y: 0, z: 1 });
});

test("a note dragged by its title moves with the pointer and comes to the front", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await place(page.request, HOME, GARDEN_IDEAS, { x: 300, y: 200, z: 2 });
  await page.goto(`/?tab=${HOME}`);
  const title = boardNote(page, "Buy milk").locator(".board-note-title");
  const from = centre(await boxOf(title));

  await mouseDrag(page, from, { x: from.x + 120, y: from.y + 70 });
  await expect.poll(() => row(page, BUY_MILK)).toEqual({ tabId: HOME, noteId: BUY_MILK, x: 120, y: 70, z: 3 });
  // Drawn last: on top of the others.
  expect(await board(page).locator("[data-note-id]").evaluateAll((items) => items.map((item) => Number((item as HTMLElement).dataset.noteId)))).toEqual([
    GARDEN_IDEAS,
    BUY_MILK,
  ]);
  // Not in the History.
  expect(((await (await page.request.get("/api/history?limit=1")).json()) as { changes: { summary: string }[] }).changes[0]!.summary).not.toMatch(/Buy milk/);
});

test("a click on a link in a note's title still works, but not at the end of a drag", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  const made = await page.request.post("/api/notes", { data: { titleText: "See https://example.com/page now", tagIds: [2] } });
  const { id } = (await made.json()) as { id: number };
  await place(page.request, HOME, id, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);
  // No network in tests: answer the link here.
  await page.context().route("https://example.com/**", (route) => route.fulfill({ body: "ok" }));
  const link = boardNote(page, "See").getByRole("link");
  const opened: string[] = [];
  page.context().on("page", (other) => opened.push(other.url()));

  // A drag that starts and ends on the link moves the note, and doesn't follow the link.
  const from = centre(await boxOf(link));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y, { steps: 4 });
  await page.mouse.move(from.x + 1, from.y, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(opened).toEqual([]);
  // A plain click follows it.
  const popup = page.waitForEvent("popup");
  await link.click();
  expect((await popup).url()).toContain("example.com/page");
});

test("dragging a note to the board's edge scrolls the board that way", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await place(page.request, HOME, GARDEN_IDEAS, { x: 150, y: 100, z: 2 });
  await page.goto(`/?tab=${HOME}`);
  const area = await boxOf(board(page));
  const gardenBefore = await boxOf(boardNote(page, "Garden ideas"));
  const from = centre(await boxOf(boardNote(page, "Buy milk").locator(".board-note-title")));

  // Held just inside the right-hand edge for a while: the board scrolls right (the other notes go left).
  await mouseDrag(page, from, { x: area.x + area.width - 15, y: from.y }, 1000);
  const gardenAfter = await boxOf(boardNote(page, "Garden ideas"));
  expect(gardenBefore.x - gardenAfter.x).toBeGreaterThan(200);
  // Dropped there: far to the right of where the view started.
  await expect.poll(async () => (await row(page, BUY_MILK))!.x).toBeGreaterThan(150 + area.width / 2);
});

test("the note menu hides a note, and sends it to the back or brings it to the front", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await place(page.request, HOME, GARDEN_IDEAS, { x: 50, y: 30, z: 2 });
  await page.goto(`/?tab=${HOME}`);

  // In its order: Hide, the list's actions, then the z-order options. Buy milk is already at the back.
  await openMenu(page, "Buy milk");
  await expect(noteMenu(page).getByRole("menuitem")).toHaveText(["Hide", "Edit note", "Waiting", "Archive", "Set due date", "Send to back", "Bring to front"]);
  await expect(noteMenu(page).getByRole("menuitem", { name: "Send to back" })).toBeDisabled();
  await noteMenu(page).getByRole("menuitem", { name: "Bring to front" }).click();
  await expect(noteMenu(page)).toHaveCount(0);
  await expect.poll(() => row(page, BUY_MILK)).toMatchObject({ x: 0, y: 0, z: 3 });

  await openMenu(page, "Buy milk");
  await expect(noteMenu(page).getByRole("menuitem", { name: "Bring to front" })).toBeDisabled();
  await noteMenu(page).getByRole("menuitem", { name: "Send to back" }).click();
  await expect.poll(() => row(page, BUY_MILK)).toMatchObject({ z: 1 });

  // Escape closes it without doing anything.
  await openMenu(page, "Garden ideas");
  await page.keyboard.press("Escape");
  await expect(noteMenu(page)).toHaveCount(0);

  // Hide: back on the bench.
  await openMenu(page, "Garden ideas");
  await noteMenu(page).getByRole("menuitem", { name: "Hide" }).click();
  await expect(boardNote(page, "Garden ideas")).toHaveCount(0);
  await expect(benchRows(page).filter({ hasText: "Garden ideas" })).toHaveCount(1);
  await expect.poll(() => row(page, GARDEN_IDEAS)).toBeUndefined();
});

test("the note menu's list actions work as the list's buttons do", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);

  // Edit opens the add area for it.
  await openMenu(page, "Buy milk");
  await noteMenu(page).getByRole("menuitem", { name: "Edit note" }).click();
  const box = page.getByRole("textbox", { name: "Note title" });
  await expect(box).toHaveValue("Buy milk");
  await box.fill("Buy oat milk");
  await page.getByRole("button", { name: "Update" }).click();
  await expect(boardNote(page, "Buy oat milk")).toBeVisible();

  // Waiting, then the menu offers Reinstate.
  await openMenu(page, "Buy oat milk");
  await noteMenu(page).getByRole("menuitem", { name: "Waiting" }).click();
  await openMenu(page, "Buy oat milk");
  await expect(noteMenu(page).getByRole("menuitem")).toHaveText(["Hide", "Edit note", "Reinstate", "Archive", "Set due date", "Send to back", "Bring to front"]);
  await page.keyboard.press("Escape");
  // It stays on the board, where it was.
  expect(await row(page, BUY_MILK)).toEqual({ tabId: HOME, noteId: BUY_MILK, x: 0, y: 0, z: 1 });
});

test("a finger drags a note by its title, and a bench note by its handle", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Finger drags need the touchscreen");
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);
  const cdp = await page.context().newCDPSession(page);
  const touchDrag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x, y: from.y }] });
    for (let step = 1; step <= 10; step++) {
      const x = from.x + ((to.x - from.x) * step) / 10;
      const y = from.y + ((to.y - from.y) * step) / 10;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };

  const from = centre(await boxOf(boardNote(page, "Buy milk").locator(".board-note-title")));
  await touchDrag(from, { x: from.x + 80, y: from.y + 60 });
  await expect.poll(() => row(page, BUY_MILK)).toMatchObject({ x: 80, y: 60 });

  const grip = benchRows(page).filter({ hasText: "Garden ideas" }).locator(".whiteboard-bench-grip");
  const milk = await boxOf(boardNote(page, "Buy milk"));
  await touchDrag(centre(await boxOf(grip)), { x: milk.x + 40, y: milk.y + 150 });
  await expect(boardNote(page, "Garden ideas")).toBeVisible();
  await expect.poll(async () => (await row(page, GARDEN_IDEAS)) !== undefined).toBe(true);
});

test("notes moved, placed and hidden offline show straight away and are saved once back online", async ({ page, context }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await place(page.request, HOME, HOLIDAY_PLANS, { x: 300, y: 0, z: 2 });
  await page.goto(`/?tab=${HOME}`);
  await expect(boardNote(page, "Buy milk")).toBeVisible();

  await context.setOffline(true);
  const from = centre(await boxOf(boardNote(page, "Buy milk").locator(".board-note-title")));
  await mouseDrag(page, from, { x: from.x + 40, y: from.y + 50 });
  const milk = await boxOf(boardNote(page, "Buy milk"));
  await mouseDrag(page, centre(await boxOf(benchRows(page).filter({ hasText: "Garden ideas" }))), { x: milk.x + 30, y: milk.y + 120 });
  await expect(boardNote(page, "Garden ideas")).toBeVisible();
  await openMenu(page, "Holiday plans");
  await noteMenu(page).getByRole("menuitem", { name: "Hide" }).click();
  await expect(benchRows(page).filter({ hasText: "Holiday plans" })).toHaveCount(1);
  // Nothing has reached the server yet.
  expect((await data(page.request)).whiteboards).toHaveLength(2);
  expect(await row(page, BUY_MILK)).toMatchObject({ x: 0, y: 0 });

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => row(page, BUY_MILK), { timeout: 15_000 }).toMatchObject({ x: 40, y: 50 });
  await expect.poll(async () => (await row(page, GARDEN_IDEAS)) !== undefined).toBe(true);
  expect(await row(page, HOLIDAY_PLANS)).toBeUndefined();
  await page.reload();
  await expect(boardNote(page, "Garden ideas")).toBeVisible();
  await expect(boardNote(page, "Holiday plans")).toHaveCount(0);
});

// ---- Stage 5: zoom ----

const zoomOut = (page: Page) => page.getByRole("button", { name: "Zoom out" });
const zoomIn = (page: Page) => page.getByRole("button", { name: "Zoom in" });
/** The percentage button: shows the zoom, and goes back to 100%. */
const zoomLevel = (page: Page) => page.getByRole("button", { name: /^Zoom \d+%: back to 100%$/ });
const zoomFit = (page: Page) => page.getByRole("button", { name: "Zoom to fit all" });

/** The middle of the board's visible area, without its scrollbars. */
const viewMiddle = (page: Page) =>
  board(page).evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return { x: bounds.left + element.clientLeft + element.clientWidth / 2, y: bounds.top + element.clientTop + element.clientHeight / 2 };
  });

/** Clicks Zoom out or Zoom in until the percentage reads `percent`. */
async function zoomTo(page: Page, percent: string) {
  const level = async () => Number((await zoomLevel(page).textContent())!.replace("%", ""));
  const goal = Number(percent.replace("%", ""));
  // From a level between two steps too (a saved or fitted zoom).
  for (let clicks = 0; clicks < 12; clicks++) {
    const now = await level();
    if (now === goal) break;
    await (goal > now ? zoomIn : zoomOut)(page).click();
    await expect.poll(level).not.toBe(now);
  }
  await expect(zoomLevel(page)).toHaveText(percent);
}

test("the zoom buttons step in and out round the middle of the view, greyed out at the ends, and the percentage goes back to 100%", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);
  // The board opens centred on its one note, at 100%.
  await expect(zoomLevel(page)).toHaveText("100%");
  await expect(zoomLevel(page)).toBeDisabled();
  const before = await boxOf(boardNote(page, "Buy milk"));
  const middle = await viewMiddle(page);

  await zoomIn(page).click();
  await expect(zoomLevel(page)).toHaveText("110%");
  await expect(zoomLevel(page)).toBeEnabled();
  // Bigger by the zoom, with the middle of the view (the note's middle) where it was.
  await expect.poll(async () => Math.round(((await boxOf(boardNote(page, "Buy milk"))).width / before.width) * 100)).toBe(110);
  const after = centre(await boxOf(boardNote(page, "Buy milk")));
  expect(Math.abs(after.x - centre(before).x)).toBeLessThanOrEqual(2);
  expect(Math.abs(after.y - centre(before).y)).toBeLessThanOrEqual(2);
  expect(Math.abs(centre(before).x - middle.x)).toBeLessThanOrEqual(2);

  await zoomTo(page, "25%");
  await expect(zoomOut(page)).toBeDisabled();
  await expect.poll(async () => Math.round(((await boxOf(boardNote(page, "Buy milk"))).width / before.width) * 100)).toBe(25);
  await zoomLevel(page).click();
  await expect(zoomLevel(page)).toHaveText("100%");
  await zoomTo(page, "200%");
  await expect(zoomIn(page)).toBeDisabled();
  await expect(zoomOut(page)).toBeEnabled();
});

test("zoom to fit all shows every note, centred, at no more than 100%, and is greyed out with none", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await page.goto(`/?tab=${HOME}`);
  await expect(board(page)).toBeVisible();
  await expect(zoomFit(page)).toBeDisabled();

  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  // Far enough apart to need zooming out on either screen, near enough to fit above 25% on both.
  await place(page.request, HOME, GARDEN_IDEAS, { x: 1400, y: 1100, z: 2 });
  await page.reload();
  await expect(board(page).locator("[data-note-id]")).toHaveCount(2);
  await zoomFit(page).click();
  await expect(zoomLevel(page)).not.toHaveText("100%");
  const percent = Number((await zoomLevel(page).textContent())!.replace("%", ""));
  expect(percent).toBeLessThan(100);
  expect(percent).toBeGreaterThan(25);
  // Both notes are inside the visible area.
  const area = await board(page).evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return { left: bounds.left, top: bounds.top, right: bounds.left + element.clientWidth, bottom: bounds.top + element.clientHeight };
  });
  for (const text of ["Buy milk", "Garden ideas"]) {
    const note = await boxOf(boardNote(page, text));
    expect(note.x).toBeGreaterThanOrEqual(area.left);
    expect(note.y).toBeGreaterThanOrEqual(area.top);
    expect(note.x + note.width).toBeLessThanOrEqual(area.right);
    expect(note.y + note.height).toBeLessThanOrEqual(area.bottom);
  }
  // Centred: the gap to the left of the notes is the gap to the right.
  const milk = await boxOf(boardNote(page, "Buy milk"));
  const garden = await boxOf(boardNote(page, "Garden ideas"));
  expect(Math.abs(milk.x - area.left - (area.right - (garden.x + garden.width)))).toBeLessThanOrEqual(2);

  // Notes close together aren't zoomed in past 100%.
  await bench(page.request, HOME, GARDEN_IDEAS);
  await page.reload();
  await expect(board(page).locator("[data-note-id]")).toHaveCount(1);
  await zoomTo(page, "50%");
  await zoomFit(page).click();
  await expect(zoomLevel(page)).toHaveText("100%");
  const middle = await viewMiddle(page);
  const only = centre(await boxOf(boardNote(page, "Buy milk")));
  expect(Math.abs(only.x - middle.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(only.y - middle.y)).toBeLessThanOrEqual(2);
});

test("Ctrl+wheel zooms smoothly, keeping the note under the pointer where it is, and a plain wheel still scrolls", async ({ page, isMobile }) => {
  test.skip(isMobile, "A mouse wheel");
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await place(page.request, HOME, GARDEN_IDEAS, { x: 300, y: 200, z: 2 });
  await page.goto(`/?tab=${HOME}`);
  const garden = boardNote(page, "Garden ideas");
  const point = centre(await boxOf(garden));
  await page.mouse.move(point.x, point.y);

  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");
  await expect(zoomLevel(page)).not.toHaveText("100%");
  // One notch is about 28%, not a step.
  await expect(zoomLevel(page)).toHaveText("128%");
  const after = centre(await boxOf(garden));
  expect(Math.abs(after.x - point.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(after.y - point.y)).toBeLessThanOrEqual(2);

  // Out again, below where it started.
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 100);
  await page.mouse.wheel(0, 100);
  await page.keyboard.up("Control");
  await expect(zoomLevel(page)).toHaveText("78%");

  // A plain wheel scrolls, at the same zoom.
  const before = await boxOf(garden);
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => (await boxOf(garden)).y).toBeLessThan(before.y - 50);
  await expect(zoomLevel(page)).toHaveText("78%");
});

test("two fingers pinch the board's zoom on a touchscreen", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Pinching needs the touchscreen");
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await place(page.request, HOME, GARDEN_IDEAS, { x: 300, y: 200, z: 2 });
  await page.goto(`/?tab=${HOME}`);
  await expect(zoomLevel(page)).toHaveText("100%");
  const cdp = await page.context().newCDPSession(page);
  const middle = await viewMiddle(page);
  const pinch = async (from: number, to: number) => {
    const points = (gap: number) => [
      { x: middle.x - gap / 2, y: middle.y, id: 0 },
      { x: middle.x + gap / 2, y: middle.y, id: 1 },
    ];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(from) });
    for (let step = 1; step <= 10; step++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(from + ((to - from) * step) / 10) });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const widthBefore = (await boxOf(boardNote(page, "Buy milk"))).width;
  const textSize = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize);

  // Fingers twice as far apart: twice the zoom.
  await pinch(100, 200);
  await expect(zoomLevel(page)).toHaveText("200%");
  await expect.poll(async () => Math.round((await boxOf(boardNote(page, "Buy milk"))).width / widthBefore)).toBe(2);
  // Neither the page itself nor the app's text size (the notes page's own pinch) is zoomed.
  expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(textSize);

  await pinch(200, 100);
  await expect(zoomLevel(page)).toHaveText("100%");
});

test("notes dragged from the bench, or moved, land where they're let go at any zoom", async ({ page, isMobile }) => {
  test.skip(isMobile, "Mouse drags");
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 4 });
  await page.goto(`/?tab=${HOME}`);
  await expect(boardNote(page, "Buy milk")).toBeVisible();

  // At 50%: let go 150px right and 90px down from Buy milk (at 0, 0), held 16px in and 12px down.
  await zoomTo(page, "50%");
  let milk = await boxOf(boardNote(page, "Buy milk"));
  const target = { x: milk.x + 150, y: milk.y + 90 };
  await mouseDrag(page, centre(await boxOf(benchRows(page).filter({ hasText: "Garden ideas" }))), target);
  await expect.poll(() => row(page, GARDEN_IDEAS)).toMatchObject({ z: 5 });
  const garden = (await row(page, GARDEN_IDEAS))!;
  expect(Math.abs(garden.x - (150 - 16) / 0.5)).toBeLessThanOrEqual(2);
  expect(Math.abs(garden.y - (90 - 12) / 0.5)).toBeLessThanOrEqual(2);
  const placed = await boxOf(boardNote(page, "Garden ideas"));
  expect(Math.abs(placed.x - (target.x - 16))).toBeLessThanOrEqual(1);
  expect(Math.abs(placed.y - (target.y - 12))).toBeLessThanOrEqual(1);

  // At 150%: moving Buy milk 120px right and 60px down on the screen moves it 80 and 40 on the board.
  await zoomTo(page, "150%");
  milk = await boxOf(boardNote(page, "Buy milk"));
  const from = centre(await boxOf(boardNote(page, "Buy milk").locator(".board-note-title")));
  await mouseDrag(page, from, { x: from.x + 120, y: from.y + 60 });
  await expect.poll(() => row(page, BUY_MILK)).toMatchObject({ x: 80, y: 40, z: 6 });
  const moved = await boxOf(boardNote(page, "Buy milk"));
  expect(Math.abs(moved.x - (milk.x + 120))).toBeLessThanOrEqual(1);
  expect(Math.abs(moved.y - (milk.y + 60))).toBeLessThanOrEqual(1);
});

test("a note added at a zoom goes in the middle of the view", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);
  await zoomTo(page, "50%");

  await addNote(page, "Zoomed out");
  const added = boardNote(page, "Zoomed out");
  await expect(added).toBeVisible();
  const middle = await viewMiddle(page);
  const note = centre(await boxOf(added));
  // Its size is estimated when it's placed, and that's halved on the screen.
  expect(Math.abs(note.x - middle.x)).toBeLessThan(20);
  expect(Math.abs(note.y - middle.y)).toBeLessThan(20);
});

test("each device remembers its zoom with its position, and an older saved position still opens in its place", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await place(page.request, HOME, GARDEN_IDEAS, { x: 300, y: 200, z: 2 });
  await page.goto(`/?tab=${HOME}`);
  await zoomTo(page, "75%");
  await expect.poll(async () => (await saved(page, HOME))?.zoom).toBe(0.75);
  const milk = await boxOf(boardNote(page, "Buy milk"));

  await page.reload();
  await expect(zoomLevel(page)).toHaveText("75%");
  const again = await boxOf(boardNote(page, "Buy milk"));
  expect(Math.abs(again.x - milk.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(again.y - milk.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(again.width - milk.width)).toBeLessThanOrEqual(1);

  // Saved before zoom: the top-left corner, at 100%.
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ x: -40, y: -30 })), `nwsnotes.whiteboard.${HOME}`);
  await page.reload();
  await expect(zoomLevel(page)).toHaveText("100%");
  await expect(boardNote(page, "Buy milk")).toBeAttached();
  expect(await viewOf(page, "Buy milk", { x: 0, y: 0 })).toEqual({ x: -40, y: -30 });
});

// ---- Stages 6 and 7: text labels ----

test("labels are added, changed and deleted, not in the History, and kept after a restart", async ({ page }) => {
  const api = page.request;
  const before = await historyCount(api);
  const added = await putLabel(api, HOME, LABEL_B, { x: -30, y: 40, text: "  Next\nsprint ", size: "normal" });
  expect(added.ok(), await added.text()).toBe(true);
  // Trimmed, with the line break as a space.
  expect(await added.json()).toEqual({ tabId: HOME, id: LABEL_B, x: -30, y: 40, text: "Next sprint", size: "normal" });
  expect((await putLabel(api, WORK, LABEL_A, { x: 0, y: 0, text: "Work", size: "small" })).ok()).toBe(true);
  // Sorted by tab, then id.
  expect((await data(api)).whiteboardLabels).toEqual([
    { tabId: WORK, id: LABEL_A, x: 0, y: 0, text: "Work", size: "small" },
    { tabId: HOME, id: LABEL_B, x: -30, y: 40, text: "Next sprint", size: "normal" },
  ]);

  // The whole label each time; an id in capitals is the same label.
  expect((await putLabel(api, HOME, LABEL_B.toUpperCase(), { x: 5, y: 6, text: "Later", size: "heading" })).ok()).toBe(true);
  expect((await data(api)).whiteboardLabels[1]).toEqual({ tabId: HOME, id: LABEL_B, x: 5, y: 6, text: "Later", size: "heading" });
  expect(await historyCount(api)).toBe(before);

  expect((await api.post("/api/test/reload")).ok()).toBe(true);
  expect((await data(api)).whiteboardLabels).toHaveLength(2);

  expect((await deleteLabel(api, HOME, LABEL_B)).ok()).toBe(true);
  // Deleting one that isn't there is fine.
  expect((await deleteLabel(api, HOME, LABEL_B)).ok()).toBe(true);
  expect((await deleteLabel(api, HOME, LABEL_C)).ok()).toBe(true);
  expect((await data(api)).whiteboardLabels).toEqual([{ tabId: WORK, id: LABEL_A, x: 0, y: 0, text: "Work", size: "small" }]);
  expect((await api.post("/api/test/reload")).ok()).toBe(true);
  expect((await data(api)).whiteboardLabels).toHaveLength(1);
  expect(await historyCount(api)).toBe(before);
});

test("labels are refused for an unknown tab, a pinned note's tab, a bad id or a bad label, and go with their tab", async ({ page }) => {
  const api = page.request;
  const label = { x: 0, y: 0, text: "Ideas", size: "normal" };
  expect((await putLabel(api, 999, LABEL_A, label)).status()).toBe(404);
  const pinned = (await (await api.post("/api/tabs", { data: { name: "Trip", categories: [], noteId: HOLIDAY_PLANS } })).json()) as ApiTab;
  expect((await putLabel(api, pinned.id, LABEL_A, label)).status()).toBe(400);
  expect((await putLabel(api, HOME, "label-1", label)).status()).toBe(400);
  const empty = await putLabel(api, HOME, LABEL_A, { ...label, text: " \n " });
  expect(empty.status()).toBe(400);
  expect(await empty.json()).toEqual({ error: "A label needs some text." });
  expect((await putLabel(api, HOME, LABEL_A, { ...label, text: "a".repeat(501) })).status()).toBe(400);
  expect((await putLabel(api, HOME, LABEL_A, { ...label, size: "huge" })).status()).toBe(400);
  expect((await putLabel(api, HOME, LABEL_A, { ...label, x: 0.5 })).status()).toBe(400);
  expect((await data(api)).whiteboardLabels).toEqual([]);

  // A deleted tab takes its labels with it, so a new tab given its id starts without them.
  const tab = (await (await api.post("/api/tabs", { data: { name: "Board", categories: [{ categoryId: 1, tagIds: [2] }], layout: "whiteboard" } })).json()) as ApiTab;
  expect((await putLabel(api, tab.id, LABEL_A, label)).ok()).toBe(true);
  expect((await putLabel(api, HOME, LABEL_B, label)).ok()).toBe(true);
  expect((await api.delete(`/api/tabs/${tab.id}`)).ok()).toBe(true);
  expect((await data(api)).whiteboardLabels.map((other) => other.id)).toEqual([LABEL_B]);
  expect((await api.post("/api/test/reload")).ok()).toBe(true);
  expect((await data(api)).whiteboardLabels.map((other) => other.id)).toEqual([LABEL_B]);
});

/** The label on the board with this text. */
const boardLabel = (page: Page, text: string | RegExp): Locator => board(page).locator("[data-label-id]").filter({ hasText: text });
const labelEditor = (page: Page) => board(page).getByRole("textbox", { name: "Label text" });
const labelMenu = (page: Page) => page.getByRole("menu", { name: "Label actions" });
const labels = async (page: Page) => (await data(page.request)).whiteboardLabels.filter((label) => label.tabId === HOME);
async function openLabelMenu(page: Page, text: string) {
  await boardLabel(page, text).hover();
  await boardLabel(page, text).getByRole("button", { name: "Label actions" }).click();
  await expect(labelMenu(page)).toBeVisible();
}

test("Add text puts a new label in the middle of the view, open for typing, and an empty one isn't saved", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);
  await expect(boardNote(page, "Buy milk")).toBeVisible();

  await page.getByRole("button", { name: "Add text" }).click();
  await expect(labelEditor(page)).toBeFocused();
  // Only one new label at a time.
  await expect(page.getByRole("button", { name: "Add text" })).toBeDisabled();
  // Left empty: nothing is saved, and the label goes.
  await page.keyboard.press("Enter");
  await expect(board(page).locator("[data-label-id]")).toHaveCount(0);
  expect(await labels(page)).toEqual([]);

  await page.getByRole("button", { name: "Add text" }).click();
  await page.keyboard.type("Shopping list");
  await page.keyboard.press("Enter");
  await expect(boardLabel(page, "Shopping list")).toBeVisible();
  await expect.poll(() => labels(page)).toHaveLength(1);
  const [label] = await labels(page);
  expect(label).toMatchObject({ text: "Shopping list", size: "normal" });
  // Its centre is about the middle of the view (its size is estimated as it's placed).
  const middle = await viewMiddle(page);
  const box = await boxOf(boardLabel(page, "Shopping list"));
  expect(Math.abs(box.x + 80 - middle.x)).toBeLessThan(4);
  expect(Math.abs(box.y + box.height / 2 - middle.y)).toBeLessThan(15);

  // A press on empty board ends typing too, saving it; Escape on a new label leaves nothing behind.
  await page.getByRole("button", { name: "Add text" }).click();
  await page.keyboard.type("Pressed away");
  const area = await boxOf(board(page));
  await page.mouse.click(area.x + 30, area.y + 30);
  await expect(labelEditor(page)).toHaveCount(0);
  await expect.poll(async () => (await labels(page)).map((other) => other.text).sort()).toEqual(["Pressed away", "Shopping list"]);
  await page.getByRole("button", { name: "Add text" }).click();
  await page.keyboard.type("Never mind");
  await page.keyboard.press("Escape");
  await expect(board(page).locator("[data-label-id]")).toHaveCount(2);

  // Kept after a reload, and not in the History.
  await page.reload();
  await expect(boardLabel(page, "Shopping list")).toBeVisible();
  expect(((await (await page.request.get("/api/history?limit=1")).json()) as { changes: { summary: string }[] }).changes[0]!.summary).not.toMatch(/Shopping list/);
});

test("a label is edited by a double-click: Enter saves, Escape cancels, and emptying it deletes it", async ({ page, isMobile }) => {
  test.skip(isMobile, "Double-clicks; the tablet has its own test");
  await makeWhiteboard(page, HOME);
  expect((await putLabel(page.request, HOME, LABEL_A, { x: 0, y: 0, text: "Ideas", size: "heading" })).ok()).toBe(true);
  await page.goto(`/?tab=${HOME}`);

  await boardLabel(page, "Ideas").locator(".board-label-text").dblclick();
  await expect(labelEditor(page)).toBeFocused();
  // The text is selected, so typing replaces it.
  await page.keyboard.type("Good ideas");
  await page.keyboard.press("Enter");
  await expect(boardLabel(page, "Good ideas")).toBeVisible();
  await expect.poll(() => labels(page)).toEqual([{ tabId: HOME, id: LABEL_A, x: 0, y: 0, text: "Good ideas", size: "heading" }]);

  await boardLabel(page, "Good ideas").locator(".board-label-text").dblclick();
  await page.keyboard.type("Changed my mind");
  await page.keyboard.press("Escape");
  await expect(boardLabel(page, "Good ideas")).toBeVisible();
  expect((await labels(page))[0]!.text).toBe("Good ideas");

  // Edit from the menu, and save an empty label: it's deleted, with Undo.
  await openLabelMenu(page, "Good ideas");
  await labelMenu(page).getByRole("menuitem", { name: "Edit" }).click();
  await expect(labelEditor(page)).toBeFocused();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Enter");
  await expect(board(page).locator("[data-label-id]")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Label deleted" })).toBeVisible();
  await expect.poll(() => labels(page)).toEqual([]);
});

test("the label menu changes its size and deletes it, and Undo puts it back", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  expect((await putLabel(page.request, HOME, LABEL_A, { x: 0, y: 0, text: "Ideas", size: "normal" })).ok()).toBe(true);
  await page.goto(`/?tab=${HOME}`);
  const normal = await boxOf(boardLabel(page, "Ideas"));

  await openLabelMenu(page, "Ideas");
  await expect(labelMenu(page).getByRole("menuitemradio", { name: "Normal" })).toHaveAttribute("aria-checked", "true");
  await labelMenu(page).getByRole("menuitemradio", { name: "Heading" }).click();
  await expect.poll(async () => (await labels(page))[0]?.size).toBe("heading");
  // Larger and bold.
  const heading = await boxOf(boardLabel(page, "Ideas"));
  expect(heading.height).toBeGreaterThan(normal.height);
  expect(await boardLabel(page, "Ideas").locator(".board-label").evaluate((element) => getComputedStyle(element).fontWeight)).toBe("700");

  // Title: larger than Heading, and also bold. The menu lists the sizes from largest to smallest.
  await openLabelMenu(page, "Ideas");
  expect(await labelMenu(page).getByRole("menuitemradio").allTextContents()).toEqual(["Title", "Heading", "Normal", "Small"]);
  await labelMenu(page).getByRole("menuitemradio", { name: "Title" }).click();
  await expect.poll(async () => (await labels(page))[0]?.size).toBe("title");
  expect((await boxOf(boardLabel(page, "Ideas"))).height).toBeGreaterThan(heading.height);
  expect(await boardLabel(page, "Ideas").locator(".board-label").evaluate((element) => getComputedStyle(element).fontWeight)).toBe("700");

  await openLabelMenu(page, "Ideas");
  await labelMenu(page).getByRole("menuitemradio", { name: "Small" }).click();
  await expect.poll(async () => (await labels(page))[0]?.size).toBe("small");
  expect((await boxOf(boardLabel(page, "Ideas"))).height).toBeLessThan(normal.height);

  await openLabelMenu(page, "Ideas");
  await labelMenu(page).getByRole("menuitem", { name: "Delete" }).click();
  await expect(board(page).locator("[data-label-id]")).toHaveCount(0);
  await expect.poll(() => labels(page)).toEqual([]);
  const notice = page.getByRole("status").filter({ hasText: "Label deleted" });
  await notice.getByRole("button", { name: "Undo" }).click();
  await expect(boardLabel(page, "Ideas")).toBeVisible();
  await expect(notice).toHaveCount(0);
  await expect.poll(() => labels(page)).toEqual([{ tabId: HOME, id: LABEL_A, x: 0, y: 0, text: "Ideas", size: "small" }]);
});

test("a label's button is easy to reach: no gap to cross, a moment's grace, and the same size at every zoom", async ({ page, isMobile }) => {
  test.skip(isMobile, "Mouse hover");
  await makeWhiteboard(page, HOME);
  expect((await putLabel(page.request, HOME, LABEL_A, { x: 0, y: 0, text: "Reach me", size: "normal" })).ok()).toBe(true);
  await page.goto(`/?tab=${HOME}`);
  const label = boardLabel(page, "Reach me");
  const text = label.locator(".board-label-text");
  const button = label.getByRole("button", { name: "Label actions" });
  await expect(button).toBeHidden();

  // The button touches the label's right edge, and is 28px across on screen at every zoom.
  for (const zoom of ["100%", "50%", "150%"]) {
    if (zoom !== "100%") await zoomTo(page, zoom);
    await text.hover();
    const edge = await boxOf(label.locator(".board-label"));
    const box = await boxOf(button);
    expect(Math.abs(box.x - (edge.x + edge.width))).toBeLessThan(1);
    expect(Math.round(box.width)).toBe(28);
    expect(Math.round(box.height)).toBe(28);
  }
  await zoomTo(page, "100%");

  // Moving straight from the text to the button, it never hides.
  const start = centre(await boxOf(text));
  await page.mouse.move(start.x, start.y);
  const target = centre(await boxOf(button));
  for (let step = 1; step <= 10; step++) {
    await page.mouse.move(start.x + ((target.x - start.x) * step) / 10, start.y + ((target.y - start.y) * step) / 10);
    expect(await button.evaluate((element) => getComputedStyle(element).visibility)).toBe("visible");
  }
  await page.mouse.down();
  await page.mouse.up();
  await expect(labelMenu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(labelMenu(page)).toBeHidden();

  // A path that strays off the label for a moment still reaches it; once the pointer has gone, it hides.
  await page.mouse.move(start.x, start.y);
  const edge = await boxOf(label.locator(".board-label"));
  await page.mouse.move(target.x - 10, edge.y - 30);
  await page.mouse.move(target.x, target.y);
  await page.mouse.down();
  await page.mouse.up();
  await expect(labelMenu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.move(edge.x + edge.width + 200, edge.y + 200);
  await expect(button).toBeHidden();
});

test("a label is dragged by its text at any zoom, is always under the notes, and empty board beside it pans", async ({ page, isMobile }) => {
  test.skip(isMobile, "Mouse drags");
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  expect((await putLabel(page.request, HOME, LABEL_A, { x: 0, y: 150, text: "Groceries", size: "heading" })).ok()).toBe(true);
  await page.goto(`/?tab=${HOME}`);
  const label = boardLabel(page, "Groceries");
  await expect(label).toBeVisible();

  // At 100%: moved by as much as the pointer.
  const from = centre(await boxOf(label.locator(".board-label-text")));
  await mouseDrag(page, from, { x: from.x + 100, y: from.y + 40 });
  await expect.poll(async () => (await labels(page))[0]).toMatchObject({ x: 100, y: 190 });

  // At 50%: twice as far on the board.
  await zoomTo(page, "50%");
  const halfway = centre(await boxOf(label.locator(".board-label-text")));
  await mouseDrag(page, halfway, { x: halfway.x - 50, y: halfway.y + 20 });
  await expect.poll(async () => (await labels(page))[0]).toMatchObject({ x: 0, y: 230 });
  await zoomTo(page, "100%");

  // A note dragged over the label is drawn over it: labels come before every note.
  const text = await boxOf(label.locator(".board-label-text"));
  const title = centre(await boxOf(boardNote(page, "Buy milk").locator(".board-note-title")));
  await mouseDrag(page, title, { x: text.x + 20, y: text.y + 10 });
  await expect.poll(async () => (await row(page, BUY_MILK))?.y).toBeGreaterThan(150);
  const over = centre(await boxOf(boardNote(page, "Buy milk")));
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("[data-note-id], [data-label-id]")?.hasAttribute("data-note-id"), over)).toBe(true);

  // Empty board beside the label's text pans the board (and doesn't move the label).
  const before = await boxOf(label);
  const beside = { x: before.x + before.width + 60, y: before.y + before.height / 2 };
  await mouseDrag(page, beside, { x: beside.x + 40, y: beside.y + 30 });
  const after = await boxOf(label);
  expect(Math.round(after.x - before.x)).toBe(40);
  expect(Math.round(after.y - before.y)).toBe(30);
  expect((await labels(page))[0]).toMatchObject({ x: 0, y: 230 });
});

test("labels stay when the filter row hides notes, and Zoom to fit all includes them", async ({ page }) => {
  await makeWhiteboard(page, HOME);
  await page.goto(`/?tab=${HOME}`);
  await expect(board(page)).toBeVisible();
  await expect(zoomFit(page)).toBeDisabled();

  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  // Far from the note: fitting both needs zooming out.
  expect((await putLabel(page.request, HOME, LABEL_A, { x: 1500, y: 1200, text: "Far away", size: "normal" })).ok()).toBe(true);
  await page.reload();
  await expect(boardLabel(page, "Far away")).toHaveCount(1);
  await (await openFilter(page, "Topic")).getByRole("checkbox", { name: "Ideas" }).check();
  await expect(board(page).locator("[data-note-id]")).toHaveCount(0);
  await expect(boardLabel(page, "Far away")).toHaveCount(1);
  // With no notes shown, a label is still something to fit.
  await expect(zoomFit(page)).toBeEnabled();
  await (await openFilter(page, "Topic")).getByRole("checkbox", { name: "Ideas" }).uncheck();
  await page.keyboard.press("Escape");

  await zoomFit(page).click();
  await expect(zoomLevel(page)).not.toHaveText("100%");
  const area = await board(page).evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return { left: bounds.left, top: bounds.top, right: bounds.left + element.clientWidth, bottom: bounds.top + element.clientHeight };
  });
  for (const item of [boardNote(page, "Buy milk"), boardLabel(page, "Far away")]) {
    const box = await boxOf(item);
    expect(box.x).toBeGreaterThanOrEqual(area.left);
    expect(box.y).toBeGreaterThanOrEqual(area.top);
    expect(box.x + box.width).toBeLessThanOrEqual(area.right);
    expect(box.y + box.height).toBeLessThanOrEqual(area.bottom);
  }
});

test("another page's labels show on an open board, and a label added offline is saved once back online", async ({ page, context }) => {
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);
  await expect(boardNote(page, "Buy milk")).toBeVisible();

  const other = await newRequest.newContext({ baseURL: page.url().split("/?")[0], storageState: await page.context().storageState() });
  expect((await putLabel(other, HOME, LABEL_A, { x: 0, y: 120, text: "From elsewhere", size: "normal" })).ok()).toBe(true);
  await expect(boardLabel(page, "From elsewhere")).toBeVisible();
  expect((await deleteLabel(other, HOME, LABEL_A)).ok()).toBe(true);
  await expect(boardLabel(page, "From elsewhere")).toHaveCount(0);
  await other.dispose();

  await context.setOffline(true);
  await page.getByRole("button", { name: "Add text" }).click();
  await page.keyboard.type("Written offline");
  await page.keyboard.press("Enter");
  await expect(boardLabel(page, "Written offline")).toBeVisible();
  expect(await labels(page)).toEqual([]);

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await labels(page)).map((label) => label.text), { timeout: 15_000 }).toEqual(["Written offline"]);
  await page.reload();
  await expect(boardLabel(page, "Written offline")).toBeVisible();
});

test("on a touchscreen, two taps edit a label, a tap shows its button, and a finger drags it", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Taps and finger drags need the touchscreen");
  await makeWhiteboard(page, HOME);
  expect((await putLabel(page.request, HOME, LABEL_A, { x: 0, y: 0, text: "Tap me", size: "heading" })).ok()).toBe(true);
  await page.goto(`/?tab=${HOME}`);
  const text = boardLabel(page, "Tap me").locator(".board-label-text");
  const button = boardLabel(page, "Tap me").getByRole("button", { name: "Label actions" });
  await expect(button).toBeHidden();

  // One tap shows the button, which opens the menu.
  await page.touchscreen.tap(...Object.values(centre(await boxOf(text))) as [number, number]);
  await expect(button).toBeVisible();
  await page.waitForTimeout(400);
  await button.tap();
  await expect(labelMenu(page)).toBeVisible();
  await page.keyboard.press("Escape");

  // Two taps edit it.
  const at = centre(await boxOf(text));
  await page.touchscreen.tap(at.x, at.y);
  await page.touchscreen.tap(at.x, at.y);
  await expect(labelEditor(page)).toBeFocused();
  await page.keyboard.type("Tapped");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await labels(page))[0]?.text).toBe("Tapped");

  // A finger on the text moves it.
  const cdp = await page.context().newCDPSession(page);
  const from = centre(await boxOf(boardLabel(page, "Tapped").locator(".board-label-text")));
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x, y: from.y }] });
  for (let step = 1; step <= 10; step++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + 6 * step, y: from.y + 4 * step }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(async () => (await labels(page))[0]).toMatchObject({ x: 60, y: 40 });
});

// ---- Stages 8 and 9: rectangles ----

test("rectangles are added, changed and deleted, not in the History, and kept after a restart", async ({ page }) => {
  const api = page.request;
  const before = await historyCount(api);
  const added = await putRect(api, HOME, RECT_B, { x: -30, y: 40, width: 300, height: 200 });
  expect(added.ok(), await added.text()).toBe(true);
  expect(await added.json()).toEqual({ tabId: HOME, id: RECT_B, x: -30, y: 40, width: 300, height: 200 });
  expect((await putRect(api, HOME, RECT_A, { x: 0, y: 0, width: 60, height: 40 })).ok()).toBe(true);
  expect((await putRect(api, WORK, RECT_C, { x: 1, y: 2, width: 100, height: 100 })).ok()).toBe(true);
  // Sorted by tab, then id (so older first, within a tab).
  expect((await data(api)).whiteboardRects).toEqual([
    { tabId: WORK, id: RECT_C, x: 1, y: 2, width: 100, height: 100 },
    { tabId: HOME, id: RECT_A, x: 0, y: 0, width: 60, height: 40 },
    { tabId: HOME, id: RECT_B, x: -30, y: 40, width: 300, height: 200 },
  ]);

  // The whole rectangle each time; an id in capitals is the same rectangle.
  expect((await putRect(api, HOME, RECT_B.toUpperCase(), { x: 5, y: 6, width: 400, height: 50 })).ok()).toBe(true);
  expect((await data(api)).whiteboardRects[2]).toEqual({ tabId: HOME, id: RECT_B, x: 5, y: 6, width: 400, height: 50 });
  expect(await historyCount(api)).toBe(before);

  // A fill, by name; kept after a restart, and gone again when it's missing (or null).
  expect(await (await putRect(api, HOME, RECT_A, { x: 0, y: 0, width: 60, height: 40, fill: "teal" })).json()).toEqual({
    tabId: HOME,
    id: RECT_A,
    x: 0,
    y: 0,
    width: 60,
    height: 40,
    fill: "teal",
  });
  const badFill = await putRect(api, HOME, RECT_A, { x: 0, y: 0, width: 60, height: 40, fill: "red" });
  expect(badFill.status()).toBe(400);
  expect((await badFill.json()).error).toContain('"fill"');
  expect((await api.post("/api/test/reload")).ok()).toBe(true);
  expect((await data(api)).whiteboardRects).toHaveLength(3);
  expect((await data(api)).whiteboardRects[1]).toEqual({ tabId: HOME, id: RECT_A, x: 0, y: 0, width: 60, height: 40, fill: "teal" });
  expect((await data(api)).whiteboardRects[2]).toEqual({ tabId: HOME, id: RECT_B, x: 5, y: 6, width: 400, height: 50 });
  expect((await putRect(api, HOME, RECT_A, { x: 0, y: 0, width: 60, height: 40, fill: null })).ok()).toBe(true);
  expect((await api.post("/api/test/reload")).ok()).toBe(true);
  expect((await data(api)).whiteboardRects[1]).toEqual({ tabId: HOME, id: RECT_A, x: 0, y: 0, width: 60, height: 40 });

  expect((await deleteRect(api, HOME, RECT_B)).ok()).toBe(true);
  // Deleting one that isn't there (or is on another tab) is fine, and leaves it alone.
  expect((await deleteRect(api, HOME, RECT_B)).ok()).toBe(true);
  expect((await deleteRect(api, HOME, RECT_C)).ok()).toBe(true);
  expect((await data(api)).whiteboardRects.map((rect) => rect.id)).toEqual([RECT_C, RECT_A]);
  expect((await api.post("/api/test/reload")).ok()).toBe(true);
  expect((await data(api)).whiteboardRects.map((rect) => rect.id)).toEqual([RECT_C, RECT_A]);
  expect(await historyCount(api)).toBe(before);
});

test("rectangles are refused for an unknown tab, a pinned note's tab, a bad id or a bad size, and go with their tab", async ({ page }) => {
  const api = page.request;
  const rect = { x: 0, y: 0, width: 100, height: 80 };
  expect((await putRect(api, 999, RECT_A, rect)).status()).toBe(404);
  expect((await putRect(api, Number.NaN, RECT_A, rect)).status()).toBe(404);
  const pinned = (await (await api.post("/api/tabs", { data: { name: "Trip", categories: [], noteId: HOLIDAY_PLANS } })).json()) as ApiTab;
  expect((await putRect(api, pinned.id, RECT_A, rect)).status()).toBe(400);
  expect((await putRect(api, HOME, "rect-1", rect)).status()).toBe(400);
  const small = await putRect(api, HOME, RECT_A, { ...rect, width: 59 });
  expect(small.status()).toBe(400);
  expect(await small.json()).toEqual({ error: '"width" must be a whole number from 60 to 1000000.' });
  expect((await putRect(api, HOME, RECT_A, { ...rect, height: 39 })).status()).toBe(400);
  expect((await putRect(api, HOME, RECT_A, { ...rect, x: 0.5 })).status()).toBe(400);
  expect((await putRect(api, HOME, RECT_A, { x: 0, y: 0, width: 100 })).status()).toBe(400);
  expect((await data(api)).whiteboardRects).toEqual([]);

  // A deleted tab takes its rectangles with it, so a new tab given its id starts without them.
  const tab = (await (await api.post("/api/tabs", { data: { name: "Board", categories: [{ categoryId: 1, tagIds: [2] }], layout: "whiteboard" } })).json()) as ApiTab;
  expect((await putRect(api, tab.id, RECT_A, rect)).ok()).toBe(true);
  expect((await putRect(api, HOME, RECT_B, rect)).ok()).toBe(true);
  expect((await api.delete(`/api/tabs/${tab.id}`)).ok()).toBe(true);
  expect((await data(api)).whiteboardRects.map((other) => other.id)).toEqual([RECT_B]);
  expect((await api.post("/api/test/reload")).ok()).toBe(true);
  expect((await data(api)).whiteboardRects.map((other) => other.id)).toEqual([RECT_B]);
});

/** The rectangle on the board with this id. */
const boardRect = (page: Page, id: string): Locator => board(page).locator(`[data-rect-id="${id}"]`);
const rects = async (page: Page) => (await data(page.request)).whiteboardRects.filter((rect) => rect.tabId === HOME);
const addRect = (page: Page) => page.getByRole("button", { name: "Add rectangle" });
const rectButton = (page: Page, id: string, corner: string) => boardRect(page, id).getByRole("button", { name: `Rectangle actions (${corner})` });
const rectMenu = (page: Page) => page.getByRole("menu", { name: "Rectangle actions" });
const CORNER_NAMES = ["top left", "top right", "bottom left", "bottom right"];
/** Which of a rectangle's corner buttons are showing. */
const shownButtons = async (page: Page, id: string) => {
  const shown: string[] = [];
  for (const corner of CORNER_NAMES) if (await rectButton(page, id, corner).isVisible()) shown.push(corner);
  return shown;
};

test("Add rectangle draws one where the pointer is dragged, at any zoom; too small, Escape or the button again adds none", async ({ page, isMobile }) => {
  test.skip(isMobile, "Mouse drags");
  await makeWhiteboard(page, HOME);
  // The note's top-left is the board's 0, 0.
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);
  const note = await boxOf(boardNote(page, "Buy milk"));

  await expect(addRect(page)).toHaveAttribute("aria-pressed", "false");
  await addRect(page).click();
  await expect(addRect(page)).toHaveAttribute("aria-pressed", "true");
  expect(await board(page).evaluate((element) => getComputedStyle(element).cursor)).toBe("crosshair");
  // From the bottom-right corner up to the top-left: either way round.
  await mouseDrag(page, { x: note.x, y: note.y - 50 }, { x: note.x - 300, y: note.y - 200 });
  await expect.poll(() => rects(page)).toEqual([{ tabId: HOME, id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/), x: -300, y: -200, width: 300, height: 150 }]);
  // Drawing turns off after each rectangle.
  await expect(addRect(page)).toHaveAttribute("aria-pressed", "false");
  const [drawn] = await rects(page);
  const box = await boxOf(boardRect(page, drawn!.id));
  expect(Math.round(box.x - note.x)).toBe(-300);
  expect(Math.round(box.y - note.y)).toBe(-200);
  expect(Math.round(box.width)).toBe(300);
  expect(Math.round(box.height)).toBe(150);
  expect(await boardRect(page, drawn!.id).locator(".board-rect").evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe("2px");

  // Smaller than 60 × 40, or a click without dragging: nothing is added, and drawing is off again.
  await addRect(page).click();
  await mouseDrag(page, { x: note.x + 300, y: note.y - 200 }, { x: note.x + 359, y: note.y - 50 });
  await expect(addRect(page)).toHaveAttribute("aria-pressed", "false");
  await addRect(page).click();
  await page.mouse.click(note.x + 300, note.y - 100);
  await expect(addRect(page)).toHaveAttribute("aria-pressed", "false");
  expect(await rects(page)).toHaveLength(1);

  // Escape, or the button again, turns drawing off; the board then pans as usual.
  await addRect(page).click();
  await page.keyboard.press("Escape");
  await expect(addRect(page)).toHaveAttribute("aria-pressed", "false");
  await addRect(page).click();
  await addRect(page).click();
  await expect(addRect(page)).toHaveAttribute("aria-pressed", "false");
  await mouseDrag(page, { x: note.x + 300, y: note.y + 50 }, { x: note.x + 340, y: note.y + 80 });
  expect(await rects(page)).toHaveLength(1);
  const panned = await boxOf(boardNote(page, "Buy milk"));
  expect(Math.round(panned.x - note.x)).toBe(40);

  // At 50%, from on top of the note: drawn twice as big on the board, and the note isn't moved.
  await zoomTo(page, "50%");
  const half = await boxOf(boardNote(page, "Buy milk"));
  await addRect(page).click();
  await mouseDrag(page, { x: half.x + 10, y: half.y + 10 }, { x: half.x + 110, y: half.y + 70 });
  await expect.poll(async () => (await rects(page)).length).toBe(2);
  expect((await rects(page))[1]).toMatchObject({ x: 20, y: 20, width: 200, height: 120 });
  expect(await row(page, BUY_MILK)).toMatchObject({ x: 0, y: 0 });
});

test("a rectangle is moved by its outline, a press inside pans, and a corner resizes it, held at the smallest size", async ({ page, isMobile }) => {
  test.skip(isMobile, "Mouse drags");
  await makeWhiteboard(page, HOME);
  expect((await putRect(page.request, HOME, RECT_A, { x: 0, y: 0, width: 300, height: 200 })).ok()).toBe(true);
  await page.goto(`/?tab=${HOME}`);
  const rect = boardRect(page, RECT_A);
  await expect(rect).toBeAttached();

  // A press inside (in the middle, or in a corner's area beside its button) pans the board, and the rectangle stays put.
  for (const at of [{ dx: 150, dy: 100 }, { dx: 8, dy: 30 }]) {
    const before = await boxOf(rect);
    await mouseDrag(page, { x: before.x + at.dx, y: before.y + at.dy }, { x: before.x + at.dx + 40, y: before.y + at.dy + 30 });
    const after = await boxOf(rect);
    expect(Math.round(after.x - before.x)).toBe(40);
    expect(Math.round(after.y - before.y)).toBe(30);
  }
  expect(await rects(page)).toEqual([{ tabId: HOME, id: RECT_A, x: 0, y: 0, width: 300, height: 200 }]);

  // Dragged by its outline (anywhere within 5px of the line), it moves.
  let box = await boxOf(rect);
  await mouseDrag(page, { x: box.x + box.width / 2, y: box.y + 4 }, { x: box.x + box.width / 2 + 50, y: box.y + 4 + 30 });
  await expect.poll(async () => (await rects(page))[0]).toMatchObject({ x: 50, y: 30, width: 300, height: 200 });
  box = await boxOf(rect);
  await mouseDrag(page, { x: box.x - 3, y: box.y + box.height / 2 }, { x: box.x - 3 - 20, y: box.y + box.height / 2 });
  await expect.poll(async () => (await rects(page))[0]).toMatchObject({ x: 30, y: 30 });

  // The bottom-right corner resizes it; the top-left stays where it is.
  box = await boxOf(rect);
  await mouseDrag(page, { x: box.x + box.width - 1, y: box.y + box.height - 1 }, { x: box.x + box.width - 1 + 100, y: box.y + box.height - 1 + 50 });
  await expect.poll(async () => (await rects(page))[0]).toEqual({ tabId: HOME, id: RECT_A, x: 30, y: 30, width: 400, height: 250 });

  // The top-left corner dragged past the opposite one: held at the smallest size, the bottom-right staying put.
  box = await boxOf(rect);
  await mouseDrag(page, { x: box.x + 1, y: box.y + 1 }, { x: box.x + 1000, y: box.y + 1000 });
  await expect.poll(async () => (await rects(page))[0]).toEqual({ tabId: HOME, id: RECT_A, x: 370, y: 240, width: 60, height: 40 });

  // Escape while resizing puts it back.
  box = await boxOf(rect);
  await page.mouse.move(box.x + box.width - 1, box.y + box.height - 1);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 80, box.y + box.height + 80, { steps: 5 });
  expect(Math.round((await boxOf(rect.locator(".board-rect"))).width)).toBe(141);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(Math.round((await boxOf(rect.locator(".board-rect"))).width)).toBe(60);
  expect((await rects(page))[0]).toMatchObject({ width: 60, height: 40 });

  // At 50%: moved and resized twice as far on the board.
  await zoomTo(page, "50%");
  box = await boxOf(rect);
  await mouseDrag(page, { x: box.x + box.width / 2, y: box.y + 1 }, { x: box.x + box.width / 2 - 25, y: box.y + 1 + 10 });
  await expect.poll(async () => (await rects(page))[0]).toMatchObject({ x: 320, y: 260, width: 60, height: 40 });
  box = await boxOf(rect);
  await mouseDrag(page, { x: box.x + box.width, y: box.y + box.height }, { x: box.x + box.width + 50, y: box.y + box.height + 30 });
  await expect.poll(async () => (await rects(page))[0]).toMatchObject({ x: 320, y: 260, width: 160, height: 100 });
});

test("a rectangle's button shows in the corner the pointer is near, the same size at every zoom; Delete and Undo; newer is on top", async ({ page, isMobile }) => {
  test.skip(isMobile, "Mouse hover");
  await makeWhiteboard(page, HOME);
  expect((await putRect(page.request, HOME, RECT_A, { x: 0, y: 0, width: 300, height: 200 })).ok()).toBe(true);
  await page.goto(`/?tab=${HOME}`);
  const rect = boardRect(page, RECT_A);
  await expect(rect).toBeAttached();
  expect(await shownButtons(page, RECT_A)).toEqual([]);

  // Near a corner, inside: that corner's button only, clear of its handle and 28px across.
  let box = await boxOf(rect);
  await page.mouse.move(box.x + box.width - 15, box.y + box.height - 15);
  await expect.poll(() => shownButtons(page, RECT_A)).toEqual(["bottom right"]);
  const button = await boxOf(rectButton(page, RECT_A, "bottom right"));
  expect(Math.round(button.width)).toBe(28);
  // 10px inside the 2px outline.
  expect(Math.round(box.x + box.width - (button.x + button.width))).toBe(12);
  // Over the outline, near another corner.
  await page.mouse.move(box.x + 20, box.y + 1, { steps: 4 });
  await expect.poll(() => shownButtons(page, RECT_A)).toEqual(["top left"]);
  // Away from the corners (in the middle, or along the outline), none, once the moment's grace is over.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await expect.poll(() => shownButtons(page, RECT_A)).toEqual([]);
  await page.mouse.move(box.x + box.width / 2, box.y + 1);
  await page.waitForTimeout(400);
  expect(await shownButtons(page, RECT_A)).toEqual([]);

  // At 50% and 150%, still 28px on screen.
  for (const zoom of ["50%", "150%"]) {
    await zoomTo(page, zoom);
    box = await boxOf(rect);
    await page.mouse.move(box.x + 12, box.y + 12);
    await expect.poll(() => shownButtons(page, RECT_A)).toEqual(["top left"]);
    expect(Math.round((await boxOf(rectButton(page, RECT_A, "top left"))).width)).toBe(28);
  }
  await zoomTo(page, "100%");

  // The menu deletes it; Undo puts it back as it was.
  box = await boxOf(rect);
  await page.mouse.move(box.x + 15, box.y + box.height - 15);
  await rectButton(page, RECT_A, "bottom left").click();
  await expect(rectMenu(page)).toBeVisible();
  await rectMenu(page).getByRole("menuitem", { name: "Delete" }).click();
  await expect(rect).toHaveCount(0);
  await expect.poll(() => rects(page)).toEqual([]);
  const notice = page.getByRole("status").filter({ hasText: "Rectangle deleted" });
  await notice.getByRole("button", { name: "Undo" }).click();
  await expect(rect).toBeAttached();
  await expect.poll(() => rects(page)).toEqual([{ tabId: HOME, id: RECT_A, x: 0, y: 0, width: 300, height: 200 }]);

  // A newer rectangle overlapping it is drawn on top: its outline can be grabbed even inside the older one's corner.
  expect((await putRect(page.request, HOME, RECT_B, { x: 20, y: 20, width: 200, height: 100 })).ok()).toBe(true);
  await page.reload();
  await expect(boardRect(page, RECT_B)).toBeAttached();
  expect(await board(page).locator("[data-rect-id]").evaluateAll((items) => items.map((item) => item.getAttribute("data-rect-id")))).toEqual([RECT_A, RECT_B]);
  const newer = await boxOf(boardRect(page, RECT_B));
  const hit = await page.evaluate(
    ({ x, y }) => {
      const element = document.elementFromPoint(x, y);
      return { rect: element?.closest("[data-rect-id]")?.getAttribute("data-rect-id"), edge: element?.classList.contains("board-rect-edge") };
    },
    { x: newer.x + 1, y: newer.y + 15 },
  );
  expect(hit).toEqual({ rect: RECT_B, edge: true });
});

test("a rectangle's menu fills it with a colour, ticks the current one, and No fill takes it away", async ({ page, isMobile }) => {
  test.skip(isMobile, "Mouse hover");
  await makeWhiteboard(page, HOME);
  expect((await putRect(page.request, HOME, RECT_A, { x: 0, y: 0, width: 300, height: 200 })).ok()).toBe(true);
  await page.goto(`/?tab=${HOME}`);
  const rect = boardRect(page, RECT_A);
  await expect(rect).toBeAttached();
  const background = () => rect.locator(".board-rect").evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(await background()).toBe("rgba(0, 0, 0, 0)");

  const openMenu = async () => {
    const box = await boxOf(rect);
    await page.mouse.move(box.x + box.width - 15, box.y + 15);
    await rectButton(page, RECT_A, "top right").click();
    await expect(rectMenu(page)).toBeVisible();
  };
  await openMenu();
  const fills = rectMenu(page).getByRole("group", { name: "Fill" }).getByRole("menuitemradio");
  expect(await fills.evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")))).toEqual([
    "No fill",
    "Yellow",
    "Green",
    "Blue",
    "Pink",
    "Orange",
    "Purple",
    "Grey",
    "Teal",
  ]);
  await expect(rectMenu(page).getByRole("menuitemradio", { name: "No fill" })).toHaveAttribute("aria-checked", "true");
  await rectMenu(page).getByRole("menuitemradio", { name: "Blue" }).click();
  await expect(rectMenu(page)).toHaveCount(0);
  await expect.poll(async () => (await rects(page))[0]).toEqual({ tabId: HOME, id: RECT_A, x: 0, y: 0, width: 300, height: 200, fill: "blue" });
  // The highlighter's blue (#b3e5fc), slightly see-through.
  expect(await background()).toBe("rgba(179, 229, 252, 0.7)");

  // Kept when it's moved, and after a reload.
  const box = await boxOf(rect);
  await mouseDrag(page, { x: box.x + box.width / 2, y: box.y + 1 }, { x: box.x + box.width / 2 + 30, y: box.y + 1 });
  await expect.poll(async () => (await rects(page))[0]).toMatchObject({ x: 30, fill: "blue" });
  await page.reload();
  await expect(rect).toBeAttached();
  expect(await background()).toBe("rgba(179, 229, 252, 0.7)");

  await openMenu();
  await expect(rectMenu(page).getByRole("menuitemradio", { name: "Blue" })).toHaveAttribute("aria-checked", "true");
  await expect(rectMenu(page).getByRole("menuitemradio", { name: "No fill" })).toHaveAttribute("aria-checked", "false");
  await rectMenu(page).getByRole("menuitemradio", { name: "No fill" }).click();
  await expect.poll(async () => (await rects(page))[0]).toEqual({ tabId: HOME, id: RECT_A, x: 30, y: 0, width: 300, height: 200 });
  expect(await background()).toBe("rgba(0, 0, 0, 0)");

  // Undo after Delete puts the fill back too.
  await openMenu();
  await rectMenu(page).getByRole("menuitemradio", { name: "Pink" }).click();
  await expect.poll(async () => (await rects(page))[0]?.fill).toBe("pink");
  await openMenu();
  await rectMenu(page).getByRole("menuitem", { name: "Delete" }).click();
  await expect.poll(() => rects(page)).toEqual([]);
  await page.getByRole("status").filter({ hasText: "Rectangle deleted" }).getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await rects(page))[0]?.fill).toBe("pink");
});

test("rectangles show on another open page, count for Zoom to fit all, and one drawn offline is saved once back online", async ({ page, context, isMobile }) => {
  test.skip(isMobile, "Mouse drags");
  await makeWhiteboard(page, HOME);
  await page.goto(`/?tab=${HOME}`);
  await expect(board(page)).toBeVisible();
  await expect(zoomFit(page)).toBeDisabled();

  const other = await newRequest.newContext({ baseURL: page.url().split("/?")[0], storageState: await page.context().storageState() });
  expect((await putRect(other, HOME, RECT_A, { x: 1500, y: 1200, width: 300, height: 200 })).ok()).toBe(true);
  await expect(boardRect(page, RECT_A)).toBeAttached();
  // With no notes or labels, a rectangle is something to fit.
  await expect(zoomFit(page)).toBeEnabled();
  await place(other, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await expect(boardNote(page, "Buy milk")).toBeVisible();
  await zoomFit(page).click();
  await expect(zoomLevel(page)).not.toHaveText("100%");
  const area = await board(page).evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return { left: bounds.left, top: bounds.top, right: bounds.left + element.clientWidth, bottom: bounds.top + element.clientHeight };
  });
  for (const item of [boardNote(page, "Buy milk"), boardRect(page, RECT_A)]) {
    const box = await boxOf(item);
    expect(box.x).toBeGreaterThanOrEqual(area.left);
    expect(box.y).toBeGreaterThanOrEqual(area.top);
    expect(box.x + box.width).toBeLessThanOrEqual(area.right);
    expect(box.y + box.height).toBeLessThanOrEqual(area.bottom);
  }
  expect((await deleteRect(other, HOME, RECT_A)).ok()).toBe(true);
  await expect(boardRect(page, RECT_A)).toHaveCount(0);
  await other.dispose();

  await zoomTo(page, "100%");
  await context.setOffline(true);
  const middle = await viewMiddle(page);
  await addRect(page).click();
  await mouseDrag(page, { x: middle.x - 100, y: middle.y - 50 }, { x: middle.x + 100, y: middle.y + 50 });
  await expect(board(page).locator("[data-rect-id]")).toHaveCount(1);
  expect(await rects(page)).toEqual([]);

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await rects(page)).map(({ width, height }) => ({ width, height })), { timeout: 15_000 }).toEqual([{ width: 200, height: 100 }]);
  await page.reload();
  await expect(board(page).locator("[data-rect-id]")).toHaveCount(1);
});

test("on a touchscreen, a finger draws a rectangle, a tap on its outline shows its handles and nearest button, and a finger moves it", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Finger drags need the touchscreen");
  await makeWhiteboard(page, HOME);
  await place(page.request, HOME, BUY_MILK, { x: 0, y: 0, z: 1 });
  await page.goto(`/?tab=${HOME}`);
  const note = await boxOf(boardNote(page, "Buy milk"));
  const cdp = await page.context().newCDPSession(page);
  const fingerDrag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    for (let step = 1; step <= 10; step++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + ((to.x - from.x) * step) / 10, y: from.y + ((to.y - from.y) * step) / 10 }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };

  await addRect(page).tap();
  await fingerDrag({ x: note.x + 20, y: note.y + 120 }, { x: note.x + 220, y: note.y + 270 });
  await expect.poll(async () => (await rects(page)).map(({ x, y, width, height }) => ({ x, y, width, height }))).toEqual([{ x: 20, y: 120, width: 200, height: 150 }]);
  await expect(addRect(page)).toHaveAttribute("aria-pressed", "false");
  const [drawn] = await rects(page);
  const rect = boardRect(page, drawn!.id);

  // A tap on the outline, nearer the top-right: the handles, and that corner's button.
  let box = await boxOf(rect);
  await page.touchscreen.tap(box.x + box.width - 40, box.y + 1);
  await expect.poll(() => shownButtons(page, drawn!.id)).toEqual(["top right"]);
  expect(await rect.locator(".board-rect-handle.bottom-left").evaluate((element) => getComputedStyle(element, "::after").opacity)).toBe("1");
  await page.waitForTimeout(400);
  await rectButton(page, drawn!.id, "top right").tap();
  await expect(rectMenu(page)).toBeVisible();
  await page.keyboard.press("Escape");

  // A finger on the outline moves it.
  box = await boxOf(rect);
  await fingerDrag({ x: box.x + 1, y: box.y + box.height / 2 }, { x: box.x + 61, y: box.y + box.height / 2 + 40 });
  await expect.poll(async () => (await rects(page))[0]).toMatchObject({ x: 80, y: 160, width: 200, height: 150 });
});
