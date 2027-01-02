import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { request as requests, type APIRequestContext, type Page } from "@playwright/test";
import { expect, noteRow, openNotes, selectTab, test } from "./fixtures";

const INGEST = "/api/ingest";

interface ApiNote {
  id: number;
  titleText?: string;
  detailsText?: string;
  tagIds: number[];
  dueDateTime?: string;
}

async function notes(request: APIRequestContext): Promise<ApiNote[]> {
  return ((await (await request.get("/api/notes")).json()) as { notes: ApiNote[] }).notes;
}

/** Makes a token for the logged-in person, as Settings does. */
async function makeToken(request: APIRequestContext, name = "Test app"): Promise<string> {
  const response = await request.post("/api/me/api-tokens", { data: { name } });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { token: string }).token;
}

/** A request context with no login, as another app is. */
async function otherApp(): Promise<APIRequestContext> {
  return requests.newContext({ baseURL: test.info().project.use.baseURL });
}

/** The Connected apps section of Settings. */
const section = (page: Page) => page.locator("section.connected-apps");

test("making a token in Settings, adding a note with it, then deleting it", async ({ page }) => {
  await page.goto("/settings");
  await expect(section(page).getByRole("heading", { name: "Connected apps" })).toBeVisible();
  await expect(section(page)).toContainText("/api/ingest");
  await expect(section(page).getByRole("button", { name: "Make token" })).toBeDisabled();
  await section(page).getByLabel("New token's name").fill("Outlook macro");
  await section(page).getByRole("button", { name: "Make token" }).click();

  const dialog = page.getByRole("dialog", { name: "New token" });
  await expect(dialog).toContainText('The token for "Outlook macro"');
  const token = (await dialog.getByTestId("new-token").textContent())!;
  expect(token).toMatch(/^nws_[A-Za-z0-9_-]{43}$/);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
  const listed = section(page).getByRole("list", { name: "Tokens" }).getByRole("listitem");
  await expect(listed).toHaveCount(1);
  await expect(listed).toContainText(`Outlook macro`);
  await expect(listed).toContainText(`ending ${token.slice(-4)}`);
  await expect(listed).toContainText("not used yet");
  // The token itself is never shown again.
  await expect(page.locator("body")).not.toContainText(token);

  const app = await otherApp();
  const added = await app.post(INGEST, { headers: { Authorization: `Bearer ${token}` }, data: { title: "Sent from Outlook", tab: "work" } });
  expect(added.status()).toBe(201);
  expect(await added.json()).toMatchObject({ title: "Sent from Outlook", long: false, tab: "Work", tags: ["Area: Work"], cut: false, created: true });

  await openNotes(page);
  await selectTab(page, "Work");
  await expect(noteRow(page, "Sent from Outlook")).toBeVisible();

  // The History says which app added it.
  await page.goto("/history");
  await expect(page.locator(".history-list > li").first()).toContainText('Added "Sent from Outlook" from "Outlook macro"');

  await page.goto("/settings");
  await expect(listed).toContainText("last used");
  await section(page).getByRole("button", { name: "Delete Outlook macro" }).click();
  await expect(page.getByRole("dialog")).toContainText('Delete the token "Outlook macro"? Apps using it will no longer be able to add notes.');
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(listed).toHaveCount(0);

  const refused = await app.post(INGEST, { headers: { Authorization: `Bearer ${token}` }, data: { title: "Too late" } });
  expect(refused.status()).toBe(401);
  expect(((await refused.json()) as { error: string }).error).toContain("doesn't work");
  await app.dispose();
});

test("a long note with tags, a due date and a clientId, sent twice", async ({ page }) => {
  const token = await makeToken(page.request);
  const app = await otherApp();
  const headers = { Authorization: `Bearer ${token}` };
  const email = {
    title: "Re: the report",
    details: "Hello,\r\n\r\nHere it is.\r\n\tThanks",
    tab: "Home",
    tags: ["ideas", "Topic: Reading"],
    due: "2030-06-01T14:00:00+01:00",
    clientId: `<${"x".repeat(100)}@mail.example.com>`,
  };
  const first = await app.post(INGEST, { headers, data: email });
  expect(first.status()).toBe(201);
  const body = (await first.json()) as { id: number };
  expect(body).toMatchObject({
    long: true,
    tab: "Home",
    tags: ["Area: Home", "Topic: Ideas", "Topic: Reading"],
    dueDateTime: "2030-06-01T13:00:00.000Z",
    created: true,
  });
  const note = (await notes(page.request)).find((n) => n.id === body.id)!;
  expect(note.detailsText).toBe("Hello,\n\nHere it is.\n\tThanks");

  // Sent again (say its answer was lost), it adds nothing.
  const count = (await notes(page.request)).length;
  const again = await app.post(INGEST, { headers, data: email });
  expect(again.status()).toBe(200);
  expect(await again.json()).toMatchObject({ id: body.id, created: false });
  expect(await notes(page.request)).toHaveLength(count);

  // A tag named replaces the tab's in a category that allows only one; words work for the due date.
  const moved = await app.post(INGEST, { headers, data: { title: "At work, really", tab: "Home", tags: ["Work"], due: "tomorrow 3pm" } });
  expect(await moved.json()).toMatchObject({ tags: ["Area: Work"], created: true });
  expect(((await moved.json()) as { dueDateTime?: string }).dueDateTime).toBeDefined();

  // No title: the details' first line.
  const untitled = await app.post(INGEST, { headers, data: { details: "\nFirst line\nSecond line" } });
  expect(await untitled.json()).toMatchObject({ title: "First line", long: true });

  // A check that the token works, with the names it can use.
  const info = await app.get(INGEST, { headers });
  expect(await info.json()).toMatchObject({ token: "Test app", tabs: ["Work", "Home", "On hold"], tags: expect.arrayContaining(["Area: Work", "Topic: Shopping"]) as unknown });
  await app.dispose();
});

test("requests that are refused say why", async ({ page }) => {
  const token = await makeToken(page.request);
  const app = await otherApp();
  const headers = { Authorization: `Bearer ${token}` };
  const errorOf = async (response: Awaited<ReturnType<APIRequestContext["post"]>>) => ((await response.json()) as { error: string }).error;

  const noToken = await app.post(INGEST, { data: { title: "A" } });
  expect(noToken.status()).toBe(401);
  expect(await errorOf(noToken)).toContain("Authorization: Bearer");
  expect((await app.post(INGEST, { headers: { Authorization: "Bearer nws_wrong" }, data: { title: "A" } })).status()).toBe(401);
  // A login's cookie isn't enough: only a token adds notes here.
  expect((await page.request.post(INGEST, { data: { title: "A" } })).status()).toBe(401);

  const before = (await notes(page.request)).length;
  const badTab = await app.post(INGEST, { headers, data: { title: "A", tab: "Garden" } });
  expect(badTab.status()).toBe(400);
  expect(await errorOf(badTab)).toBe('No tab called "Garden". Your tabs are: All, Work, Home, On hold.');
  expect(await errorOf(await app.post(INGEST, { headers, data: { title: "A", tags: ["Nope"] } }))).toBe('No tag called "Nope".');
  expect(await errorOf(await app.post(INGEST, { headers, data: { title: "A", due: "next blue moon" } }))).toContain('"due" wasn\'t understood');
  // A date and time given exactly can be in the past, as in the app.
  expect((await app.post(INGEST, { headers, data: { title: "Was due", due: "2001-01-01T10:00:00Z" } })).status()).toBe(201);
  expect(await errorOf(await app.post(INGEST, { headers, data: {} }))).toContain("needs a");
  const notJson = await app.post(INGEST, { headers: { ...headers, "Content-Type": "application/json" }, data: "{not json" });
  expect(notJson.status()).toBe(400);
  expect(notJson.headers()["access-control-allow-origin"]).toBe("*");
  // Only the note that was due in 2001 was added.
  expect(await notes(page.request)).toHaveLength(before + 1);
  await app.dispose();
});

test("pages on other sites may send notes (CORS)", async ({ page }) => {
  const token = await makeToken(page.request);
  const app = await otherApp();
  const preflight = await app.fetch(INGEST, {
    method: "OPTIONS",
    headers: { Origin: "https://addin.example.com", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization, content-type" },
  });
  expect(preflight.status()).toBe(204);
  expect(preflight.headers()).toMatchObject({
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Authorization, Content-Type",
  });
  expect(preflight.headers()["access-control-allow-credentials"]).toBeUndefined();

  const added = await app.post(INGEST, { headers: { Origin: "https://addin.example.com", Authorization: `Bearer ${token}` }, data: { title: "From an add-in" } });
  expect(added.status()).toBe(201);
  expect(added.headers()["access-control-allow-origin"]).toBe("*");
  expect(added.headers()["cross-origin-resource-policy"]).toBe("cross-origin");

  // And from a real page on another origin, as a browser checks it: a page this test serves itself, on its
  // own port. (It has to be on this computer: Chromium won't let a page on the internet reach localhost.)
  const addin = createServer((_req, res) => res.writeHead(200, { "Content-Type": "text/html" }).end("<html><body>Add-in</body></html>"));
  await new Promise<void>((resolve) => addin.listen(0, "127.0.0.1", resolve));
  await page.goto(`http://127.0.0.1:${(addin.address() as AddressInfo).port}/`);
  const url = `${test.info().project.use.baseURL}${INGEST}`;
  const result = await page.evaluate(
    async ({ url, token }) => {
      const response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ title: "From a browser page", details: "Long" }),
      });
      return { status: response.status, body: (await response.json()) as { long: boolean } };
    },
    { url, token },
  );
  expect(result).toMatchObject({ status: 201, body: { long: true } });
  addin.close();
  await app.dispose();
});
