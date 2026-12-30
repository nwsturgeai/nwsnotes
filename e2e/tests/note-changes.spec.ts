import { request as newRequest, type APIRequestContext, type Request } from "@playwright/test";
import { withNotesChanges, type NotesChanges, type NotesData } from "../../shared/src/index";
import { expect, noteRow, openNotes, selectTab, shareTag, test } from "./fixtures";

/*
 * Only what changed (Specs/offline-and-updates.md, "Only what changed"): a page that has the notes asks
 * GET /api/notes/changes for what changed since, rather than loading every note again. The seed is the admin's:
 * Area (Work 1, Home 2) and Topic (Ideas 3, Shopping 4, Reading 5); "Buy milk" (note 2) has Home and Shopping,
 * "Holiday plans" (7) is a long note, and tab 2 is Home.
 */

/** A copy of someone's notes kept up to date as a page does: loaded once, then only what changed laid over it. */
class Follower {
  data!: NotesData;
  private cursor!: string;

  constructor(readonly request: APIRequestContext) {}

  async load() {
    const response = await this.request.get("/api/notes");
    expect(response.ok()).toBe(true);
    this.cursor = response.headers()["x-notes-cursor"]!;
    expect(this.cursor).toBeTruthy();
    this.data = (await response.json()) as NotesData;
    return this;
  }

  /** Brings the copy up to date: with only what changed, or loading everything again if the server says to. */
  async catchUp(): Promise<{ how: "changes" | "full"; changes?: Extract<NotesChanges, { cursor: string }> }> {
    const response = await this.request.get(`/api/notes/changes?since=${encodeURIComponent(this.cursor)}`);
    expect(response.ok(), await response.text()).toBe(true);
    const changes = (await response.json()) as NotesChanges;
    if (changes.full) {
      await this.load();
      return { how: "full" };
    }
    this.data = withNotesChanges(this.data, changes);
    this.cursor = changes.cursor;
    return { how: "changes", changes };
  }

  /** Catches up, and checks the copy is exactly what loading everything gives. */
  async expectUpToDate(how: "changes" | "full") {
    const result = await this.catchUp();
    expect(result.how).toBe(how);
    expect(this.data).toEqual(await (await this.request.get("/api/notes")).json());
    return result.changes;
  }
}

async function ok(response: Promise<import("@playwright/test").APIResponse>) {
  const answer = await response;
  expect(answer.ok(), await answer.text()).toBe(true);
  return answer.json();
}

test("adding a note, editing its text and changing its tags each send just that note", async ({ page }) => {
  const follower = await new Follower(page.request).load();

  const added = (await ok(page.request.post("/api/notes", { data: { titleText: "From the phone", tagIds: [1] } }))) as { id: number };
  let changes = await follower.expectUpToDate("changes");
  expect(changes!.notes.map((note) => note.id)).toEqual([added.id]);
  expect(changes!.removedNoteIds).toEqual([]);

  await ok(page.request.put(`/api/notes/${added.id}`, { data: { titleText: "From the phone, edited", tagIds: [1] } }));
  changes = await follower.expectUpToDate("changes");
  expect(changes!.notes).toEqual([expect.objectContaining({ id: added.id, titleText: "From the phone, edited" })]);

  await ok(page.request.put(`/api/notes/${added.id}`, { data: { titleText: "From the phone, edited", tagIds: [2, 3] } }));
  changes = await follower.expectUpToDate("changes");
  expect(changes!.notes.map((note) => note.id)).toEqual([added.id]);
  // Nothing else: no categories, tabs or other notes.
  expect(Object.keys(changes!).sort()).toEqual(["cursor", "notes", "removedNoteIds"]);

  // Nothing changed since: nothing is sent.
  changes = await follower.expectUpToDate("changes");
  expect(changes!.notes).toEqual([]);
});

test("every other kind of change, applied as only what changed, gives what loading everything gives", async ({ page }) => {
  const follower = await new Follower(page.request).load();

  await ok(page.request.put("/api/notes/2/lifetime", { data: { lifetime: "Archived" } }));
  await follower.expectUpToDate("changes");
  await ok(page.request.delete("/api/notes/5"));
  expect((await follower.expectUpToDate("changes"))!.removedNoteIds).toEqual([5]);
  await ok(page.request.put("/api/notes/order", { data: { noteOrder: [9, 1, 3] } }));
  expect((await follower.expectUpToDate("changes"))!.noteOrder).toBeDefined();
  await ok(page.request.put("/api/notes/bulk-tags", { data: { noteIds: [1, 3, 9], addTagIds: [4], removeTagIds: [] } }));
  await follower.expectUpToDate("changes");
  // A child of the long note.
  await ok(page.request.put("/api/notes/8", { data: { titleText: "Book flights", tagIds: [2], parentId: 7 } }));
  await follower.expectUpToDate("changes");
  // Deleting the parent changes its child too.
  await ok(page.request.delete("/api/notes/7"));
  await follower.expectUpToDate("changes");

  // Tabs, the All tab's settings, and a whiteboard.
  await ok(page.request.put("/api/tabs/2", { data: { name: "Home", categories: [{ categoryId: 1, tagIds: [2] }], layout: "whiteboard" } }));
  expect((await follower.expectUpToDate("changes"))!.tabs).toBeDefined();
  await ok(page.request.put("/api/tabs/all", { data: { placement: "left", hierarchy: true } }));
  await follower.expectUpToDate("changes");
  await ok(page.request.put("/api/tabs/2/whiteboard/9", { data: { x: 10, y: 20, z: 1 } }));
  expect((await follower.expectUpToDate("changes"))!.whiteboards).toBeDefined();
  // A note on the whiteboard deleted: its row goes with it.
  await ok(page.request.delete("/api/notes/9"));
  await follower.expectUpToDate("changes");

  // Several changes between two catch-ups.
  const one = (await ok(page.request.post("/api/notes", { data: { titleText: "One", tagIds: [] } }))) as { id: number };
  await ok(page.request.post("/api/notes", { data: { titleText: "Two", tagIds: [3] } }));
  await ok(page.request.put(`/api/notes/${one.id}`, { data: { titleText: "One again", tagIds: [5] } }));
  await ok(page.request.delete("/api/notes/1"));
  await follower.expectUpToDate("changes");

  // Going back in the History.
  const history = (await ok(page.request.get("/api/history?limit=5"))) as { changes: { id: number }[] };
  await ok(page.request.post("/api/history/revert", { data: { toChangeId: history.changes[3]!.id } }));
  await follower.expectUpToDate("changes");

  // A category changed: everything is loaded again (which notes show, and how, depends on the tags there are).
  await ok(page.request.put("/api/categories/2", { data: { name: "Topic", multiSelect: true, tags: [{ id: 3, name: "Ideas" }, { id: 4, name: "Shopping" }, { id: 5, name: "Books" }] } }));
  await follower.expectUpToDate("full");
  await follower.expectUpToDate("changes");

  // The notebook loaded again from the database, as after a restart.
  await ok(page.request.post("/api/test/reload"));
  await follower.expectUpToDate("full");

  // A cursor this server didn't make, or that's broken.
  for (const since of ["someone-else.3", "nonsense"]) {
    expect(await ok(page.request.get(`/api/notes/changes?since=${since}`))).toEqual({ full: true });
  }
  expect((await page.request.get("/api/notes/changes")).status()).toBe(400);
});

test("someone a tag is shared with is sent only what changed in the owner's notes they can see", async ({ page, baseURL }) => {
  const admin = page.request;
  const made = (await ok(admin.post("/api/users", { data: { displayName: "Sam Smith", loginName: "sam@example.com" } }))) as { password: string };
  const sam = await newRequest.newContext({ baseURL });
  await ok(sam.post("/api/login", { data: { loginName: "sam@example.com", password: made.password } }));
  const samCopy = await new Follower(sam).load();
  const adminCopy = await new Follower(admin).load();

  // Sharing changes what Sam sees: both load everything again.
  await shareTag(admin, 4, [{ loginName: "sam@example.com", permission: "edit" }]);
  await samCopy.expectUpToDate("full");
  await adminCopy.expectUpToDate("full");
  expect(samCopy.data.notes.map((note) => note.id)).toContain(2);

  // The owner edits a shared note: Sam is sent it, as he sees it.
  await ok(admin.put("/api/notes/2", { data: { titleText: "Buy oat milk", tagIds: [2, 4] } }));
  expect((await samCopy.expectUpToDate("changes"))!.notes).toEqual([expect.objectContaining({ id: 2, titleText: "Buy oat milk", shared: expect.anything() })]);
  await adminCopy.expectUpToDate("changes");

  // A note of the owner's that isn't shared changes: Sam is sent nothing.
  await ok(admin.put("/api/notes/1", { data: { titleText: "Plan the away day", tagIds: [1] } }));
  expect((await samCopy.expectUpToDate("changes"))!.notes).toEqual([]);

  // The shared tag taken off the note: it goes from Sam's notes. Put back: it comes back.
  await ok(admin.put("/api/notes/2", { data: { titleText: "Buy oat milk", tagIds: [2] } }));
  expect((await samCopy.expectUpToDate("changes"))!.removedNoteIds).toEqual([2]);
  await ok(admin.put("/api/notes/2", { data: { titleText: "Buy oat milk", tagIds: [2, 4] } }));
  await samCopy.expectUpToDate("changes");

  // Sam edits it (it's in the owner's notebook), and adds a note with the shared tag (made there too).
  await ok(sam.put("/api/notes/2", { data: { titleText: "Buy oat milk and bread", tagIds: [4] } }));
  await samCopy.expectUpToDate("changes");
  await ok(sam.post("/api/notes", { data: { titleText: "Sam's shopping", tagIds: [4] } }));
  await samCopy.expectUpToDate("changes");
  await adminCopy.expectUpToDate("changes");

  // A name shows on shared notes and tags: changing it loads everything again.
  await ok(admin.put("/api/me/account", { data: { displayName: "The Admin" } }));
  await samCopy.expectUpToDate("full");
  expect(samCopy.data.notes.find((note) => note.id === 2)!.shared!.ownerName).toBe("The Admin");
  await sam.dispose();
});

test("a page brings itself up to date with only what changed when a note is added elsewhere", async ({ page }) => {
  await openNotes(page);
  const loads: string[] = [];
  page.on("request", (request: Request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/notes" || path === "/api/notes/changes") loads.push(`${request.method()} ${path}`);
  });

  // page.request has no connection id: the server tells every page, as for a change on another device.
  const added = (await ok(page.request.post("/api/notes", { data: { titleText: "Added on the phone", tagIds: [1] } }))) as { id: number };
  await expect(noteRow(page, "Added on the phone")).toBeVisible();
  await ok(page.request.put(`/api/notes/${added.id}`, { data: { titleText: "Added on the phone", tagIds: [2] } }));
  await selectTab(page, "Home");
  await expect(noteRow(page, "Added on the phone")).toBeVisible();
  await ok(page.request.delete(`/api/notes/${added.id}`));
  await expect(noteRow(page, "Added on the phone")).toHaveCount(0);

  expect(loads.length).toBeGreaterThan(0);
  expect(loads.every((load) => load === "GET /api/notes/changes")).toBe(true);
});
