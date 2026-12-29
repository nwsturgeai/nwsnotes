import { request as newRequest, type APIRequestContext } from "@playwright/test";
import { answerSharingRequest, expect, shareTag, sharingRequestLink, test } from "./fixtures";

/*
 * Sharing tags, through the API: what each permission level allows on the owner's notes, and what it
 * doesn't. The seed is the admin's: "Buy milk" (note 2) has Home (tag 2) and Shopping (tag 4); "Garden
 * ideas" (9) has Home and Ideas (3); Shopping is orange (hue 30).
 */

const SHOPPING = 4;
const HOME = 2;
const BUY_MILK = 2;
const GARDEN_IDEAS = 9;
const SHARED = -2;

interface ApiNote {
  id: number;
  titleText?: string;
  tagIds: number[];
  dueDateTime?: string;
  shared?: { ownerId: number; ownerName: string; permission: string };
}
interface ApiData {
  notes: ApiNote[];
  categories: { id: number; name: string; tags: { id: number; name: string; hue?: number; ownerName?: string; permission?: string }[] }[];
  tabs: { id: number; name: string; categories: { categoryId: number; tagIds: number[] }[] }[];
  noteOrder: number[];
}

/** A new user (made by the admin), logged in through the API. */
async function userSession(admin: APIRequestContext, baseURL: string, displayName: string, loginName: string): Promise<APIRequestContext> {
  const made = await admin.post("/api/users", { data: { displayName, loginName } });
  expect(made.status()).toBe(201);
  const { password } = (await made.json()) as { password: string };
  const session = await newRequest.newContext({ baseURL });
  expect((await session.post("/api/login", { data: { loginName, password } })).ok()).toBe(true);
  return session;
}

/** Shares a tag, accepting for anyone asked first. */
const share = shareTag;

const data = async (session: APIRequestContext) => (await (await session.get("/api/notes")).json()) as ApiData;
const edit = (session: APIRequestContext, note: ApiNote, change: Partial<ApiNote>) =>
  session.put(`/api/notes/${note.id}`, { data: { titleText: note.titleText, tagIds: note.tagIds, dueDateTime: note.dueDateTime, ...change } });

test("a shared tag's notes, as each permission level allows", async ({ page, baseURL }) => {
  const admin = page.request;
  const sam = await userSession(admin, baseURL!, "Sam Smith", "sam@example.com");

  // Nothing is shared yet: no "Shared with me", and the admin's notes can't be reached.
  expect((await data(sam)).categories.map((c) => c.name)).toEqual(["Lifetime"]);
  expect((await sam.put(`/api/notes/${BUY_MILK}/lifetime`, { data: { lifetime: "Waiting" } })).status()).toBe(404);

  // Read-only: Sam sees Buy milk, with only the shared tag (and its Lifetime), and can't change it.
  expect(await share(admin, SHOPPING, [{ loginName: "sam@example.com", permission: "read" }])).toEqual([
    expect.objectContaining({ displayName: "Sam Smith", loginName: "sam@example.com", permission: "read" }),
  ]);
  let view = await data(sam);
  expect(view.categories.map((c) => c.name)).toEqual(["Shared with me", "Lifetime"]);
  expect(view.categories[0]!.tags).toEqual([{ id: SHOPPING, name: "Shopping", ownerName: "Admin", ownerId: 1, permission: "read" }]);
  expect(view.notes.map((n) => [n.id, n.titleText, n.tagIds, n.shared?.permission])).toEqual([[BUY_MILK, "Buy milk", [SHOPPING, -1], "read"]]);
  let milk = view.notes[0]!;
  expect((await edit(sam, milk, { titleText: "Buy oat milk" })).status()).toBe(403);
  expect((await sam.put(`/api/notes/${BUY_MILK}/lifetime`, { data: { lifetime: "Waiting" } })).status()).toBe(403);
  expect((await sam.post("/api/notes", { data: { titleText: "Eggs", tagIds: [SHOPPING] } })).status()).toBe(403);
  // Other notes of the admin's stay out of reach, even by id.
  expect((await sam.put(`/api/notes/${GARDEN_IDEAS}/lifetime`, { data: { lifetime: "Waiting" } })).status()).toBe(404);

  // Edit: Sam edits the title and changes the Lifetime, but not the tags, the due date, or to the Bin.
  await share(admin, SHOPPING, [{ loginName: "sam@example.com", permission: "edit" }]);
  milk = (await data(sam)).notes[0]!;
  const edited = await edit(sam, milk, { titleText: "Buy oat milk" });
  expect(edited.ok(), await edited.text()).toBe(true);
  expect(((await edited.json()) as ApiNote).tagIds).toEqual([SHOPPING, -1]);
  expect((await edit(sam, milk, { titleText: "Buy oat milk", tagIds: [-1] })).status()).toBe(400);
  expect((await edit(sam, milk, { titleText: "Buy oat milk", dueDateTime: "2030-01-01T09:00:00.000Z" })).status()).toBe(400);
  expect((await sam.put(`/api/notes/${BUY_MILK}/lifetime`, { data: { lifetime: "Waiting" } })).ok()).toBe(true);
  expect((await sam.put(`/api/notes/${BUY_MILK}/lifetime`, { data: { lifetime: "Archived" } })).ok()).toBe(true);
  expect((await sam.put(`/api/notes/${BUY_MILK}/lifetime`, { data: { lifetime: "Bin" } })).status()).toBe(403);
  // Multi-select can't change a shared note's shared tags.
  expect((await sam.put("/api/notes/bulk-tags", { data: { noteIds: [BUY_MILK], addTagIds: [], removeTagIds: [SHOPPING] } })).status()).toBe(400);

  // The admin's note keeps its Home tag, which Sam never saw; the History says Sam made the changes.
  const adminMilk = (await data(admin)).notes.find((n) => n.id === BUY_MILK)!;
  expect([adminMilk.titleText, adminMilk.tagIds]).toEqual(["Buy oat milk", [HOME, SHOPPING, -3]]);
  const history = (await (await admin.get("/api/history")).json()) as { changes: { summary: string }[] };
  expect(history.changes.slice(0, 3).map((c) => c.summary)).toEqual([
    'Archived "Buy oat milk" (by Sam Smith)',
    'Set "Buy oat milk" to Waiting (by Sam Smith)',
    'Edited "Buy oat milk" (by Sam Smith)',
  ]);

  // Edit and delete: Move to bin too. Emptying the Bin is still only the admin's own.
  await share(admin, SHOPPING, [{ loginName: "sam@example.com", permission: "delete" }]);
  expect((await sam.put(`/api/notes/${BUY_MILK}/lifetime`, { data: { lifetime: "Bin" } })).ok()).toBe(true);
  expect(await (await sam.post("/api/notes/empty-bin")).json()).toEqual({ count: 0 });
  expect((await data(admin)).notes.some((n) => n.id === BUY_MILK)).toBe(true);

  // Stopping sharing takes the note away again.
  await share(admin, SHOPPING, []);
  view = await data(sam);
  expect(view.notes).toEqual([]);
  expect(view.categories.map((c) => c.name)).toEqual(["Lifetime"]);
  expect((await sam.put(`/api/notes/${BUY_MILK}/lifetime`, { data: { lifetime: "Active" } })).status()).toBe(404);
  await sam.dispose();
});

test("adding notes with a shared tag puts them in the owner's notebook, under the owner's limit", async ({ page, baseURL }) => {
  const admin = page.request;
  const sam = await userSession(admin, baseURL!, "Sam", "sam@example.com");
  await share(admin, SHOPPING, [{ loginName: "sam@example.com", permission: "edit" }]);
  await share(admin, HOME, [{ loginName: "sam@example.com", permission: "read" }]);
  const samCategory = await sam.post("/api/categories", { data: { name: "Mine", multiSelect: false, tags: [{ name: "Errands" }] } });
  const errands = ((await samCategory.json()) as { tags: { id: number }[] }).tags[0]!.id;

  const added = await sam.post("/api/notes", { data: { titleText: "Eggs", tagIds: [SHOPPING] } });
  expect(added.status()).toBe(201);
  const eggs = (await added.json()) as ApiNote;
  expect([eggs.tagIds, eggs.shared?.ownerName]).toEqual([[SHOPPING, -1], "Admin"]);
  // It's the admin's note, in the admin's notebook and History.
  expect((await data(admin)).notes.find((n) => n.id === eggs.id)?.tagIds).toEqual([SHOPPING, -1]);
  const history = (await (await admin.get("/api/history")).json()) as { changes: { summary: string }[] };
  expect(history.changes[0]!.summary).toBe('Added "Eggs" (by Sam)');

  // With one of Sam's own tags too: Sam sees it, the admin doesn't (it's kept in Sam's notebook).
  const withOwn = await sam.post("/api/notes", { data: { titleText: "Bread", tagIds: [SHOPPING, errands] } });
  expect(withOwn.status()).toBe(201);
  const bread = (await withOwn.json()) as ApiNote;
  expect(bread.tagIds).toEqual([SHOPPING, errands, -1]);
  expect((await data(sam)).notes.find((n) => n.id === bread.id)?.tagIds).toEqual([SHOPPING, errands, -1]);
  expect((await data(admin)).notes.find((n) => n.id === bread.id)?.tagIds).toEqual([SHOPPING, -1]);

  // Refused: with a read-only shared tag, with a due date, with Sam's own tags that don't go together.
  const refused = async (body: object) => {
    const response = await sam.post("/api/notes", { data: { titleText: "No", ...body } });
    return [response.status(), ((await response.json()) as { error: string }).error];
  };
  expect(await refused({ tagIds: [SHOPPING, HOME] })).toEqual([403, '"Home (Admin)" is shared with you to read only, so you can\'t add notes to it.']);
  expect(await refused({ tagIds: [SHOPPING], dueDateTime: "2030-01-01T09:00:00.000Z" })).toEqual([400, "Only Admin can set due dates on their notes."]);
  // Giving one of Sam's own notes a tag shared read-only can't move it there either (see "moving your own note" below).
  const own = (await (await sam.post("/api/notes", { data: { titleText: "Sam's", tagIds: [errands] } })).json()) as ApiNote;
  expect((await sam.put(`/api/notes/${own.id}`, { data: { titleText: "Sam's", tagIds: [errands, HOME] } })).status()).toBe(403);

  // The admin's note limit applies, with a message naming whose notebook is full.
  expect((await admin.put("/api/users/1", { data: { noteLimit: 10 } })).ok()).toBe(true);
  expect(await refused({ tagIds: [SHOPPING] })).toEqual([409, "Admin's notebook is full, so this note can't be added."]);
  await sam.dispose();
});

test("a recipient's own order and colours for shared tags, and tabs on them", async ({ page, baseURL }) => {
  const admin = page.request;
  const sam = await userSession(admin, baseURL!, "Sam", "sam@example.com");
  await share(admin, SHOPPING, [{ loginName: "sam@example.com", permission: "read" }]);
  await share(admin, HOME, [{ loginName: "sam@example.com", permission: "read" }]);
  let tags = (await data(sam)).categories[0]!.tags;
  // In the order they were shared, without the owner's colours.
  expect(tags.map((t) => [t.name, t.hue])).toEqual([["Shopping", undefined], ["Home", undefined]]);

  const layout = await sam.put("/api/shared-tags", { data: { tags: [{ id: HOME, hue: 200 }, { id: SHOPPING }] } });
  expect(layout.ok(), await layout.text()).toBe(true);
  tags = (await data(sam)).categories[0]!.tags;
  expect(tags.map((t) => [t.name, t.hue])).toEqual([["Home", 200], ["Shopping", undefined]]);
  // The admin's own colours are untouched.
  const adminTags = (await data(admin)).categories.flatMap((c) => c.tags);
  expect(adminTags.find((t) => t.id === SHOPPING)?.hue).toBe(30);
  expect(adminTags.find((t) => t.id === HOME)?.hue).toBe(120);
  expect((await sam.put("/api/shared-tags", { data: { tags: [{ id: HOME }] } })).status()).toBe(400);

  // A tab on a shared tag, and Sam's own order of the shared notes.
  const tab = await sam.post("/api/tabs", { data: { name: "Admin's", categories: [{ categoryId: SHARED, tagIds: [HOME] }] } });
  expect(tab.ok(), await tab.text()).toBe(true);
  const order = await sam.put("/api/notes/order", { data: { noteOrder: [GARDEN_IDEAS, BUY_MILK] } });
  expect(await order.json()).toEqual({ noteOrder: [GARDEN_IDEAS, BUY_MILK] });
  expect((await data(admin)).noteOrder).toEqual([]);

  // When Home stops being shared, the tab's filter on it goes (as for a deleted tag).
  await share(admin, HOME, []);
  expect((await data(sam)).tabs.map((t) => [t.name, t.categories])).toEqual([["Admin's", []]]);
  await sam.dispose();
});

test("choosing who to share with, and what can't be shared", async ({ page, baseURL }) => {
  const admin = page.request;
  const sam = await userSession(admin, baseURL!, "Sam", "sam@example.com");
  const robin = await userSession(admin, baseURL!, "Robin", "robin@example.com");
  const error = async (response: Awaited<ReturnType<APIRequestContext["put"]>>) => [response.status(), ((await response.json()) as { error: string }).error];

  expect(await error(await admin.put(`/api/tags/${SHOPPING}/shares`, { data: { shares: [{ loginName: "nobody@example.com", permission: "read" }] } }))).toEqual([
    400,
    "There's no nwsnotes account for nobody@example.com.",
  ]);
  expect((await admin.put(`/api/tags/${SHOPPING}/shares`, { data: { shares: [{ loginName: "admin@example.com", permission: "read" }] } })).status()).toBe(400);
  // Only the owner can share a tag.
  expect((await sam.put(`/api/tags/${SHOPPING}/shares`, { data: { shares: [{ loginName: "robin@example.com", permission: "read" }] } })).status()).toBe(404);
  expect((await sam.get(`/api/tags/${SHOPPING}/shares`)).status()).toBe(404);

  // People: those you've shared with, and those who've shared with you.
  expect(await (await admin.get("/api/shares/people")).json()).toEqual([]);
  await share(admin, SHOPPING, [{ loginName: "sam@example.com", permission: "read" }]);
  expect(await (await admin.get("/api/shares/people")).json()).toEqual([{ id: expect.any(Number), displayName: "Sam", loginName: "sam@example.com" }]);
  expect(await (await sam.get("/api/shares/people")).json()).toEqual([{ id: 1, displayName: "Admin", loginName: "admin@example.com" }]);
  expect(await (await robin.get("/api/shares/people")).json()).toEqual([]);

  // Deleting the tag ends its shares.
  const topic = (await data(admin)).categories.find((c) => c.name === "Topic")!;
  const kept = topic.tags.filter((t) => t.id !== SHOPPING).map((t) => ({ id: t.id, name: t.name }));
  expect((await admin.put(`/api/categories/${topic.id}`, { data: { name: "Topic", multiSelect: true, tags: kept } })).ok()).toBe(true);
  expect((await data(sam)).notes).toEqual([]);
  expect(await (await admin.get("/api/shares/people")).json()).toEqual([]);
  await sam.dispose();
  await robin.dispose();
});

test("someone new is asked by email before a share starts; once linked, shares start straight away", async ({ page, baseURL }) => {
  const admin = page.request;
  const sam = await userSession(admin, baseURL!, "Sam", "sam@example.com");
  const emailsTo = async (to: string) => (await (await admin.get(`/api/test/emails?to=${to}`)).json()) as { subject: string; text: string }[];
  const tagsOf = async (session: APIRequestContext) => (await data(session)).categories.flatMap((c) => c.tags) as { id: number; sharedOut?: string; sharePending?: boolean }[];

  // Sam has never been linked with the admin, so the share waits, and Sam is emailed a link.
  const saved = await admin.put(`/api/tags/${SHOPPING}/shares`, { data: { shares: [{ loginName: "sam@example.com", permission: "edit" }] } });
  expect(await saved.json()).toEqual([expect.objectContaining({ loginName: "sam@example.com", permission: "edit", pending: true })]);
  const emails = await emailsTo("sam@example.com");
  expect(emails.map((email) => email.subject)).toEqual(["Admin wants to share notes with you on nwsnotes"]);
  expect(emails[0]!.text).toContain('Admin (admin@example.com) would like to share their notes tagged "Shopping" with you on nwsnotes.');
  // Until Sam accepts: nothing for Sam, not even the admin in Sam's people; the admin's tag is marked as waiting, with no sharing icon.
  expect((await data(sam)).categories.map((c) => c.name)).toEqual(["Lifetime"]);
  expect((await sam.put(`/api/notes/${BUY_MILK}/lifetime`, { data: { lifetime: "Waiting" } })).status()).toBe(404);
  expect(await (await sam.get("/api/shares/people")).json()).toEqual([]);
  expect((await tagsOf(admin)).find((t) => t.id === SHOPPING)).toEqual(expect.objectContaining({ sharePending: true }));
  expect((await tagsOf(admin)).find((t) => t.id === SHOPPING)?.sharedOut).toBeUndefined();

  // A second tag shared while the first waits isn't asked about again: it's accepted along with it.
  await admin.put(`/api/tags/${HOME}/shares`, { data: { shares: [{ loginName: "sam@example.com", permission: "read" }] } });
  expect(await emailsTo("sam@example.com")).toHaveLength(1);
  const token = decodeURIComponent(new URL(await sharingRequestLink(admin, "sam@example.com")).hash.slice(1));
  // The link's page asks first (public: no login), listing both tags. A wrong link doesn't work.
  const anon = await newRequest.newContext({ baseURL });
  expect(await (await anon.post("/api/share-invite/check", { data: { token } })).json()).toEqual({
    ownerName: "Admin",
    ownerLoginName: "admin@example.com",
    tagNames: ["Shopping", "Home"],
  });
  expect((await anon.post("/api/share-invite/accept", { data: { token: token.replace(/.$/, (c) => (c === "A" ? "B" : "A")) } })).status()).toBe(400);
  expect((await anon.post("/api/share-invite/accept", { data: { token } })).ok()).toBe(true);
  const view = await data(sam);
  expect(view.categories[0]!.tags.map((t) => [t.name, t.permission])).toEqual([["Shopping", "edit"], ["Home", "read"]]);
  expect((await tagsOf(admin)).find((t) => t.id === SHOPPING)).toEqual(expect.objectContaining({ sharedOut: "edit" }));
  expect((await tagsOf(admin)).find((t) => t.id === SHOPPING)?.sharePending).toBeUndefined();
  // Answered, the link stops working.
  expect((await anon.post("/api/share-invite/check", { data: { token } })).status()).toBe(400);

  // Now they're linked, either way round, a share starts straight away with no email.
  const samCategory = await sam.post("/api/categories", { data: { name: "Mine", multiSelect: false, tags: [{ name: "Errands" }] } });
  const errands = ((await samCategory.json()) as { tags: { id: number }[] }).tags[0]!.id;
  const back = await sam.put(`/api/tags/${errands}/shares`, { data: { shares: [{ loginName: "admin@example.com", permission: "read" }] } });
  expect(((await back.json()) as { pending?: boolean }[])[0]!.pending).toBeUndefined();
  expect(await emailsTo("admin@example.com")).toEqual([]);
  expect((await data(admin)).categories.find((c) => c.name === "Shared with me")?.tags.map((t) => t.name)).toEqual(["Errands"]);

  // Turning a request down removes the waiting share, and tells the owner.
  const robin = await userSession(admin, baseURL!, "Robin", "robin@example.com");
  await admin.put(`/api/tags/${SHOPPING}/shares`, { data: { shares: [{ loginName: "sam@example.com", permission: "edit" }, { loginName: "robin@example.com", permission: "read" }] } });
  await answerSharingRequest(anon, "robin@example.com", false);
  expect((await (await admin.get(`/api/tags/${SHOPPING}/shares`)).json()).map((s: { loginName: string }) => s.loginName)).toEqual(["sam@example.com"]);
  expect((await emailsTo("admin@example.com")).map((email) => email.subject)).toEqual(["Robin didn't accept your sharing on nwsnotes"]);
  expect((await data(robin)).categories.map((c) => c.name)).toEqual(["Lifetime"]);
  await anon.dispose();
  await robin.dispose();
  await sam.dispose();
});

test("a recipient stops viewing a tag shared with them, and its owner is emailed", async ({ page, baseURL }) => {
  const admin = page.request;
  const sam = await userSession(admin, baseURL!, "Sam", "sam@example.com");
  await share(admin, SHOPPING, [{ loginName: "sam@example.com", permission: "edit" }]);
  // Only a tag shared with you can be left.
  expect((await sam.delete(`/api/shared-tags/${GARDEN_IDEAS}`)).status()).toBe(404);
  expect((await admin.delete(`/api/shared-tags/${SHOPPING}`)).status()).toBe(404);

  expect((await sam.delete(`/api/shared-tags/${SHOPPING}`)).ok()).toBe(true);
  expect((await data(sam)).notes).toEqual([]);
  expect((await data(sam)).categories.map((c) => c.name)).toEqual(["Lifetime"]);
  expect(await (await admin.get(`/api/tags/${SHOPPING}/shares`)).json()).toEqual([]);
  const emails = (await (await admin.get("/api/test/emails")).json()) as { subject: string; text: string }[];
  expect(emails.map((email) => email.subject)).toEqual(['Sam stopped viewing "Shopping" on nwsnotes']);
  expect(emails[0]!.text).toContain('Sam (sam@example.com) has stopped viewing your shared tag "Shopping" on nwsnotes.');
  await sam.dispose();
});

test("editing a shared long note keeps the owner's due date, which only the owner can change", async ({ page, baseURL }) => {
  const admin = page.request;
  const due = "2030-03-01T18:00:00.000Z";
  const made = await admin.post("/api/notes", { data: { titleText: "Party plans", tagIds: [SHOPPING], detailsText: "Cake", dueDateTime: due } });
  expect(made.ok(), await made.text()).toBe(true);
  const sam = await userSession(admin, baseURL!, "Sam Smith", "sam@example.com");
  await share(admin, SHOPPING, [{ loginName: "sam@example.com", permission: "edit" }]);
  const party = (await data(sam)).notes.find((n) => n.titleText === "Party plans")!;
  expect(party.dueDateTime).toBe(due);

  // Sam's details edit (sent with the due date as it is) keeps it.
  const edited = await edit(sam, party, { detailsText: "Cake and candles" } as Partial<ApiNote>);
  expect(edited.ok(), await edited.text()).toBe(true);
  expect((await edited.json()) as ApiNote & { detailsText: string }).toMatchObject({ detailsText: "Cake and candles", dueDateTime: due });

  // Changing or clearing it is refused.
  for (const dueDateTime of ["2030-04-01T18:00:00.000Z", undefined]) {
    const refused = await edit(sam, party, { detailsText: "Cake", dueDateTime } as Partial<ApiNote>);
    expect(refused.status()).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toBe("Only Admin can change the due dates of their notes.");
  }
  expect((await data(admin)).notes.find((n) => n.titleText === "Party plans")?.dueDateTime).toBe(due);
});

test("a recipient's own tags on a shared note: theirs alone, at any permission", async ({ page, baseURL }) => {
  const admin = page.request;
  const sam = await userSession(admin, baseURL!, "Sam", "sam@example.com");
  const robin = await userSession(admin, baseURL!, "Robin", "robin@example.com");
  await share(admin, SHOPPING, [
    { loginName: "sam@example.com", permission: "read" },
    { loginName: "robin@example.com", permission: "read" },
  ]);
  const mine = await sam.post("/api/categories", { data: { name: "Mine", multiSelect: false, tags: [{ name: "Errands" }, { name: "Urgent" }] } });
  const [errands, urgent] = ((await mine.json()) as { id: number; tags: { id: number }[] }).tags.map((t) => t.id) as [number, number];
  const mineId = ((await (await sam.get("/api/notes")).json()) as ApiData).categories.find((c) => c.name === "Mine")!.id;
  const milkOf = async (session: APIRequestContext) => (await data(session)).notes.find((n) => n.id === BUY_MILK)!;
  const adminChanges = async () => ((await (await admin.get("/api/history")).json()) as { changes: unknown[] }).changes.length;
  const before = await adminChanges();

  // Read-only, Sam tags Buy milk with Errands. Only Sam sees it: not the admin, not Robin, and not in the admin's History.
  const tagged = await edit(sam, await milkOf(sam), { tagIds: [SHOPPING, errands, -1] });
  expect(tagged.ok(), await tagged.text()).toBe(true);
  expect(((await tagged.json()) as ApiNote).tagIds).toEqual([SHOPPING, errands, -1]);
  expect((await milkOf(sam)).tagIds).toEqual([SHOPPING, errands, -1]);
  expect((await milkOf(admin)).tagIds).toEqual([HOME, SHOPPING, -1]);
  expect((await milkOf(robin)).tagIds).toEqual([SHOPPING, -1]);
  expect(await adminChanges()).toBe(before);
  const samHistory = (await (await sam.get("/api/history")).json()) as { changes: { summary: string }[] };
  expect(samHistory.changes[0]!.summary).toBe(`Changed your tags on Admin's note "Buy milk"`);
  // Still read-only for the title, and the admin's tags can't be taken off.
  expect((await edit(sam, await milkOf(sam), { titleText: "Buy oat milk" })).status()).toBe(403);
  expect((await edit(sam, await milkOf(sam), { tagIds: [errands, -1] })).status()).toBe(400);
  // Sam's own categories' rules apply.
  const twoMine = await edit(sam, await milkOf(sam), { tagIds: [SHOPPING, errands, urgent, -1] });
  expect([twoMine.status(), ((await twoMine.json()) as { error: string }).error]).toEqual([400, 'Only one tag can be chosen from "Mine".']);

  // Undo puts it back, in Sam's notebook.
  const changeIds = (JSON.parse(decodeURIComponent(tagged.headers()["x-changes"]!)) as { id: number }[]).map((change) => change.id);
  const undone = await sam.post("/api/history/undo", { data: { changeIds } });
  expect(undone.ok(), await undone.text()).toBe(true);
  expect((await milkOf(sam)).tagIds).toEqual([SHOPPING, -1]);

  // Multi-select: Sam's own note and the shared one both get Urgent.
  const own = (await (await sam.post("/api/notes", { data: { titleText: "Sam's", tagIds: [] } })).json()) as ApiNote;
  const bulk = await sam.put("/api/notes/bulk-tags", { data: { noteIds: [own.id, BUY_MILK], addTagIds: [urgent], removeTagIds: [] } });
  expect(bulk.ok(), await bulk.text()).toBe(true);
  expect((await milkOf(sam)).tagIds).toEqual([SHOPPING, urgent, -1]);
  expect((await data(sam)).notes.find((n) => n.id === own.id)?.tagIds).toEqual([urgent, -1]);
  // It can't be given a parent that way.
  expect((await sam.put("/api/notes/bulk-tags", { data: { noteIds: [BUY_MILK], addTagIds: [], removeTagIds: [], parentId: null } })).status()).toBe(400);

  // Dragged onto a tab of Sam's: Errands replaces Urgent (single-select). A tab that would change its Lifetime is refused.
  const tabId = async (name: string, categories: object[]) => ((await (await sam.post("/api/tabs", { data: { name, categories } })).json()) as { id: number }).id;
  const errandsTab = await tabId("Errands", [{ categoryId: mineId, tagIds: [errands] }]);
  const moved = await sam.put(`/api/notes/${BUY_MILK}/tab-move`, { data: { toTabId: errandsTab } });
  expect(moved.ok(), await moved.text()).toBe(true);
  expect((await milkOf(sam)).tagIds).toEqual([SHOPPING, errands, -1]);
  const waitingTab = await tabId("Waiting", [{ categoryId: -1, tagIds: [-5] }]);
  const refused = await sam.put(`/api/notes/${BUY_MILK}/tab-move`, { data: { toTabId: waitingTab } });
  expect([refused.status(), ((await refused.json()) as { error: string }).error]).toEqual([400, "You can't change the tags of Admin's notes."]);

  // No longer shared, Sam doesn't see it; shared again, Sam's tag is back.
  await share(admin, SHOPPING, []);
  expect((await data(sam)).notes.some((n) => n.id === BUY_MILK)).toBe(false);
  await share(admin, SHOPPING, [{ loginName: "sam@example.com", permission: "read" }]);
  expect((await milkOf(sam)).tagIds).toEqual([SHOPPING, errands, -1]);

  // Deleting Sam's category takes its tags off the shared note too.
  expect((await sam.delete(`/api/categories/${mineId}`)).ok()).toBe(true);
  expect((await milkOf(sam)).tagIds).toEqual([SHOPPING, -1]);
  await sam.dispose();
  await robin.dispose();
});

// --- Moving your own notes into a shared tag (see Specs/sharing.md) ---------------------------------

const IDEAS = 3;
const READING = 5;
const WORK = 1;

interface MovableNote extends ApiNote {
  createdByUserId?: number;
  shared?: { ownerId: number; ownerName: string; permission: string; yours?: true };
  creator?: { userId: number; name: string; tagIds: number[] };
  parentId?: number;
}

/** Sam with a category of their own ("Mine": Errands, Kept), and the admin's Shopping and Reading shared with them to edit. */
async function samWithShares(admin: APIRequestContext, baseURL: string) {
  const sam = await userSession(admin, baseURL, "Sam", "sam@example.com");
  const kim = await userSession(admin, baseURL, "Kim", "kim@example.com");
  await share(admin, SHOPPING, [
    { loginName: "sam@example.com", permission: "edit" },
    { loginName: "kim@example.com", permission: "read" },
  ]);
  await share(admin, READING, [
    { loginName: "sam@example.com", permission: "edit" },
    { loginName: "kim@example.com", permission: "read" },
  ]);
  await share(admin, IDEAS, [{ loginName: "kim@example.com", permission: "read" }]);
  const mine = await sam.post("/api/categories", { data: { name: "Mine", multiSelect: true, tags: [{ name: "Errands" }, { name: "Kept" }] } });
  const [errands, kept] = ((await mine.json()) as { id: number; tags: { id: number }[] }).tags.map((tag) => tag.id) as [number, number];
  const samId = (await (await sam.get("/api/me")).json()) as { id: number };
  return { sam, kim, errands, kept, samId: samId.id };
}

const noteIn = async (session: APIRequestContext, id: number) => (await data(session)).notes.find((n) => n.id === id) as MovableNote | undefined;
const summaries = async (session: APIRequestContext, count: number) =>
  ((await (await session.get("/api/history")).json()) as { changes: { summary: string }[] }).changes.slice(0, count).map((c) => c.summary);
const madeChanges = (response: { headers(): Record<string, string> }) =>
  JSON.parse(decodeURIComponent(response.headers()["x-changes"] ?? "[]")) as { id: number; summary: string }[];

test("moving your own note into a shared tag, and taking it back", async ({ page, baseURL }) => {
  const admin = page.request;
  const { sam, kim, errands, samId } = await samWithShares(admin, baseURL!);
  const added = await sam.post("/api/notes", { data: { titleText: "Sam's list", tagIds: [errands] } });
  const list = (await added.json()) as MovableNote;

  // Sam gives it Shopping: it moves to the admin's notebook. Sam sees it as shared with them, theirs, with their own tag.
  const moved = await edit(sam, list, { tagIds: [SHOPPING, errands] });
  expect(moved.ok(), await moved.text()).toBe(true);
  expect((await moved.json()) as MovableNote).toMatchObject({ id: list.id, tagIds: [SHOPPING, errands, -1], shared: { ownerId: 1, permission: "edit", yours: true } });
  expect(await noteIn(admin, list.id)).toMatchObject({ tagIds: [SHOPPING, -1], createdByUserId: samId, creator: { userId: samId, name: "Sam", tagIds: [SHOPPING] } });
  // Everyone else Shopping is shared with sees it straight away.
  expect((await noteIn(kim, list.id))?.tagIds).toEqual([SHOPPING, -1]);
  expect(await summaries(sam, 1)).toEqual(['Moved "Sam\'s list" to Admin\'s notebook']);
  expect(await summaries(admin, 1)).toEqual(['Added Sam\'s note "Sam\'s list" (by Sam)']);

  // The admin can add their own tags, but not one shared only with others, and can't take off the last tag shared with Sam.
  let adminView = (await noteIn(admin, list.id))!;
  expect((await edit(admin, adminView, { tagIds: [SHOPPING, HOME] })).ok()).toBe(true);
  adminView = (await noteIn(admin, list.id))!;
  const ideas = await edit(admin, adminView, { tagIds: [SHOPPING, HOME, IDEAS] });
  expect([ideas.status(), ((await ideas.json()) as { error: string }).error]).toEqual([400, '"Ideas" isn\'t shared with Sam, so it can\'t go on Sam\'s note.']);
  const last = await edit(admin, adminView, { tagIds: [HOME] });
  expect([last.status(), ((await last.json()) as { error: string }).error]).toEqual([400, 'Only Sam can remove "Shopping", as it\'s Sam\'s note.']);
  // Multi-select can't do it either.
  expect((await admin.put("/api/notes/bulk-tags", { data: { noteIds: [list.id], addTagIds: [], removeTagIds: [SHOPPING] } })).status()).toBe(400);
  // With Reading on it too, either can take off Shopping.
  expect((await edit(admin, adminView, { tagIds: [SHOPPING, HOME, READING] })).ok()).toBe(true);
  adminView = (await noteIn(admin, list.id))!;
  expect((await edit(admin, adminView, { tagIds: [HOME, READING] })).ok()).toBe(true);
  expect((await noteIn(admin, list.id))?.creator?.tagIds).toEqual([READING]);
  // Nobody can put it into a long note.
  expect((await edit(admin, adminView, { tagIds: [HOME, READING], parentId: 7 } as Partial<ApiNote>)).status()).toBe(400);

  // Sam takes off the last shared tag: the note comes back, with Sam's tag. The admin and Kim no longer see it.
  let samView = (await noteIn(sam, list.id))!;
  expect(samView.tagIds).toEqual([READING, errands, -1]);
  const back = await edit(sam, samView, { tagIds: [errands] });
  expect(back.ok(), await back.text()).toBe(true);
  expect(await noteIn(sam, list.id)).toMatchObject({ tagIds: [errands, -1] });
  expect((await noteIn(sam, list.id))?.shared).toBeUndefined();
  expect(await noteIn(admin, list.id)).toBeUndefined();
  expect(await noteIn(kim, list.id)).toBeUndefined();
  expect(await summaries(sam, 1)).toEqual(['Took back "Sam\'s list" from Admin']);
  expect(await summaries(admin, 1)).toEqual(['Returned Sam\'s note "Sam\'s list" to them (by Sam)']);

  // Moved again, it has the admin's Home tag back, kept for them while it was away.
  samView = (await noteIn(sam, list.id))!;
  expect((await edit(sam, samView, { tagIds: [SHOPPING, errands] })).ok()).toBe(true);
  expect((await noteIn(admin, list.id))?.tagIds).toEqual([SHOPPING, HOME, -1]);

  // A note Sam added in the admin's notebook (with a shared tag) is Sam's too: Sam can take it back.
  const eggs = (await (await sam.post("/api/notes", { data: { titleText: "Eggs", tagIds: [SHOPPING] } })).json()) as MovableNote;
  expect((await noteIn(admin, eggs.id))?.creator?.name).toBe("Sam");
  expect((await edit(sam, eggs, { tagIds: [] })).ok()).toBe(true);
  expect(await noteIn(sam, eggs.id)).toMatchObject({ tagIds: [-1] });
  expect(await noteIn(admin, eggs.id)).toBeUndefined();
  await Promise.all([sam.dispose(), kim.dispose()]);
});

test("what stops a note moving, or coming back", async ({ page, baseURL }) => {
  const admin = page.request;
  const { sam, kim, errands, samId } = await samWithShares(admin, baseURL!);
  await share(admin, HOME, [{ loginName: "sam@example.com", permission: "read" }]);
  const add = async (data: object) => (await (await sam.post("/api/notes", { data })).json()) as MovableNote;
  const note = await add({ titleText: "Dentist", tagIds: [errands] });

  // A tag shared read-only, or tags from two people, can't move it.
  expect((await edit(sam, note, { tagIds: [HOME] })).status()).toBe(403);
  // A note in a long note, or with notes in it, stays.
  const plans = await add({ titleText: "Plans", tagIds: [], detailsText: "" });
  const step = await add({ titleText: "Step", tagIds: [], parentId: plans.id });
  const inside = await edit(sam, step, { tagIds: [SHOPPING], parentId: plans.id } as Partial<ApiNote>);
  expect(((await inside.json()) as { error: string }).error).toBe('Take "Step" out of its long note first.');
  const parent = await sam.put(`/api/notes/${plans.id}`, { data: { titleText: "Plans", detailsText: "", tagIds: [SHOPPING] } });
  expect(((await parent.json()) as { error: string }).error).toBe("A long note with notes inside it can't be moved to Admin's notebook.");
  // A note with one of Sam's own shared tags stays, so nobody silently loses it.
  await admin.put("/api/users/" + samId, { data: { noteLimit: 1000 } });
  await share(sam, errands, [{ loginName: "admin@example.com", permission: "read" }]);
  const shared = await edit(sam, note, { tagIds: [SHOPPING, errands] });
  expect(((await shared.json()) as { error: string }).error).toBe('Stop sharing "Dentist" with others first: it has your tag "Errands", which you share.');
  await share(sam, errands, []);
  // The admin's notebook is full.
  const adminCount = (await data(admin)).notes.filter((n) => !n.shared).length;
  expect((await admin.put("/api/users/1", { data: { noteLimit: adminCount } })).ok()).toBe(true);
  const full = await edit(sam, note, { tagIds: [SHOPPING] });
  expect([full.status(), ((await full.json()) as { error: string }).error]).toEqual([409, "Admin's notebook is full, so this note can't be moved there."]);
  expect((await admin.put("/api/users/1", { data: { noteLimit: 1000 } })).ok()).toBe(true);
  expect((await edit(sam, note, { tagIds: [SHOPPING] })).ok()).toBe(true);
  // It moves only once: the admin can't give it a tag Kim shares with them, which would move it on to Kim.
  const kims = await kim.post("/api/categories", { data: { name: "Kim's", multiSelect: true, tags: [{ name: "Club" }] } });
  const club = ((await kims.json()) as { tags: { id: number }[] }).tags[0]!.id;
  await share(kim, club, [{ loginName: "admin@example.com", permission: "edit" }]);
  const onward = await edit(admin, (await noteIn(admin, note.id))!, { tagIds: [SHOPPING, club] });
  expect([onward.status(), ((await onward.json()) as { error: string }).error]).toEqual([400, '"Dentist" belongs to Sam, so it can\'t be moved to another notebook.']);

  // Sam's notebook is full: Sam can't take it back.
  const samCount = (await data(sam)).notes.filter((n) => !n.shared).length;
  expect((await admin.put(`/api/users/${samId}`, { data: { noteLimit: samCount } })).ok()).toBe(true);
  const takeBack = await edit(sam, (await noteIn(sam, note.id))!, { tagIds: [] });
  expect([takeBack.status(), ((await takeBack.json()) as { error: string }).error]).toEqual([
    409,
    "Your notebook is full, so you can't take this note back. Empty the Bin to make room.",
  ]);
  // Even read-only (and full), it comes back by itself when the admin stops sharing Shopping with Sam.
  await share(admin, SHOPPING, [{ loginName: "sam@example.com", permission: "read" }]);
  await share(admin, SHOPPING, [{ loginName: "kim@example.com", permission: "read" }]);
  expect(await noteIn(admin, note.id)).toBeUndefined();
  expect(await noteIn(sam, note.id)).toMatchObject({ tagIds: [-1] });
  expect(await summaries(sam, 1)).toEqual(['"Dentist" came back from Admin\'s notebook (by Admin)']);
  await Promise.all([sam.dispose(), kim.dispose()]);
});

test("a moved note comes back by itself when its tags stop being shared with its creator", async ({ page, baseURL }) => {
  const admin = page.request;
  const { sam, errands } = await samWithShares(admin, baseURL!);
  const add = async (titleText: string) => (await (await sam.post("/api/notes", { data: { titleText, tagIds: [errands] } })).json()) as MovableNote;
  const a = await add("A");
  const b = await add("B");
  expect((await edit(sam, a, { tagIds: [SHOPPING, READING, errands] })).ok()).toBe(true);
  expect((await edit(sam, b, { tagIds: [SHOPPING] })).ok()).toBe(true);

  // Reading stops being shared with Sam (but not with Kim): it comes off A, which keeps Shopping.
  await share(admin, READING, [{ loginName: "kim@example.com", permission: "read" }]);
  expect((await noteIn(admin, a.id))?.tagIds).toEqual([SHOPPING, -1]);
  // Sam stops viewing Shopping: both come back, A with its own tag.
  expect((await sam.delete(`/api/shared-tags/${SHOPPING}`)).ok()).toBe(true);
  expect(await noteIn(sam, a.id)).toMatchObject({ tagIds: [errands, -1] });
  expect(await noteIn(sam, b.id)).toMatchObject({ tagIds: [-1] });
  expect((await data(admin)).notes.some((n) => n.id === a.id || n.id === b.id)).toBe(false);

  // Moved again, then the admin deletes the category: it comes back.
  await share(admin, SHOPPING, [{ loginName: "sam@example.com", permission: "edit" }]);
  expect((await edit(sam, (await noteIn(sam, a.id))!, { tagIds: [SHOPPING, errands] })).ok()).toBe(true);
  expect((await admin.delete("/api/categories/2")).ok()).toBe(true);
  expect(await noteIn(sam, a.id)).toMatchObject({ tagIds: [errands, -1] });
  await sam.dispose();
});

test("a moved note goes back to its creator's bin, and going back in the History leaves it where it is", async ({ page, baseURL }) => {
  const admin = page.request;
  const { sam, errands } = await samWithShares(admin, baseURL!);
  const note = (await (await sam.post("/api/notes", { data: { titleText: "Receipt", tagIds: [errands] } })).json()) as MovableNote;
  const before = ((await (await admin.get("/api/history")).json()) as { changes: { id: number }[] }).changes[0]!.id;
  const samBefore = ((await (await sam.get("/api/history")).json()) as { changes: { id: number }[] }).changes[0]!.id;
  expect((await edit(sam, note, { tagIds: [SHOPPING, errands] })).ok()).toBe(true);
  const garden = (await noteIn(admin, GARDEN_IDEAS))!;
  expect((await edit(admin, garden, { titleText: "Garden plans" })).ok()).toBe(true);

  // Going back in either History never moves it.
  expect((await admin.post("/api/history/revert", { data: { toChangeId: before } })).ok()).toBe(true);
  expect((await noteIn(admin, note.id))?.creator?.name).toBe("Sam");
  expect((await noteIn(admin, GARDEN_IDEAS))?.titleText).toBe("Garden ideas");
  expect(await summaries(admin, 1)).toEqual([
    "Went back to an earlier change (2 changes undone; 1 note moved to or from another notebook since left as it is)",
  ]);
  expect((await sam.post("/api/history/revert", { data: { toChangeId: samBefore } })).ok()).toBe(true);
  expect((await data(sam)).notes.filter((n) => n.id === note.id).map((n) => n.shared?.ownerName)).toEqual(["Admin"]);

  // The admin empties the Bin: it isn't deleted, but goes to Sam's Bin.
  expect((await admin.put(`/api/notes/${note.id}/lifetime`, { data: { lifetime: "Bin" } })).ok()).toBe(true);
  expect(await (await admin.post("/api/notes/empty-bin")).json()).toEqual({ count: 2 });
  expect(await noteIn(admin, note.id)).toBeUndefined();
  expect(await noteIn(sam, note.id)).toMatchObject({ tagIds: [errands, -4] });
  await sam.dispose();
});

test("Undo and Redo of moving a note", async ({ page, baseURL }) => {
  const admin = page.request;
  const { sam, errands } = await samWithShares(admin, baseURL!);
  const note = (await (await sam.post("/api/notes", { data: { titleText: "Swap", tagIds: [errands] } })).json()) as MovableNote;
  const moved = await edit(sam, note, { tagIds: [SHOPPING] });
  const made = madeChanges(moved);
  expect(made.map((change) => change.summary)).toEqual(['Moved "Swap" to Admin\'s notebook', 'Added Sam\'s note "Swap"']);

  // Undo takes it back; Redo moves it again.
  const undone = await sam.post("/api/history/undo", { data: { changeIds: made.map((change) => change.id) } });
  expect(undone.ok(), await undone.text()).toBe(true);
  expect(await noteIn(admin, note.id)).toBeUndefined();
  const redo = ((await undone.json()) as { changes: { id: number; summary: string }[] }).changes;
  expect(redo[0]?.summary).toBe('Took back "Swap" from Admin');
  expect((await sam.post("/api/history/undo", { data: { changeIds: redo.map((change) => change.id) } })).ok()).toBe(true);
  expect((await noteIn(admin, note.id))?.tagIds).toEqual([SHOPPING, -1]);
  await sam.dispose();
});
