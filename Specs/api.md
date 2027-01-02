# Adding notes from other apps

## Requirements

People want their own apps to add notes, regular or long: an Outlook macro (classic Outlook for Windows, in VBA) that saves an email as a note, scripts on their Windows PC, and later, an Office add-in for New Outlook, which runs in a browser and can't run macros.

### Tokens
- **Settings has a "Connected apps" section** (after Google Calendar), where a person makes a token for each app, giving it a name (e.g. "Outlook macro", at most 60 characters), and deletes tokens. Deleting asks first, and the token stops working at once.
- **A new token is shown once**, in a pop-up with Copy and Done, saying to copy it now and keep it private. After that Settings lists each token by name, with its last 4 characters, the day it was made and the day it was last used ("not used yet" before then), and never shows it again.
- A person can have at most 10 tokens. With 10, the form to make one is replaced by a line saying to delete one first.
- A token only adds notes to its owner's own notebook (and, through a tab, to notebooks with tags shared with them, as texted notes do). It can't read, change or delete notes.
- Guests have no tokens (they have no Settings). A team has no tokens. An account that's turned off can't add notes with its tokens.
- The section shows the address apps send notes to, and links to the help page ("Sending notes from your own apps").

### Sending a note
- `POST /api/ingest`, with `Authorization: Bearer <token>` and a JSON body: `title`, and optionally `details`, `long`, `tab`, `tags`, `due`, `clientId` and `notify` (see the help page, `docs/api.md`, for what each does).
- **A long note** when `details` isn't empty, or `long` is true. With no `title`, the details' first line is the title.
- **Too long is cut, not refused:** a title over 500 characters is cut at a word with "…", details over 10,000 characters are cut, and the answer says `"cut": true`. Windows line ends become "\n".
- **`tab`:** named as in text messages (its name or spoken name, small slips allowed; "All" is no tab). The note gets the tab's tags, and its first parent note, as a texted note does. A tab whose name doesn't match is refused (unlike a text, where it becomes part of the title), listing the tabs.
- **`tags`:** the person's own tags by name (any case), or as "Category: Tag" when two categories have a tag of that name. Lifetime and "Shared with me" tags can't be named. In a category that allows only one tag, a named tag replaces the tab's.
- **`due`:** an ISO 8601 date and time with a time zone, used as it is (even if it's passed, as in the app), or words read as a texted "Due" is ("tomorrow 3pm"), which can't be in the past.
- **`clientId`:** the same text sent again adds nothing: the answer is 200 with the note added before and `"created": false`. It can be up to 500 characters (an email's id, say); it's kept as a hash.
- **`notify`:** true sends the usual notification ("Saved to Work", with the title and which token) to the person's devices with reminders on. Off unless asked for: an app may send many.
- New notes start New, as always. **The History names the token:** `Added "Call the garage" from "Outlook macro"`.
- The person's open pages show the note straight away (a live update).
- **The answer** is 201 with the note's id, title, whether it's long, its tab, its tags as "Category: Tag", its due date, `cut` and `created`. Refusals are JSON `{ "error": "..." }`, saying why in words a person can act on: 400 (the note), 401 (no token, or one that doesn't work), 403 (account turned off), 429 (too many), 503 (the database isn't loaded).
- **`GET /api/ingest`** with a token answers with the token's name, the owner's name, and the tab and tag names it can use: a check that an app is set up right.

### Other sites (CORS)
- Pages on any other site may call `/api/ingest` from a browser (an Office add-in's page, say): the token is the only proof of who's sending, never a cookie, so there's nothing for another site to borrow.

### Limits
- At most 60 notes a minute with one token (then 429, with `Retry-After`).
- At most 20 wrong tokens in 15 minutes from one address (then 429), so tokens can't be guessed.

## Agreed technical decisions

- **Tokens** are `nws_` and 32 random bytes in base64url (47 characters). Only their SHA-256 is kept (a fast hash is enough for long random tokens, unlike passwords), in the user's `data` column as `apiTokens`: id, name, hash, last 4 characters, when made, and when last used. No new table.
- **Last used** is saved at most once an hour per token, so each note doesn't write to the `users` table.
- **The routes:** `server/src/apiNotes.ts`. `/api/ingest` is mounted before the app's JSON reader, with its own (1 MB), so that even a refusal (a body that isn't JSON, a wrong token) carries the CORS headers and another site's page can read why. Session cookies are ignored there. `/api/me/api-tokens` (GET, POST, DELETE `/:id`) needs a login; guests are refused by the usual guest check.
- **CORS:** `Access-Control-Allow-Origin: *`, `Allow-Methods: GET, POST, OPTIONS`, `Allow-Headers: Authorization, Content-Type`, `Max-Age: 86400`, no `Allow-Credentials`; an `OPTIONS` is answered 204. `Cross-Origin-Resource-Policy: cross-origin` replaces helmet's `same-origin` on these answers.
- **Shared with texts and Alexa:** the tab's tags and parent (`tabTagIds` and `tabParentFor` in `dictation.ts`), and `readSpokenDue`. Checking the body and matching tag names are in `shared/src/apiNotes.ts`, with unit tests.
- **The History's source** is `{ app: <token name> }` (alongside "sms", "alexa" and "calendar").
- **The server log** has a line for each note sent, naming the token's id and the user, never the note.
- **Tests:** `e2e/tests/api.spec.ts` (Settings, sending notes, refusals, CORS, including a real cross-origin fetch from a page the test serves), `shared/test/apiNotes.test.ts`.
