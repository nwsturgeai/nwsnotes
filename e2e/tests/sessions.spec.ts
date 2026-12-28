import type { BrowserContext, Page } from "@playwright/test";
import { ADMIN, PASSWORD, expect, logIn, openNotes, test } from "./fixtures";

/*
 * How long a login lasts: a session runs out after 15 days without being used, and in any case 180 days
 * after logging in. Using the app extends it, with a fresh cookie once a day. The tests make cookies as if
 * they were made in the past, since the server's clock can't be moved.
 */

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;

/** Gives the browser a session cookie made at `issuedAt`, for a login at `loginAt` (default: the current login). */
async function backdateSession(page: Page, issuedAt: number, loginAt?: number): Promise<number> {
  const response = await page.request.post("/api/test/session-cookie", { data: { issuedAt, loginAt } });
  expect(response.ok(), await response.text()).toBe(true);
  return ((await response.json()) as { loginAt: number }).loginAt;
}

async function sessionCookie(context: BrowserContext) {
  const cookie = (await context.cookies()).find((each) => each.name === "nwsnotes_session");
  expect(cookie, "the session cookie").toBeDefined();
  const [, , loginAt, expires] = cookie!.value.split(".").map(Number);
  return { value: cookie!.value, loginAt: loginAt!, expires: expires!, browserExpires: cookie!.expires * 1000 };
}

test("a cookie less than a day old isn't replaced", async ({ page }) => {
  const response = await page.request.get("/api/me");
  expect(response.ok()).toBe(true);
  expect(response.headers()["set-cookie"]).toBeUndefined();
});

test("using the app extends the session, keeping the login time", async ({ page, context }) => {
  const now = Date.now();
  const loginAt = await backdateSession(page, now - 2 * DAY, now - 2 * DAY);
  const before = await sessionCookie(context);
  expect(before.expires).toBeLessThan(now + 13 * DAY + MINUTE);

  expect((await page.request.get("/api/me")).ok()).toBe(true);

  const after = await sessionCookie(context);
  expect(after.value).not.toBe(before.value);
  expect(after.loginAt).toBe(loginAt);
  expect(after.expires).toBeGreaterThan(now + 15 * DAY - MINUTE);
  expect(after.expires).toBeLessThan(Date.now() + 15 * DAY + MINUTE);
  // The browser keeps it for as long as the session lasts.
  expect(Math.abs(after.browserExpires - after.expires)).toBeLessThan(MINUTE);
});

test("a session not used for 15 days runs out", async ({ page }) => {
  const now = Date.now();
  await backdateSession(page, now - 15 * DAY - MINUTE, now - 20 * DAY);
  expect((await page.request.get("/api/me")).status()).toBe(401);

  await page.goto("/");
  await expect(page.getByLabel("Password")).toBeVisible();
  await logIn(page, ADMIN, PASSWORD);
  await expect(page.getByRole("link", { name: "Settings" })).toBeVisible();
});

test("a session isn't extended past 180 days from logging in", async ({ page, context }) => {
  const now = Date.now();
  const loginAt = now - 170 * DAY;
  await backdateSession(page, now - 2 * DAY, loginAt);

  expect((await page.request.get("/api/me")).ok()).toBe(true);
  const refreshed = await sessionCookie(context);
  expect(refreshed.expires).toBe(loginAt + 180 * DAY);

  // Once that's near, using the app gives no fresh cookie, as it couldn't last any longer.
  await backdateSession(page, now - 2 * DAY, now - 175 * DAY);
  const response = await page.request.get("/api/me");
  expect(response.ok()).toBe(true);
  expect(response.headers()["set-cookie"]).toBeUndefined();
});

test("a session ends 180 days after logging in, however recently it was used", async ({ page }) => {
  const now = Date.now();
  await backdateSession(page, now - DAY, now - 180 * DAY - MINUTE);
  expect((await page.request.get("/api/me")).status()).toBe(401);

  await page.goto("/");
  await expect(page.getByLabel("Password")).toBeVisible();
});

test("logging out still logs out the browser's other tabs after the cookie was refreshed", async ({ page }) => {
  await openNotes(page);

  // The tab's live connection was opened with the cookie from before it was refreshed.
  await backdateSession(page, Date.now() - 2 * DAY);
  const before = await sessionCookie(page.context());
  expect((await page.request.get("/api/me")).ok()).toBe(true);
  expect((await sessionCookie(page.context())).value).not.toBe(before.value);

  // Another tab logs out (as a request, so only the server, closing the live connection, can tell this tab).
  expect((await page.request.post("/api/logout")).ok()).toBe(true);
  await expect(page.getByLabel("Password")).toBeVisible({ timeout: 10_000 });
});
