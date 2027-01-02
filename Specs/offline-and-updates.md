# Offline use, live updates and app updates

## Offline use
It should be possible to do some note creation and editing whilst offline.
The settings page should not be available whilst offline.
For now, tag reordering is not supported whilst offline.
Bulk tag updates (multi-select) are not supported whilst offline.
Note ordering (edit-order mode) is not supported whilst offline.
If the same note is changed both offline on one device and online elsewhere, the last change to reach the server wins. The exception is a long note: if it changed elsewhere while it was being edited offline, the offline version is saved as a new note, "(offline copy)", instead of replacing it (see "Changes queued offline" in [long-form.md](long-form.md)).
An existing long note can't be edited offline: it opens read only, and an editor left open closes after 5 minutes offline with nothing written in it meanwhile. Opening a long note always fetches it from the server first (see "Long notes and going offline" in [long-form.md](long-form.md)).
If this device can't save its offline copy (e.g. its storage is full), the notes page says so, as notes opened offline may then be out of date.
A typed regular note added on the notes page is saved in the background, online too: it appears in the list straight away and the next note can be written at once, without waiting for a slow connection. If the server refuses it (the note limit is reached, say), it goes from the list again, and a notice that stays until it's closed gives its title in full and the reason (see "Saving new notes in the background" below).
Editing a note online that has changed elsewhere since the edit started (another tab, another device, or someone it's shared with) doesn't silently replace that change: the app says so and lets the user choose.

## Several tabs in one browser
Tabs share the login: logging out in one tab logs out the others, and logging in as someone else in one tab sends the others to the login page.
Changes one tab queues while offline show in the other tabs, and any tab that can reach the server sends them.
Notes created offline keep the date and time they were created offline.

## App updates
When a new version of the app has been deployed, the installed Android app should pick it up reliably.
When a new version has been downloaded, show a notice "A new version is ready" with a "Reload" button. Tapping it switches to the new version. The app should never reload by itself, so nothing being written is lost.
The app should check for a new version once every day.
The settings page should show which version is running, and have a button to check for a new version straight away.

## Sharing to nwsnotes
On Android, the installed app is in the share sheet, so text shared from another app (a web page, a message, an email, some notes) can be sent to nwsnotes.
Shared text is saved straight away as a new long note: the text is its details. It has no tags and starts New, like any new note, so it shows in "All". It then opens in the long note editor (with the title locked and the details ready to edit), so the title and tags can be changed before tapping Finish.
The title is the first of these that there is:
1. the title (subject) the sharing app sent, if any (e.g. a web page's title from Chrome), its spaces and line breaks made single spaces;
2. the first non-blank line of the shared text, cut at a word to at most 80 characters ending "…" (the line stays in the details too);
3. the shared link, cut the same way;
4. "Shared note".
A link the app sends separately goes on a line of its own after the text, unless the text already includes it.
Details longer than a long note allows (10,000 characters) are cut short, and a notice says so; otherwise a notice says "The shared text was saved as a new long note."
Sharing works offline too: the note is made on the device and sent when the connection is back, like any note made offline. If the app isn't logged in, the shared text is kept until the login is done.

## Agreed technical decisions

### Live updates (WebSocket)
- The website connects to `wss://nwsnotes.com/ws`, on the same port (443) as the site.
- The server only accepts the connection if the session cookie is valid and the request's `Origin` is the site's own address, so other websites can't connect using the cookie.
- Each page load creates a random connection id and sends it with every change it makes (`X-Connection-Id` header). After a change is saved (a note added, a category added or edited, or a tab added, edited or deleted), the server sends `{ "type": "data-changed" }` to every other open connection; they reload the notes, categories and tabs with `GET /api/notes`. The same message will be used later for note editing and deleting.
- If the connection drops, the website reconnects automatically, waiting a little longer after each failed attempt. After any reconnect, and whenever the app comes back on screen, it reloads the notes in case it missed a message.
- These background reloads don't show "Loading...", don't clear a title being typed, and keep the list scrolled to the bottom. If one fails, a small notice is shown instead of the full error page.
- Logging out closes the connection, and those of the browser's other tabs.
- With several users (see [users.md](users.md)), "data changed" messages go only to the same user's other connections, and the offline copy is kept per user.
- The server pings each connection regularly so idle connections aren't silently dropped.

### Only what changed
A page that already has the notes is sent only what changed, not every note again, when it reloads them for a live update, a reconnect or coming back on screen. Adding a note, editing its text or its tags then sends that one note rather than the whole notebook (over 1 MB for a large one).
- **Cursor:** `GET /api/notes` sends where its data is up to in an `X-Notes-Cursor` header: the server's own id (made when it starts) and a number. The page keeps it with the notes.
- **Change log (`server/src/changeFeed.ts`):** every change saved to any notebook gets the next number, and the server remembers, in memory, the last 5000: which notebook, the ids of the notes added, changed or removed (and of shared notes whose own tags changed), and which other parts changed (the note order, tabs, whiteboards, and so on). It's worked out in `NoteStore.commitSave` from how the notebook was before and after, so every change is covered, whatever made it, without each route saying what it changed.
- **`GET /api/notes/changes?since=<cursor>`:** the notes changed since the cursor in the person's own notebook and the notebooks shared with them, each exactly as `GET /api/notes` has it (or listed in `removedNoteIds` if they can no longer see it), each other part that changed, whole, and a new `cursor`. The page lays them over what it shows (`withNotesChanges` in `shared/`), keeping the notes in `GET /api/notes`'s order.
- **When everything is loaded again instead:** the answer is `{ "full": true }`, and the page loads everything with `GET /api/notes` as before, when the cursor is from before the server started, or older than the changes it remembers; when a notebook in view was loaded again or replaced (the tests' reload and reset); when any categories in view changed (which notes someone sees, and who made them, depends on the tags that exist); and after anything outside the notebooks that changes what people see: who a tag is shared with (or a recipient's order or colours of their shared tags), or a person's or team's name, or people removed. Those are rare.
- **This device's waiting changes:** once changes have waited in the outbox since the page last loaded everything, its next reload loads everything. The server may have refused one, which changes nothing there, so only a full reload takes it off the page.
- The cursor is read before the data is put together, so a change saved meanwhile may be sent twice, which does no harm, but is never missed. A page whose notes were loaded afresh while it waited for changes doesn't apply them.
- The page opened from this device's offline copy has no cursor, so its first reload loads everything.

### Android app (PWA)
- A web app manifest with the app name, theme and background colours, `display: standalone`, and PNG icons at 192×192 and 512×512, including a maskable icon.
- A service worker (built with `vite-plugin-pwa`) caches only the website's own files, never `/api` calls. When offline, the app opens from its local copy of the data (see "Offline use"). Only if there's no local copy yet (it has never loaded on this device) does it show the normal startup error page.
- The service worker updates as described in "App updates" below.
- Check on the live site that the security headers (helmet's Content Security Policy) allow the manifest, service worker and WebSocket.

### Sharing to nwsnotes
- The manifest's `share_target` is `{ action: "/share", method: "GET", params: { title, text, url } }`. GET, so no service-worker code is needed: the service worker's navigation fallback (or the server's) serves the app at `/share`.
- At startup (`captureShare` in `client/src/shareTarget.ts`, before the app reads its address), `/share`'s query is made into the note's title and details (`sharedNote` in `shared/src/shareTarget.ts`), kept in session storage (`nwsnotes.shared`) and the address replaced with `/`. Nothing shared (all empty) keeps nothing.
- Once the notes have loaded (after logging in, if need be), `App` takes it from session storage (so it's made only once, a reload doesn't make it again) and adds it with `offlineApi.addNote` (so offline it goes in the outbox), then opens it: `/?note=<id>` as a new history entry. Side by side, an address's note is ignored as usual, so the note is only added.

### App updates
- **Why updates were missed:** the app always opens from the copy of its files saved on the tablet. The new version is only downloaded in the background after that, so it showed up one full restart late at best. Force-quitting during the download, or Android keeping the app alive behind the scenes, could hold it back for longer.
- **Waiting for a tap:** `vite-plugin-pwa` switches from `registerType: "autoUpdate"` to `"prompt"`, and the app registers the service worker itself with `registerSW` from `virtual:pwa-register`, instead of the injected script.
  - A downloaded new version waits until "Reload" is tapped. The tap tells it to take over, then reloads the page once it has (or after 5 seconds if it hasn't, so the tap always does something).
  - This also works on a page opened with a hard refresh (Ctrl+F5 or Ctrl+Shift+R), which the service worker isn't in charge of: such a page still shows the notice, and "Reload" still switches.
  - If "Reload" is never tapped, the new version still takes over the next time the app is fully closed and opened again, as before.
  - The first time this version reaches a device, the version running there has no "Reload" notice. So this one update only takes over once the app is fully closed and opened again. Later updates show the notice.
- **The notice:** "A new version is ready" with a "Reload" button, in the same style as the app's other notices. It stays until it's tapped and doesn't fade.
  - It shows on the notes page and the settings pages.
  - It's hidden while a note is being edited, a long note is open, or a title is being typed in the new-note area, so tapping it can't lose unsaved work. It appears again once that's finished.
  - Changes waiting in the offline outbox are kept in IndexedDB, so they survive the reload and are sent afterwards.
- **Daily check:** the app keeps the time of its last check in local storage (`nwsnotes.lastUpdateCheck`). When the app starts, when it comes back on screen, and every hour while it's open, it checks for a new version if the last check was 24 hours or more ago.
  - A check asks the server for the service worker file (`/sw.js`), which is small. If it has changed, the new version downloads in the background and the notice appears once it's ready.
  - Android's browser also makes this check by itself each time the app starts. That can't be turned off, and it costs very little.
  - While offline, no check is made, and the last-check time isn't updated, so it's tried again once the app is back online.
- **Settings page:** a new "App version" section, placed just before Account.
  - It shows "Version:" followed by the build's date and time in the tablet's local time, e.g. "30 Oct 2026, 14:05". The build time is set by Vite's `define` (`__BUILD_TIME__`) at build time.
  - It has a "Check for updates" button. While checking, the button shows "Checking…". Afterwards a line under it says one of:
    - "You have the latest version."
    - "A new version is ready", with its own "Reload" button;
    - "Couldn't check for updates: <error>".
  - A manual check also counts as the day's check.
  - In development there's no service worker, so the button is disabled with the text "Updates aren't available in development."

### Offline use
- **Local copy of the data:** after every successful load or background reload, the app saves the whole data (notes, categories, tabs) into the browser's IndexedDB on that device.
  - If the app starts and the server can't be reached, it opens from this copy instead of showing the startup error page. That works from cold, e.g. after the tablet restarts with no signal, because the service worker already serves the app's own files offline.
  - IndexedDB is used rather than local storage, because handwritten notes are images and local storage is small (about 5 MB).
- **Outbox:** every change made offline goes into an outbox, also in IndexedDB. It survives reloads and restarts, and is applied to the local copy straight away, so the list behaves as it does online. Each entry is one API call to make later:
  - adding a note: typed, handwritten or long, child notes included;
  - editing a note, including long autosaves. Pending edits of the same note collapse into the latest one, so 30-second autosaves don't pile up;
  - waiting, archive, reinstate and bin;
  - cancelling a new long note, which deletes it. If that note was itself created offline, its add and delete cancel each other out in the outbox.
- **Temporary ids:** the server hands out note ids, so a note created offline gets a temporary negative id (-1001, -1002, …) until it's sent.
  - Real note ids are always positive. Lifetime's negative ids are tag ids, which are a separate set, so there's no clash.
  - When the add is sent, the server's real id replaces the temporary one everywhere: in the local copy, and in later outbox entries. That includes a child note's `parentId` pointing at a long note created offline.
- **No duplicate notes:** every add (online or offline) sends a random `clientId`.
  - The server keeps each note's `clientId`. If an add arrives with a `clientId` it already has, it returns that note instead of creating a second one. This covers a connection that drops after the server saved the note but before the reply arrived.
  - `clientId` is optional, so older pages still work.
- **Creation times:** an add made offline, or saved in the background, sends its `createdDateTime`. The server uses it if it's a valid time and not in the future; otherwise it uses its own clock. Other online adds don't send it.
- **Detecting offline:** the browser's own online/offline flag isn't trusted.
  - Any change request that fails without reaching the server (a network error, or no reply within 10 seconds) puts the app offline, and that change goes into the outbox.
  - So does a 502, 503 or 504: that's the proxy in front of the server saying the server itself is down. In development the Vite proxy answers 502 too when the API server isn't running, so offline use can be tried by stopping it.
  - A failed background reload also puts it offline. Any other reply from the server, even an error, means it's online.
  - While offline, the app checks the server about every 15 seconds with `GET /api/notes/ping` (which needs the session and returns `{ ok: true }`, so it doesn't download every note). It also checks when the browser reports being back online, when the app comes back on screen, and when the live-update connection reconnects.
- **Syncing:** once the server answers again, the outbox is sent in order, one entry at a time, and then the whole data is reloaded.
  - A network or server failure (no reply, or a 5xx error) stops the sync, which is tried again at the next check. Nothing is lost.
  - An entry the server rejects (a 4xx error, e.g. the note was emptied from the Bin on another device meanwhile) is dropped, and a notice names the note whose change was lost and gives the server's reason: "The change to "Buy milk" couldn't be saved and was dropped: <reason>", or for a new note "Your new note "Buy milk" couldn't be saved: <reason>" (a new handwritten one: "A new handwritten note couldn't be saved: …"). It's red, and stays until its × is pressed (other notices come and go below it meanwhile), so the title of a note that wasn't saved can still be read and copied.
  - A 401 (session expired) keeps the whole outbox and shows the login page. The outbox is sent once the user has logged in again.
  - Only one tab on a device sends the outbox at a time, using a browser lock (`navigator.locks`), so two open tabs don't send the same changes twice.
- **Conflicts:** an offline edit replaces any edit made elsewhere in the meantime, when it reaches the server (its queued update is sent without `baseModifiedDateTime`), so offline work is never dropped as a conflict.
- **Edits that started from an old version (online):** `PUT /api/notes/:id` takes an optional `baseModifiedDateTime`, the note's `lastModifiedDateTime` when the edit started. If the note has changed since, the server refuses with 412 and changes nothing. The check runs in the notebook's queue of changes, so two edits from the same starting point can't both be saved.
  - The new-note area's edit mode sends it. A refusal keeps what was typed and says "This note was changed somewhere else … Save again to replace that change with yours, or cancel to keep it." Saving again sends no `baseModifiedDateTime`.
  - The long editor sends it with every save, moving it on to each reply's `lastModifiedDateTime`. On a refusal it stops autosaving and asks "Keep mine" (saves without the check, and finishes if Finish was what was refused) or "Discard mine" (closes, leaving the other version).
  - A note with changes still in the outbox has no server version to compare against, so its edits are sent without the check.
- **Several tabs:**
  - The outbox is one IndexedDB value shared by the browser's tabs. Before deciding whether a change can go straight to the server, a tab re-reads it, so a change never overtakes one another tab queued earlier; if it has to queue behind them and the tab can reach the server, it sends the outbox.
  - Whenever a tab changes the outbox it tells the others on a `BroadcastChannel` (`nwsnotes-offline`). They re-read it, lay it over what they show (notes another tab created offline appear, with their clock icon), and send it if they can reach the server. A note created offline whose add another tab sent takes its real id in every tab.
  - Logging out tells the other tabs too: they forget the user's copy and outbox and show the login page, so a tab that's offline can't put the outbox back afterwards.
  - Every request sends `X-User-Id`, the user the page is showing. If the session cookie is someone else's (another tab logged in as them), the server refuses it with 401 "Someone else has logged in in another tab of this browser.", and the page shows the login page. The outbox is kept, for when that user logs in again.
  - Logging in or out closes the live-update connections the browser's old cookie opened (only that browser's; other devices have their own cookies), so the other tabs find out straight away.
- **Not available offline:**
  - The settings page, and with it category editing and tag reordering. The account button (whose menu has Settings) is greyed out with the hint "Not available offline". If the connection drops while the settings page is open, it's replaced by a short message saying settings need a connection, with a "← Notes" link.
  - Bulk tag updates: edit-order mode (where notes are selected) can't be turned on, with the same hint. If tag changes for selected notes are waiting when the connection drops, Accept is greyed out until it's back, and edit-order mode stays on until they're accepted or cancelled.
  - Note ordering: the Edit order button is greyed out, with the same hint. If edit-order mode is on when the connection drops, it turns off.
  - The "New" pill's "reset the New tags" pop-up, and the long editor's Cancel for a note created online (deleting needs the server). Cancel still works for a long note created offline.
- **Showing the state:**
  - While offline, a small red cloud-with-a-slash icon sits just left of the stylus icon in the header, at the same 24px size. `fa-cloud-slash` itself is only in Font Awesome Pro, so it's `fa-cloud` with `fa-slash` drawn over it. Hovering shows "Offline" plus the number of changes waiting, e.g. "Offline: 3 changes waiting".
  - A note with changes still waiting to be sent shows a small `fa-clock` icon beside its creation date, until it's synced.
  - After a sync, a short notice says how many changes were saved ("3 offline changes saved").
- **Live updates:** while offline, the WebSocket keeps trying to reconnect as now. Messages that arrive mid-sync are ignored, as the sync ends with a full reload anyway.

### Saving new notes in the background
On a slow connection, waiting for the server before a new note shows (with the add area disabled meanwhile) took seconds. So a typed regular note added on the notes page goes through the outbox online too:
- **Which notes:** typed notes added from the add area (at the bottom or the top, child notes of an open long note included). Handwritten notes still wait for the server, so a refused note's writing isn't lost; so do long notes and everything else. Only where the device can keep the outbox (IndexedDB): otherwise closing the tab before the note was sent would lose it.
- **How:** `offlineApi.addNote(body, { background: true })` puts the add in the outbox straight away, marked `background`, with a temporary id, and sends the outbox (as a change queued behind others is). The note shows at once with its clock icon ("Waiting to be saved"), and the add area is ready for the next note. Later changes to it, or to any note, queue behind it, as they do behind any waiting change.
- **Quiet:** its save isn't counted in the "N offline changes saved" notice, and it doesn't make the next reload load everything (as other waiting changes do, in case one is refused): if it's refused, `withPending` leaves out a note with a temporary id that's no longer waiting. If sending it finds the server can't be reached, the app goes offline and the add becomes an ordinary offline change (counted, and so on).
- **Its own tab sends it:** other tabs show it (it's in the shared outbox), but leave it to the tab that added it, which offers it for Undo once sent. A tab that hears of the saved note (a "data changed" message) before its real id shows it once: a note with a temporary id is left out while one with the same `clientId` and a real id is there.
- **Once saved:** `whenSaved(tempId)` resolves with the server's note. Adding it is then offered for Undo, unless something newer has been offered meanwhile or 5 minutes have passed. A note added at the top is shown there at once, and the order is saved with its real id once it has one (one Undo takes back both, as for any add at the top).
- **Changes that need the server:** moving a note to another tab (the tab-move drop, or a drag to another column side by side), multi-select's Accept and the list's buttons that move all its Waiting notes to Archived (or Archived notes to the Bin) wait, if a note they change is still being saved, until the outbox has been sent (`afterSaved`), then use its real id. Should what's waiting not be sendable now, they say "Earlier changes are still being saved. Try again in a moment."
- **Refused:** a 4xx reply drops it like any outbox entry: it goes from the list, and the notice (see "Syncing") gives its title and the server's reason. The note limit, for instance, is checked only by the server.
- **Tests:** `background-save.spec.ts`: a note shows straight away with its clock, and the next one can be added while it's held back; neither is announced as offline; a refused note goes, with a notice giving its title and the reason that stays past other notices until closed; a note added at the top stays there, and the order is saved; adding it can be undone once it's saved.
