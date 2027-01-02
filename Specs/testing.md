# Automated tests

## Automated tests
The app should have automated end-to-end tests, which use the app the way a person does: in a real browser, tapping and typing.
They should cover the main features, so that later changes (such as moving to a database) can be checked quickly and reliably.
The tests must never touch real notes: they use their own test data, starting from the same known state every time.
It should be easy to run the tests on my PC, and they should also run automatically on GitHub.
When a test fails, it should be easy to see what went wrong.

## Agreed technical decisions

### Automated tests
- **Tool:** Playwright Test (`@playwright/test`), in Chromium, the engine of Chrome on the Android tablet.
- **Where:** a new workspace, `e2e/`, with `playwright.config.ts`, the tests in `e2e/tests/*.spec.ts`, and their starting data in `e2e/fixtures/`.
- **What's tested:** the built app, served by the Express server, as in production apart from HTTPS. This is closer to what runs on the tablet than the Vite dev server.
  - The tests start their own server on its own port (3100), so they run alongside the dev servers (3000 and 5173) without clashing.
  - `npm run test:e2e` builds the client first, then runs the tests.
- **Test data, never real notes:**
  - The test server keeps its data in a temporary folder, set by a new `NWSNOTES_DATA_DIR` setting. It's only honoured outside production; production still uses `config.json`.
  - The tests start from a known set of data in `e2e/fixtures/seed.json`: a few categories (one single-select, one multi-select, with colours), a few tabs, and a mix of notes (typed, handwritten, long with children, and every Lifetime).
  - Before each test, the data is put back to that seed through `POST /api/test/reset`. This test-only endpoint exists only when the server is started with `NWSNOTES_TEST=1` and isn't in production. In production it doesn't exist at all, so it can't be called.
  - It also clears the push devices and resets note ids, so every test starts identically and tests don't depend on each other.
  - Tests run one at a time (one worker), because they share the one server and its data.
- **Logging in:** a setup step logs in once with the dev password (as the admin, `admin`, once there are several users; see [users.md](users.md)) and saves the session. Every test reuses it, apart from the login tests themselves.
- **Screen sizes:** two Playwright "projects":
  - **tablet:** 768×1024, touch, the Android Chrome user agent;
  - **desktop:** 1280×800, mouse.
  - Every spec runs as the desktop. Only the specs where touch or the screen's size matters run as the tablet too (`TABLET_SPECS` in `e2e/playwright.config.ts`: the stylus, whiteboard, side-by-side, long-note, list and tab specs); the rest (server behaviour, accounts, settings, syncing) would only repeat themselves. A new spec with touch-only tests, or whose layout changes with the screen's size, is added to that list.
- **Browser features:**
  - **Service workers** are blocked by default, so a cached old build can't confuse a test. They're allowed in the offline and app-update tests, and in the logout test (logging out turns off the device's reminders, which needs the service worker).
  - **Time zone and language:** the browser is set to Europe/London and en-GB, so dates show the same wherever the tests run.
  - **Notifications:** permission is granted where reminders are tested. Headless Chromium always reports `Notification.permission` as "denied", so that test also tells the page the permission is granted.
  - **New versions:** the app-update tests make a "new version" by changing the built `sw.js` the test server serves, and put it back after each test. The browser fetches that file itself, so a test can't intercept the request instead.
  - **Time:** tests that depend on time (due dates turning bold or red, the daily update check) use Playwright's clock control instead of waiting.
- **First set of tests,** one file per area:
  - **login:** wrong password, logging in, logging out.
  - **notes:** adding typed notes with tags (Enter, Ctrl+Enter to the top, long press), editing, cancelling, the "Cr."/"Due" dates.
  - **lifetime:** waiting, archive, reinstate, bin, Reset New, Archived to Bin and Empty Bin, with their confirmations and counts.
  - **tabs and filters:** switching tabs, the filter row, its counts and TOTAL, reset filters, search, and the "…" menu at narrow widths.
  - **ordering:** edit-order mode and dragging a note; the shared order (a note on two tabs keeps its place relative to the others on both, "All" included, and adding at the top there); making the shared order from older per-tab orders, the higher tab winning; going back in the History.
  - **multi-select:** selecting notes in edit-order mode, All/None, Cancel and Escape, bulk tag changes, the tabs until a pill is clicked, and the Lifetime buttons with notes selected.
  - **long:** creating, editing, autosave, cancel and delete, child notes, converting a note, matching the tab, the formatting overlay lining up, and tickboxes (ticking, Undo, and spacing out a typed `[]`).
  - **formatting:** `*bold*`, `_underline_`, `/italic/`, `-strikethrough-` and `#highlight#` in the list, words like "and/or" left alone, and titles starting `[x]` not shown as tickboxes.
  - **stylus:** drawing a handwritten note, the eraser, and pen width.
  - **voice:** the microphone button with a fake `SpeechRecognition`: where it shows, listening, the words in the box, stopping, errors and offline (see [voice.md](voice.md)).
  - **settings:** categories (add, rename, reorder, colours, changing to single-select, deleting tags, deleting a category and undoing it, deleting every category, a note sent with a since-deleted tag), tabs (add, edit, reorder, delete), stylus mode and columns.
  - **due dates:** setting, clearing and the colours over time; long notes' button in their editor (greyed out until the title is accepted, saved straight away, kept by later saves), their date in the list, and converting a note with one.
  - **offline:** the server is cut off mid-test. Adding and editing still work, the offline icon shows, and the changes sync when the server comes back.
  - **sharing to the app** (`share-target.spec.ts`; `sharedNote` unit tested in `shared/test/shareTarget.test.ts`): the manifest's share target; shared text becoming a long note's details, titled with its first line or the shared title, a shared link after the text, opening in the editor, the notice, not made again on reload; nothing shared making nothing; the text kept through logging in.
  - **live updates:** two browser windows. A change in one appears in the other.
  - **app updates and reminders:** the settings sections and their buttons. Real push delivery can't be tested, as it needs Google's push service.
  - **Google Calendar** (`google-calendar.spec.ts`, against the fake Google; `calendar-text.spec.ts` unit tests the hashtag and description code): connecting (and the calendar made), events made from notes and changed with them (title, time keeping the event's length, tags, details, handwritten notes), deleted and put back with the Lifetime and due date, and none for notes already past due; events added and changed in Google becoming and changing notes (hashtags in the title and on the tags line, unknown ones kept, two tags with the same name, single-select categories, HTML descriptions, long conversion, deleting to the Bin, the History); all-day and multi-day events, the 09:00 alert and Google refusing it; recurring series; the webhook; no nwsnotes reminder for notes with an event; a full notebook; access removed and the calendar deleted, then connecting again; disconnecting; and, in the app, the Settings section (declined, connected, a problem, Connect again, Disconnect) and a note from Google appearing live, "all day".
- **Writing tests:** tests find things the way a person would, by their labels and text (`getByRole`, `getByLabel`), rather than by CSS classes, so restyling doesn't break them. Where that isn't possible, elements get a `data-testid`.
- **When a test fails:** Playwright keeps a screenshot of the failure. Recording every test slows them all down, so a video and a trace (a step-by-step recording that shows each action and the page at that moment) are made only when a failed test is tried again, which happens once on GitHub. `npx playwright show-report` opens them. Locally, run the failing test again with `--trace on` for its trace. `npm run test:e2e:ui` opens Playwright's UI mode, to run and watch tests one by one.
- **On GitHub:**
  - A new workflow, `.github/workflows/test.yml`, runs the tests on every pull request. The report is kept as a download when a test fails.
  - GitHub stops a job after 20 minutes, and the end-to-end tests run one at a time, so they're split into 4 shards (`--shard=1/4` … `4/4`), each on its own machine with its own server and data, at the same time. The type-check and unit tests run once, in their own job. A last job, `test`, passes only when every other job has, so the pull request has one result to look at; each shard's report is kept separately (`playwright-report-1` … `-4`). If a shard comes near 20 minutes, add more shards.
  - The deploy workflow also runs the tests first, split into the same 4 shards (with the type-check in its own job); the deploy job waits for them all, so a failing test stops a deployment.
- **From now on:** each new feature or change comes with new or updated tests, as part of the same branch.
