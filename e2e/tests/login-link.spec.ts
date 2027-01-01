import type { APIRequestContext, Browser, BrowserContext, Page } from "@playwright/test";
import { accountButton, expect, test } from "./fixtures";

// See "Logging in with an emailed link" in Specs/users.md.

const SUBJECT = "Your nwsnotes login link";
const LINK_NOT_WORKING = "This link has expired or has already been used.";
const CODE_EXPIRED = "That code has expired. Ask for a new login link.";

/** Another device, logged out, with this project's screen and settings. */
async function newDevice(browser: Browser): Promise<BrowserContext> {
  const use = test.info().project.use;
  return browser.newContext({
    baseURL: use.baseURL,
    viewport: use.viewport,
    hasTouch: use.hasTouch,
    isMobile: use.isMobile,
    userAgent: use.userAgent,
    serviceWorkers: "block",
    storageState: { cookies: [], origins: [] },
  });
}

/** The admin adds a user through the API, returning their id. */
async function addUser(request: APIRequestContext, displayName: string, loginName: string): Promise<number> {
  const response = await request.post("/api/users", { data: { displayName, loginName } });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { user: { id: number } }).user.id;
}

interface SentEmail {
  subject: string;
  text: string;
  html: string;
}

/** The login-link emails the test server would have sent to this address, oldest first. */
async function loginEmailsTo(request: APIRequestContext, to: string): Promise<SentEmail[]> {
  const emails = (await (await request.get(`/api/test/emails?to=${encodeURIComponent(to)}`)).json()) as SentEmail[];
  return emails.filter((email) => email.subject === SUBJECT);
}

/** The link and code in the `count`th login email sent to this address (waiting for it, as it's sent after the answer). */
async function emailed(request: APIRequestContext, to: string, count = 1): Promise<{ link: string; code: string; email: SentEmail }> {
  await expect.poll(async () => (await loginEmailsTo(request, to)).length).toBe(count);
  const email = (await loginEmailsTo(request, to))[count - 1]!;
  const link = /Log in to nwsnotes: (\S+)/.exec(email.text)?.[1];
  const code = /Or type this code on the login page: (\d{6})/.exec(email.text)?.[1];
  expect(link, "the link in the email").toBeDefined();
  expect(code, "the code in the email").toBeDefined();
  return { link: link!, code: code!, email };
}

/** The login page on a new, logged-out device, with the email typed in. */
async function loginPage(browser: Browser, email: string): Promise<Page> {
  const page = await (await newDevice(browser)).newPage();
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  return page;
}

const ageAsk = (request: APIRequestContext, loginName: string, byMs: number) => request.post("/api/test/login-link-age", { data: { loginName, byMs } });

test("a login link: asked for on the login page, emailed, and logging in on whichever device opens it, once", async ({ page, browser }) => {
  await addUser(page.request, "Kim", "kim@example.com");

  // Checked in the page first.
  const asker = await loginPage(browser, "kim");
  await asker.getByRole("button", { name: "Email me a login link" }).click();
  await expect(asker.getByRole("alert")).toHaveText("Please enter your email address, e.g. pat@example.com.");

  // Enter in the Email box, with no password, asks for the link.
  await asker.getByLabel("Email").fill("Kim@Example.com");
  await asker.getByLabel("Email").press("Enter");
  await expect(asker.getByRole("status")).toHaveText(
    "If there's an account for Kim@Example.com, we've sent it a login link. It works once, for 15 minutes.",
  );
  await expect(asker.getByText("Open the link on this device, or type the code from the email here.")).toBeVisible();
  await expect(asker.getByText("It can take a few minutes to arrive. If it doesn't, check your junk folder.")).toBeVisible();
  // The password part is still there.
  await expect(asker.getByRole("button", { name: "Log in with password" })).toBeVisible();

  // The email.
  const { link, code, email } = await emailed(page.request, "kim@example.com");
  expect(email.text).toContain("Hello Kim,");
  expect(email.text).toContain(
    "The link and the code work once, for 15 minutes. If you didn't ask for this, ignore this email: nobody can log in without it.",
  );
  expect(email.html).toContain(`<a href="${link}">Log in to nwsnotes</a>`);
  expect(email.html).toContain(`<strong>${code}</strong>`);
  expect(link).toMatch(new RegExp(`^http://localhost:\\d+/login-link#[\\w-]+\\.${code}\\.[\\w-]+$`));

  // Opened on another device: nothing happens until "Log in" is pressed, and the token leaves the address bar.
  const other = await (await newDevice(browser)).newPage();
  await other.goto(link);
  await expect(other.getByText("Log in to nwsnotes as kim@example.com?")).toBeVisible();
  await expect(other).toHaveURL(/\/login-link$/);
  expect((await other.request.post("/api/login-link/check", { data: { token: link.split("#")[1] } })).ok(), "the link is still waiting").toBe(true);
  await other.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(accountButton(other)).toBeVisible();
  await expect(accountButton(other)).toHaveText("K");

  // It works only once, and its code is used up with it.
  const again = await (await newDevice(browser)).newPage();
  await again.goto(link);
  await expect(again.getByRole("alert")).toHaveText(LINK_NOT_WORKING);
  await asker.getByLabel("Code").fill(code);
  await asker.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(asker.getByRole("alert")).toHaveText(CODE_EXPIRED);
});

test("the code: it logs in only in the browser that asked, a wrong one is refused, and five wrong ones end it", async ({ page, browser, playwright }) => {
  await addUser(page.request, "Kim", "kim@example.com");
  const asker = await loginPage(browser, "kim@example.com");
  await asker.getByRole("button", { name: "Email me a login link" }).click();
  const { code } = await emailed(page.request, "kim@example.com");

  // Another browser, which didn't ask, can't use it.
  const elsewhere = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
  const fromElsewhere = await elsewhere.post("/api/login-link/code", { data: { code } });
  expect(fromElsewhere.status()).toBe(400);
  expect(((await fromElsewhere.json()) as { error: string }).error).toBe(CODE_EXPIRED);

  // "Use a different email" goes back, keeping the email; asking again within the minute sends no new email,
  // and the code already sent still works here.
  await asker.getByRole("button", { name: "Use a different email" }).click();
  await expect(asker.getByLabel("Email")).toHaveValue("kim@example.com");
  await asker.getByRole("button", { name: "Email me a login link" }).click();
  await expect(asker.getByLabel("Code")).toBeVisible();

  await asker.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(asker.getByRole("alert")).toHaveText("Please enter the code from the email.");
  const wrong = code === "000000" ? "111111" : "000000";
  await asker.getByLabel("Code").fill(wrong);
  await asker.getByLabel("Code").press("Enter");
  await expect(asker.getByRole("alert")).toHaveText("That code isn't right.");
  await asker.getByLabel("Code").fill(code);
  await asker.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(accountButton(asker)).toBeVisible();
  expect(await loginEmailsTo(page.request, "kim@example.com")).toHaveLength(1);

  // Five wrong codes end the ask: even the right one doesn't work after them.
  await ageAsk(page.request, "kim@example.com", 2 * 60 * 1000);
  const browserTwo = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
  expect((await browserTwo.post("/api/login-link", { data: { loginName: "kim@example.com" } })).status()).toBe(204);
  const second = await emailed(page.request, "kim@example.com", 2);
  const wrongTwo = second.code === "000000" ? "111111" : "000000";
  for (let i = 1; i <= 4; i++) {
    const answer = await browserTwo.post("/api/login-link/code", { data: { code: wrongTwo } });
    expect(((await answer.json()) as { error: string }).error).toBe("That code isn't right.");
  }
  const fifth = await browserTwo.post("/api/login-link/code", { data: { code: wrongTwo } });
  expect(((await fifth.json()) as { error: string }).error).toBe("Too many wrong codes. Ask for a new login link.");
  const right = await browserTwo.post("/api/login-link/code", { data: { code: second.code } });
  expect(((await right.json()) as { error: string }).error).toBe(CODE_EXPIRED);
  expect((await browserTwo.post("/api/login-link/check", { data: { token: second.link.split("#")[1] } })).status()).toBe(400);
});

test("a newer link replaces the older one, and a link runs out after 15 minutes", async ({ page, playwright }) => {
  await addUser(page.request, "Kim", "kim@example.com");
  const browserOne = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
  const ask = () => browserOne.post("/api/login-link", { data: { loginName: "kim@example.com" } });
  const check = (link: string) => browserOne.post("/api/login-link/check", { data: { token: link.split("#")[1] } });

  expect((await ask()).status()).toBe(204);
  const first = await emailed(page.request, "kim@example.com");
  expect(((await (await check(first.link)).json()) as { loginName: string }).loginName).toBe("kim@example.com");

  // Within the minute, asking again sends nothing, and the first link still works.
  expect((await ask()).status()).toBe(204);
  await page.waitForTimeout(500);
  expect(await loginEmailsTo(page.request, "kim@example.com")).toHaveLength(1);
  expect((await check(first.link)).ok()).toBe(true);

  // After it, a new link, and the first stops working.
  await ageAsk(page.request, "kim@example.com", 2 * 60 * 1000);
  expect((await ask()).status()).toBe(204);
  const second = await emailed(page.request, "kim@example.com", 2);
  expect((await check(first.link)).status()).toBe(400);
  expect((await check(second.link)).ok()).toBe(true);

  // 15 minutes on, it has run out, and so has its code.
  await ageAsk(page.request, "kim@example.com", 15 * 60 * 1000);
  const expired = await check(second.link);
  expect(expired.status()).toBe(400);
  expect(((await expired.json()) as { error: string }).error).toBe(LINK_NOT_WORKING);
  const code = await browserOne.post("/api/login-link/code", { data: { code: second.code } });
  expect(((await code.json()) as { error: string }).error).toBe(CODE_EXPIRED);
});

test("a turned-off account's link stops working, and nobody is emailed for an unknown email, a turned-off account or a waiting request", async ({
  page,
  playwright,
  browser,
}) => {
  const kim = await addUser(page.request, "Kim", "kim@example.com");
  const anon = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
  const ask = (loginName: string) => anon.post("/api/login-link", { data: { loginName } });

  // Kim asks, then is turned off: the link stops working.
  expect((await ask("kim@example.com")).status()).toBe(204);
  const { link } = await emailed(page.request, "kim@example.com");
  expect((await page.request.put(`/api/users/${kim}`, { data: { disabled: true } })).ok()).toBe(true);
  const device = await (await newDevice(browser)).newPage();
  await device.goto(link);
  await expect(device.getByRole("alert")).toHaveText(LINK_NOT_WORKING);

  // A waiting request for an account.
  expect(
    (await anon.post("/api/account-requests", { data: { loginName: "lee@example.com", displayName: "Lee", password: "a long password" } })).status(),
  ).toBe(201);

  // The same answer for each, and no email.
  await ageAsk(page.request, "kim@example.com", 2 * 60 * 1000);
  for (const loginName of ["nobody@example.com", "kim@example.com", "lee@example.com"]) {
    expect((await ask(loginName)).status(), loginName).toBe(204);
  }
  await page.waitForTimeout(500);
  expect(await loginEmailsTo(page.request, "nobody@example.com")).toHaveLength(0);
  expect(await loginEmailsTo(page.request, "kim@example.com")).toHaveLength(1);
  expect(await loginEmailsTo(page.request, "lee@example.com")).toHaveLength(0);

  // Not an email: refused.
  expect((await ask("kim")).status()).toBe(400);
});

test("asking is limited to 5 times an hour from one address", async ({ page }) => {
  const headers = { "X-Test-Client": `login-link-${Date.now()}` };
  for (let i = 1; i <= 5; i++) {
    expect((await page.request.post("/api/login-link", { data: { loginName: "nobody@example.com" }, headers })).status()).toBe(204);
  }
  const sixth = await page.request.post("/api/login-link", { data: { loginName: "nobody@example.com" }, headers });
  expect(sixth.status()).toBe(429);
  expect(((await sixth.json()) as { error: string }).error).toBe("Too many requests from here. Please wait an hour and try again.");
});
