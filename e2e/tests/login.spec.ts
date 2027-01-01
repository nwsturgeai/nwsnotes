import { ADMIN, PASSWORD, expect, logIn, test, openSettings, accountButton } from "./fixtures";

// These start logged out, rather than with the setup step's saved session.
test.use({ storageState: { cookies: [], origins: [] } });

test("a wrong password is refused", async ({ page }) => {
  await page.goto("/");
  await logIn(page, ADMIN, "not the password");
  await expect(page.getByRole("alert")).toHaveText("Incorrect email or password.");
  await expect(page.getByLabel("Password")).toBeVisible();
});

test("a wrong name is refused, with the same message", async ({ page }) => {
  await page.goto("/");
  await logIn(page, "nobody@example.com", PASSWORD);
  await expect(page.getByRole("alert")).toHaveText("Incorrect email or password.");
});

test("the name is compared ignoring case", async ({ page }) => {
  await page.goto("/");
  await logIn(page, ADMIN.toUpperCase(), PASSWORD);
  await expect(accountButton(page)).toBeVisible();
});

test("logging in with a password needs an email and a password, and Enter in the Password box uses it", async ({ page }) => {
  await page.goto("/");
  const button = page.getByRole("button", { name: "Log in with password" });
  await button.click();
  await expect(page.getByRole("alert")).toHaveText("Please enter your email address, e.g. pat@example.com.");
  await page.getByLabel("Email").fill(ADMIN);
  await button.click();
  await expect(page.getByRole("alert")).toHaveText("Please enter your password.");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel("Password").press("Enter");
  await expect(accountButton(page)).toBeVisible();
});

test("with a password typed, Enter in the Email box logs in with it rather than sending a link", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel("Email").fill(ADMIN);
  await page.getByLabel("Email").press("Enter");
  await expect(accountButton(page)).toBeVisible();
});

test("logging out works even when the service worker isn't running", async ({ page }) => {
  // Service workers are blocked here, so turning off reminders can't finish: logging out mustn't wait for it.
  await page.goto("/");
  await logIn(page, ADMIN, PASSWORD);
  await openSettings(page);
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByLabel("Password")).toBeVisible({ timeout: 6_000 });
  await page.reload();
  await expect(page.getByLabel("Password")).toBeVisible();
});

test.describe(() => {
  // Logging out first turns off this device's reminders, which waits for the service worker, as on the tablet.
  test.use({ serviceWorkers: "allow" });

  test("logging in shows the notes, and logging out goes back to the login page", async ({ page }) => {
    await page.goto("/");
    await logIn(page, ADMIN, PASSWORD);
    await expect(page.locator(".note-list").getByText("Plan the team meeting")).toBeVisible();

    await openSettings(page);
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page.getByLabel("Password")).toBeVisible();

    // The session has gone: reloading doesn't log back in.
    await page.reload();
    await expect(page.getByLabel("Password")).toBeVisible();
  });
});
