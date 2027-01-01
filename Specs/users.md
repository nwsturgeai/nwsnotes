# Users: separate notebooks for family and friends

## Requirements

The app can be used by several people, each with their own completely separate notebook. Nobody can see or change anyone else's notes, categories, tabs, history or settings. The one exception is tags an owner chooses to share, described in [sharing.md](sharing.md).

Team accounts, notebooks shared by a group of people who each switch to them from their own account, are described in [teams.md](teams.md).

### Accounts
- People ask for an account themselves on a public sign-up page (`/signup`), which the admin shares with family and friends, choosing their own password. The admin confirms each request before it can be used. The admin can also still add an account directly, with a generated password.
- A person logs in with their email address and a password: every login name is an email address.
- When the admin creates an account, the app generates a password and shows it to the admin once, so the admin can send it to the person.
- Each person can change their own password in Settings, once logged in.
- Each person can change their own display name and login email in Settings. A new email is confirmed by a link sent to it before it's used, and the old email is told once it has changed.
- Someone who has forgotten their password can reset it themselves: the login page's "Forgot your password?" emails a link to their login email, and the link lets them choose a new one. It works once, for an hour.
- Whenever someone changes their own password (by an emailed link or in Settings), they're emailed to say so, so they'd notice if it wasn't them.
- The admin can reset a person's password (the app generates a new one and shows it once), and can turn an account off and on again. A turned-off account can't log in, and any devices it's logged in on are logged out.
- The admin can't see anyone else's notes.
- The existing notes, categories, tabs and history become the admin's own notebook, unchanged.

### New accounts
- A new account starts empty: no notes, no categories and no tabs (only the built-in "All" tab and the built-in Lifetime category). An introduction guide, written separately later, will explain how to start.

### Later, not now
- iPhone support.
- Encryption.
- Deleting an account and its data (an account can be turned off instead).

## Agreed technical decisions

### Users
- **Stored in the database,** in a new `users` table: `id` (1, 2, 3...), `login_name` (unique, compared ignoring case) and `data` (`jsonb`) holding:
  - `displayName`, shown in Settings and the users page;
  - `passwordHash`, in the existing scrypt format (`scrypt$<N>$<salt>$<hash>`, see `server/src/auth.ts`);
  - `admin` (true only for user 1; there's one admin, and it can't be changed in the app);
  - `disabled` (turned off);
  - `sessionVersion`, a number that goes up whenever this user's existing logins must stop working (see Sessions);
  - `createdDateTime` and `lastLoginDateTime`.
- **Login names are email addresses:** something before an `@`, then a domain with at least one dot (e.g. `pat@example.com`), with no spaces, at most 254 characters, unique ignoring case. Otherwise: "A login name must be an email address, e.g. pat@example.com." They can be changed by the admin; data never depends on them.
- **Names from before this rule** (such as `admin`) still log in, so nobody is locked out, and the users page marks each one "Not an email address" until the admin changes it to an email. Saving an Edit that leaves such a name as it is (e.g. changing only the note limit) is allowed; any new or changed name must be an email.
- **Display names:** 1 to 60 characters, any text.
- **Users aren't in the History,** and aren't in the save-files or backups (those hold one notebook each).
- **Generated passwords:** 16 characters from lowercase letters and digits, leaving out ones easily confused (`0`, `o`, `1`, `l`, `i`), shown in four groups of four with dashes, e.g. `kq7m-x4tp-9wfd-hr3c`. The dashes are part of the password. They're made with a cryptographically secure random generator, shown once, and only their hash is kept.
- **Passwords people choose:** at least 10 characters, at most 200.

### Logging in
- **The login page** has two boxes, "Email" (the login name) and "Password", and "Log in". The Email box is a text box with an email keyboard, not an email-only box, so names from before the rule can still be typed. Wrong email or password: "Incorrect email or password." A turned-off account: "This account is turned off." The browser's password manager can fill both in. Below "Log in", a "Forgot your password?" link goes to the forgotten-password page (see below), carrying over the email if one is typed.
  - **Changed (built):** the page is rearranged to lead with an emailed login link, and the password below it. See "Logging in with an emailed link" at the end of this file.
- **Rate limited** as now (10 attempts per 15 minutes from one address).
- **Sessions** are signed cookies that say who is logged in: the cookie holds `<user id>.<session version>.<login ms>.<expiry ms>.<signature>`. A request is accepted only if the signature is right, it hasn't expired, it's less than 180 days since the login, the user exists and isn't turned off, and the session version matches the user's. The user is then known for the rest of the request.
- **How long a session lasts:** it runs out after **15 days without being used** (the idle limit), and in any case **180 days after logging in** (the absolute limit), when the password must be typed again, however much the app is used. Logging in and changing your own password both start a new session (the password was just typed), so the absolute limit counts from then.
  - **Using the app extends it:** once the cookie is a day old, the next API request with it (any route, from any page) gets a fresh cookie, with the same login time and an expiry 15 days on, but never past 180 days from the login. A day's wait means the server isn't sending a new cookie with every request. Once the absolute limit is less than 15 days away a fresh cookie couldn't last any longer, so none is sent. The browser is told to keep each cookie until it runs out.
  - **The live connection** can't set a cookie, but the pages make ordinary requests often enough. A browser's tabs are found by their session (`<user id>.<session version>.<login ms>`), not by the cookie's exact value, so logging out or in again still closes the live connections the browser's other tabs opened with an older cookie of the same session.
  - **Cookies from before the limits** (`<user id>.<session version>.<expiry ms>.<signature>`) are taken as logged in 30 days before they run out, as they were made then. They're refreshed into the new form like any other, so nobody is logged out by the update.
  - **Tests** (`sessions.spec.ts`): the test-only `POST /api/test/session-cookie` with `{ issuedAt, loginAt? }` (ms; `loginAt` defaults to the current cookie's) gives the logged-in browser a cookie made at that time, kept by the browser for a year so the server is what refuses it. The tests check that a cookie under a day old isn't replaced, an older one is (keeping the login time), 15 days unused or 180 days since logging in is refused, the refresh stops at the absolute limit, and a logout still closes the other tabs' connections after a refresh.
- **Logging everyone out of one account** is done by raising its `sessionVersion`: resetting its password (by the admin, or by the person with an emailed link), turning it off, or the person changing their own password (the device they changed it on gets a fresh cookie, so it stays logged in; their other devices are logged out).
- **Cookies from before this change** have no user, so they're refused, and the admin logs in again once after the update.
- `GET /api/me` returns `{ id, loginName, displayName, admin }` for the logged-in user.

### Forgotten passwords (an emailed link)
- **Asking for the link:** `/forgot-password`, public (no login), a page of its own outside the app like the sign-up page (no notes, offline copy or service-worker state). Heading "Forgot your password?", with "Enter the email you log in with, and we'll send it a link to choose a new password."; one box, "Email" (filled in from the login page, if it carried one), and "Send the link".
  - **Checked in the page:** "Please enter your email address, e.g. pat@example.com."
  - **Sent:** `POST /api/password-reset` with `{ loginName }` answers 204 for any email, so the page can't be used to find out who has an account. (Something that isn't an email gets 400, with the page's own message.) The page then says "If <email> has an account, we've sent it a link to choose a new password. The link works for an hour." and "It can take a few minutes to arrive. If it doesn't, check your junk folder, or ask the admin to reset your password.", with "Go to the login page".
  - **Who is emailed:** only a user whose login name matches (ignoring case) and who isn't turned off. Nobody is emailed for an unknown email, a turned-off account, a request still waiting to be confirmed, or when email isn't set up (a name from before the email rule can't be asked for, as it isn't an email); the answer is the same 204 in every case. If Brevo refuses, it's logged on the server, and the answer is still 204.
  - **Sent after answering:** the email is sent once the 204 has gone, so how long the answer takes doesn't show whether there's an account.
  - **Limits:** 5 asks an hour from one address ("Too many requests from here. Please wait an hour and try again.", as for the sign-up page), and at most one email to each account every 5 minutes (more asks in that time are answered 204 but send nothing). The per-account times are kept in the server's memory, so a restart forgets them.
- **The email** (through Brevo, like the confirmation email), to their login email: subject "Choose a new nwsnotes password"; "Hello <name>," / "Someone (hopefully you) asked to reset the password for your nwsnotes account, <email>." / "Choose a new password: <link>" / "The link works once, for an hour. If you didn't ask for it, ignore this email: your password hasn't changed.", as plain text and HTML.
- **The link** is `https://<siteHost>/reset-password#<token>`, built from the configured site address (`siteHost`, `nwsnotes.com` in production) and never from the request's `Host`, since anyone can send the request and choose its `Host`. In development and the tests (no redirect to a site host), it uses the address the request came to, e.g. `http://localhost:<port>/`. The token is after the `#`, so the browser doesn't send it to the server when it loads the page, and it stays out of server logs and the `Referer` of anything the page loads.
- **The token** is `<user id>.<expiry ms>.<signature>`, like the session cookie: the signature is an HMAC-SHA256, with the session secret, of `password-reset.<user id>.<expiry ms>.<the user's current login name>.<the user's current passwordHash>`, in base64url. Nothing is stored for it, and:
  - it expires an hour after it's made;
  - it works only once, and an older link stops working when the password changes in any way (this link, Settings, the admin or `--reset-password`), because the password hash it was signed with is gone;
  - it also stops working when the login email changes (by the person or the admin), so a link sent to an old address can't be used afterwards;
  - the `password-reset.` start means a session cookie's signature can never pass as a token, or a token as a cookie.
- **Choosing the new password:** `/reset-password`, public, a page of its own outside the app. On opening, it takes the token from the address and removes it from the address bar (`history.replaceState`), so it isn't left in the browser's history, then checks it with `POST /api/password-reset/check` and `{ token }`, which returns `{ loginName }`.
  - **A good link:** heading "Choose a new password", with "For <email>."; boxes "New password" and "New password again", and "Change password". The email is also in a hidden username box for the browser's password manager, as on the Change password page.
  - **Checked in the page:** "The new password must be at least 10 characters." and "The new passwords don't match.", as on the Change password page. **On the server:** the same 10 to 200 characters as everywhere.
  - **Saved** with `POST /api/password-reset/confirm` and `{ token, newPassword }`: the token is checked again, the new password hashed and stored, and the `sessionVersion` raised, so every device logged in to the account is logged out (204). The device isn't logged in by it: the page goes to the login page, with the email filled in and "Password changed. Log in with your new password."
  - **A link that doesn't work** (expired, already used, changed or cut short, or for an account that has since been turned off or removed), whether on opening or on saving: "This link has expired or has already been used." with "Ask for a new link" (to `/forgot-password`) in place of the boxes. Both routes answer 400 with that message.
  - **Rate limited** like logging in (10 attempts per 15 minutes from one address), shared with the login page's count.
- **The "password changed" email** (through Brevo), to their login email, after a password is changed by an emailed link (above) or on the Change password page in Settings: subject "Your nwsnotes password was changed"; "Hello <name>," / "The password for your nwsnotes account, <email>, has just been changed, <how>." / "Your other devices have been logged out." / "If this wasn't you, choose a new password straight away at <forgot-password link>, and tell the admin.", as plain text and HTML. <how> is "using a link emailed to you" or "in Settings". The forgot-password link is built from `siteHost` like the reset link (`https://<siteHost>/forgot-password`).
  - **Not sent** when the admin resets the password on the users page or with `--reset-password` (the admin is passing on the new password themselves), when email isn't set up, or for a name from before the email rule.
  - **Sent after answering,** like the reset email, so the change never waits for it or fails because of it. If Brevo refuses, it's logged on the server; the password is changed all the same, and the pages don't mention the email.
- **The admin's reset stays** on the users page, and `--reset-password` on the VM, for anyone who can't be emailed.
- **Not available offline,** like the sign-up page: without the server, both pages show the usual "Couldn't reach the server" error.

### Asking for an account (the sign-up page)
- **The page:** `/signup`, public (no login), linked from the login page as "No account yet? Ask for one". It's a page of its own, outside the app: no notes, offline copy or service-worker state. Heading "Ask for an account", with "Once you've sent this, your account will be checked and confirmed before you can log in."; boxes "Email", "Your name" (the display name), "Password" and "Password again" (at least 10 characters), and "Ask for an account".
- **Checked in the page:** "Please enter your email address, e.g. pat@example.com.", "The password must be at least 10 characters.", "The passwords don't match.". **On the server:** the same rules as everywhere (login names are emails, display names 1 to 60 characters, passwords 10 to 200), and "There's already an account, or a request for one, with that email. Try logging in instead." for an email that's a user's or another waiting request's, ignoring case.
- **Sent:** "Thanks, <name>. Your request has been sent." and "You can log in with your email and password once your account has been confirmed.", with "Go to the login page".
- **Stored** in its own table, `account_requests` (`id`, `login_name` unique ignoring case, `data` with `displayName`, `passwordHash` and `requestedDateTime`), not as a user: a request has no notebook, backups or sessions until it's confirmed. `POST /api/account-requests` with `{ loginName, displayName, password }`.
- **Limits:** 5 requests an hour from one address ("Too many requests from here. Please wait an hour and try again."), and at most 20 waiting at once ("Too many accounts are waiting to be confirmed just now. Please try again in a few days.", 503), so the public page can't fill the database.
- **Logging in before it's confirmed,** with the right password: "Your account is waiting to be confirmed. You can log in once it has been." With a wrong password, or after it's declined: "Incorrect email or password." as usual.
- **Not emailed:** the email isn't checked by sending to it; the admin knows who they're confirming.

### Confirming requests (admins)
- **The warning icon:** while any requests are waiting, every admin's header shows Font Awesome's `triangle-exclamation`, in the error colour, just before the stylus-mode icon (on every page). It's a link to the users page, titled "1 account is waiting to be confirmed" / "<n> accounts are waiting to be confirmed", and blocked (like the cog) while editing a note or offline.
- **The count** comes with `GET /api/me`, as `accountsWaiting`, for admins only. A request made, confirmed or declined sends a live "data changed" to every admin's open pages, which then fetch `/api/me` again with the notes, so the icon comes and goes without a reload.
- **On the users page,** above the users, a "Waiting to be confirmed" section lists each request (oldest first): name, email, "Asked <when>", **Confirm** and **Decline**. It's shown only while there are some, and says the sign-up page's address, to share.
  - **Confirm** makes the user, as **Add user** does (an empty notebook, the default note limit), but with the password they chose, and removes the request, in one transaction. They appear in the list of users. `POST /api/users/requests/:id/confirm` returns `{ user, emailed }` (the new `UserSummary`, and whether the email below was sent).
  - **The confirmation email** (through Brevo, see "Emailing a tab" in [text-messages.md](text-messages.md)), to their login email: subject "Your nwsnotes account is ready"; "Hello <name>," / "Your nwsnotes account has been confirmed." / "Log in at <link> with this email address (<email>) and the password you chose.", as plain text and HTML. The link is the site's address as the admin is using it (`https://nwsnotes.com/` in production). The account is made even if the email can't be sent (email not set up, or Brevo refusing); the page then says "<name>'s account is confirmed, but they couldn't be emailed: tell them they can log in now." instead of "<name>'s account is confirmed. They've been emailed at <email> with the link to log in."
  - **Decline,** after "Decline <name>'s request? It will be removed, and they won't be told.", deletes it (`DELETE /api/users/requests/:id`). They can ask again.
  - `GET /api/users/requests` lists them. All of these are admin only, like the rest of `/api/users`.
- **Adding or renaming a user by hand** to an email that's waiting is refused: confirm or decline the request instead.

### Settings for every user
- **Account section** (at the bottom, as now): "Logged in as <display name> (<login name>)", and the buttons "Change name, initials or email", "Change password" and "Log out".
- **Change password** page (`/settings/password`): "Current password", "New password" and "New password again", and "Change password". Saved with `PUT /api/me/password` and `{ currentPassword, newPassword }`. Errors: "The current password isn't right.", "The new password must be at least 10 characters.", "The new passwords don't match." (checked in the page). On success it goes back to Settings with "Password changed. Your other devices have been logged out.", and they're emailed to say so (see the "password changed" email under Forgotten passwords).
- **Change name, initials or email:** opens the Account page; see "The Account page" below.
- Not available offline, like the rest of Settings.

### Initials
Every user has initials (as well as a name and an email), shown on the account button at the top right of the notes page (below).
- **The rule:** 1 to 3 characters, counted as they're seen (an accented letter or an emoji with a skin tone is one): letters, numbers or symbols, with no spaces or other invisible characters. Saved in capitals ("ab" is saved as "AB"). Otherwise: "Your initials must be 1 to 3 letters, numbers or symbols, with no spaces." (`validInitials` and `INITIALS_RULE` in `shared`).
- **To start with:** the first character of the login email, in capitals ("P" for pat@example.com), for accounts made by the admin, confirmed sign-up requests and the first admin. Accounts from before initials are given theirs the first time the server starts with this version. They're stored in the user's `data` (`initials`), so they don't change when the email does.
- **Who sees them:** anyone may; for now they're only shown to the person themselves. The users page doesn't show them.
- `GET /api/me` (and so `Me`) has `initials`. A copy of `Me` saved offline by an older version has none: the app shows the default from the email until it's reloaded (`initialsOf`).
- **Tests:** `account.spec.ts`; the rule in `shared/test/validation.test.ts`.

### The account button
- **Where:** at the right-hand end of the notes page's header strip, in place of the cog that used to open Settings, reaching the right-hand edge of the screen. The header's other icons (offline, accounts waiting, stylus mode) stay just left of it. Only on the notes page, as the cog was. Side by side, where there's no header strip, it's at the right-hand end of the rightmost column's header, after the "…" button (see [tabs.md](tabs.md)).
- **Looks:** the person's initials in a rounded rectangle (a 1.5px border in the icons' grey, 0.8rem bold text), in a target the header's height and at least as wide. Darker, on white, while hovered or open. Labelled "Account menu".
- **The menu:** clicking it opens a menu like the tab dropdowns', below it and lined up with its right edge, which closes on a choice, a click elsewhere, Escape or a resize. It has **Settings**, which opens the Settings page, and **Teams…**, which opens the Teams page (see [teams.md](teams.md)). Side by side, Settings finishes every open long editor first, as the "…" menu's items do; choosing it doesn't make the column Active.
- **Offline:** the whole button is greyed out ("Not available offline") and does nothing, as none of its menu works offline. An open menu closes when the connection drops.
- **While a note is being edited:** the button still opens its menu. With a title, Settings saves the note first, as the cog did. With no title (or while saving, or in multi-select) Settings is greyed out with "Finish or cancel the edit first".
- **Tests:** `notes.spec.ts`, `offline.spec.ts`, `side-by-side.spec.ts`, `account.spec.ts`; most other tests open Settings with `openSettings` in `e2e/tests/fixtures.ts`.

### The Account page
- **The page** (`/settings/account`, heading "Account"; `/settings/name` and `/settings/email`, the addresses of the pages it replaced, open it too) has "← Settings" in the header, and two parts:
  - **Name and initials:** boxes "Your name" (hint "Shown in Settings, and to anyone you share tags with.") and "Initials" (shown in capitals as typed; hint "Up to 3 letters, numbers or symbols, with no spaces. Shown on the button at the top right of your notes."), filled in with the current ones, and "Save".
  - **Email:** a heading "Email", then changing the login email as below.
- **Saving the name and initials:** checked in the page ("Please enter your name.", then the initials rule), then saved with `PUT /api/me/account` and `{ displayName?, initials? }` (only what changed; at least one; the same rules on the server, 400 otherwise), which returns the new `Me`. It goes back to Settings with "Name changed.", "Initials changed." or "Name and initials changed."; with nothing changed it just goes back, saving nothing. The person's other open pages, and those of everyone they share tags with, get a live "data changed", so the new name and initials show without a reload. No email is sent.
- **Changing the email:** "You log in with <email>.", boxes "New email" and "Current password", the hint "We'll email a link to the new address. Your email changes once you open it; until then, keep logging in with <email>.", and "Send the link".
  - **Checked in the page:** "Please enter your new email address, e.g. pat@example.com.". **On the server** (`POST /api/me/email` with `{ loginName, currentPassword }`): "The current password isn't right.", the usual email rule, "That's already your email.", and "There's already an account, or a request for one, with that email." for another user's or a waiting request's, ignoring case. Changing only the email's letter case is allowed.
  - **Why the current password:** without it, anyone using a device left logged in could move the account to their own address and then reset the password there.
  - **Sent:** the link email is sent before answering, so the page can say if it fails: "The email couldn't be sent just now. Please try again later." (502), or, where email isn't set up, "Email isn't set up, so your email can't be changed here. Ask the admin to change it." (503). On success it goes back to Settings with "We've sent a link to <new email>. Your email will change once you open it (it works for 24 hours). Until then, keep logging in with <email>." Nothing about the account has changed yet.
  - **Limit:** 5 asks an hour for each account ("Too many requests to change your email. Please wait an hour and try again."), which also limits guessing the password this way.
- **The link email** (through Brevo), to the new email: subject "Confirm your new nwsnotes email"; "Hello <name>," / "You asked to change the email you log in to nwsnotes with, from <email> to this address, <new email>." / "Confirm the new email: <link>" / "The link works once, for 24 hours. Until it's used, keep logging in with <email>. If you didn't ask for this, ignore this email: nothing has changed.", as plain text and HTML.
- **The link** is `https://<siteHost>/confirm-email#<token>`, built like the password-reset link (from `siteHost`, never the request's `Host`; in development and the tests, the address the request came to), with the token after the `#` for the same reasons.
- **The token** is `<user id>.<expiry ms>.<new email in base64url>.<signature>`: an HMAC-SHA256, with the session secret, of `email-change.<user id>.<expiry ms>.<new email>.<the user's current login name>.<the user's current passwordHash>`, in base64url. Nothing is stored for it, and:
  - it expires 24 hours after it's made;
  - it works only once (the login name it was signed with is gone once it's used), and stops working if the email or password changes in any other way first, or the account is turned off;
  - the `email-change.` start keeps it from passing as a session cookie or a password-reset link, or them as it.
- **Confirming:** `/confirm-email`, public (no login), a page of its own outside the app like the reset-password page. On opening it takes the token from the address and removes it from the address bar, then checks it with `POST /api/email-change/check` and `{ token }`, which returns `{ loginName, newLoginName }`.
  - **A good link:** heading "Confirm your new email", with "Change the email you log in with from <email> to <new email>?" and "Confirm". The change is made only when "Confirm" is pressed, never on opening, so an email app or link scanner that opens the link can't make it.
  - **Confirmed** with `POST /api/email-change/confirm` and `{ token }`: the token is checked again, and the new email again (in case someone has taken it since), then the login name changed. The page shows "Email changed" and "You now log in with <new email>. You're still logged in on your devices.", with "Go to nwsnotes". Sessions don't depend on the login name, so no device is logged out. The person's open pages get a live "data changed", so Settings shows the new email without a reload.
  - **A link that doesn't work:** "This link has expired or has already been used. Ask for a new one in Settings." Both routes answer 400 with that message.
  - **Rate limited** like logging in, shared with the login page's count.
- **The "email changed" email** (through Brevo), to the old email, once the change is made: subject "Your nwsnotes email was changed"; "Hello <name>," / "The email you log in to nwsnotes with has just been changed from this address, <email>, to <new email>." / "From now on, log in with <new email>." / "If this wasn't you, tell the admin straight away.", as plain text and HTML. It has no link: the old address can no longer be used to reset the password. Sent after answering and never waited for, like the "password changed" email; not sent for a name from before the email rule.
- **The admin's Edit on the users page** still changes anyone's login email straight away, with no emails, as before.

### The users page (admin only)
- **Where:** a "Users" section in Settings, shown only to the admin, just above Account, with a "Manage users" link to `/settings/users`.
- **The list:** every user, in id order: display name, login name, "Admin" or "Turned off" labels, when it was created, and when it last logged in ("Never" if not yet).
- **Recent changes:** each user's details also say how many changes they've made today and in the 6 days before, as their History lists them: "<n> changes in the last 7 days" ("1 change" for one). "Today" is the admin's: the page sends its midnight 6 days ago as `GET /api/users?changesSince=<ISO time>` (without it, the last 7 × 24 hours), and each `UserSummary` in that list has `recentChanges: { count, more }`. A History keeps only its newest 500 changes, so when it's full and its oldest is within those days, some have been dropped: `more`, shown as "500+ changes in the last 7 days". Editing a user keeps the count shown.
- **Add user:** display name and "Email (to log in with)", then "Add". The new password is then shown in a pop-up, "Send this password to <display name>. It won't be shown again.", with a "Copy" button and "Done". `POST /api/users` with `{ loginName, displayName }` returns `{ user, password }`.
- **For each user** (other than the admin's own row, which only has Edit):
  - **Edit:** change the display name or login email (`PUT /api/users/:id`).
  - **Reset password:** after "Reset <display name>'s password? They'll be logged out everywhere.", a new password is shown in the same pop-up as when adding (`POST /api/users/:id/reset-password` returns `{ password }`).
  - **Turn off / Turn on:** turning off asks first, "Turn off <display name>'s account? They'll be logged out everywhere and can't log in until it's turned on again." (`PUT /api/users/:id` with `{ disabled: true }`).
- **Confirmations by text:** Edit also has "Text back to confirm each text", and rows with it on show "Texts back" (see "Confirmations" in [text-messages.md](text-messages.md)).
- **The admin can't** turn their own account off or reset their own password here (they change it like anyone else).
- **Protected on the server:** all `/api/users` routes answer 403 for anyone but the admin.

### Separate notebooks
- **Everything that's now "the data" becomes per user:** notes, categories, tabs, the All tab's placement, the shared note order, the History, backups, and reminder devices.
- **Ids:** each notebook's tab ids start at 1 (category ids did too, until new ones came from a sequence, so a deleted category's id is never reused; see [tags.md](tags.md)). Note and tag ids are unique across all users, so they can be shared (see "Global note and tag ids" in [sharing.md](sharing.md)).
- **Database:**
  - `notes`, `categories` and `tabs` get a `user_id` column, and their primary keys become `(user_id, id)`.
  - `meta` gets `user_id`, and its key becomes `(user_id, name)`.
  - `changes` gets `user_id`. `change_items` belong to their change, so need nothing new.
  - Every query is limited to the logged-in user's rows.
- **Server memory:** one `NoteStore` per user, created and loaded from the database the first time that user's data is needed, and kept. Each keeps its own queue of changes, so one person's save never waits for another's.
- **The API doesn't change shape:** `GET /api/notes` and all the other data routes work as now, on the logged-in user's notebook.
- **Live updates:** each WebSocket connection belongs to the user whose cookie opened it. "Data changed" messages go only to that user's other connections. Turning off an account or raising its session version closes its connections.
- **Reminders:** each push subscription belongs to the user whose device registered it, and a user's reminders go only to their own devices. "Send test" reaches only that user's devices. The subscriptions file has a `userId` on each entry.
- **The test endpoints** (`/api/test/*`, test mode only) act on the logged-in user's notebook. `/api/test/reset` also removes every user but user 1 and puts user 1's password back to the test password.

### The first user
- **On the first start with a new database** (the `users` table is empty), user 1 is created, as the admin, with the login name from `adminLoginName` in the config (an email address; `setup-vm.sh you@example.com` writes it, and the app won't make user 1 without it), the display name `Admin` (changeable on the users page), and the `passwordHash` from the config. After that, the config's `passwordHash` is no longer used.
- **In development and the tests,** the admin's login name is `admin@example.com` and its password `dev`.
- **Moving the single-user data to user 1 (done, and since removed):** the first start of the version with users gave every existing row `user_id` 1, moved the backup files and push devices to user 1, and handed each device's offline copy to user 1. Production has made that move, so the code for it is gone.

### Backups, restore and daily jobs
- **Daily backup files** go to `backups/<user id>/notes-YYYY-MM-DD.json`, seven kept for each user.
- **"Download backup"** gives the logged-in user's own notebook, as now.
- **Restoring by hand:** `node server.cjs --restore <file> --user <login email>` (or `--team <team id>` for a team's, see [teams.md](teams.md)). Without either it refuses.
- **A forgotten admin password:** `node server.cjs --reset-password <login email>` (or `setup-vm.sh --new-password <login email>`) on the VM prints a new generated password for that user and logs them out everywhere. This works for any user.
- **The daily jobs** run once a day for all users: one keep-alive query, each user's backup, and pruning every user's history older than 30 days (each user's history is also kept to their newest 500 changes, as each change is saved).

### Offline copy on a device
- The offline copy and the outbox of waiting changes are kept under the user's id, so two people who use the same device never see each other's notes.
- **Logging out** clears that user's offline copy from the device. If changes are still waiting to be sent, it asks first: "<n> changes haven't been saved to the server yet. Log out anyway and lose them?"
- Device settings (stylus mode, columns, pen thickness, full-tag-list mode) stay per device, as now.

### Note limit
- **Each user has a maximum number of notes,** `noteLimit` in their `data` (1000 when missing), the admin included. It counts all their notes: archived, Bin, long notes and their child notes.
- **Adding a note at the limit is refused** by the server (`POST /api/notes`, 409): "You've reached your limit of <limit> notes. Empty the Bin to make room, or ask the admin for a higher limit." The page shows it like other save errors, keeping the typed title or writing. Editing, archiving and everything else carry on as normal. A note written offline that's refused when it's sent is dropped, and the sync notice names it as not saved, as for any refused change.
- **Restoring a backup** (`--restore`) and the test endpoints aren't limited.
- **What people see:** the limit only shows once they're within 20% of it (at least 80% of it used): the line at the top of Settings then reads "You have <n> of your <limit> notes, taking up <size>." Below that, it reads as before. `GET /api/me/stats` also returns `noteLimit`.
- **The admin sees and sets it:** each row on the users page reads "<n> of <limit> notes · <s> of <stylus limit> stylus notes · <size> · <history size> History", and **Edit** has a "Note limit" box (a whole number from 1 to 100,000), saved with `PUT /api/users/:id` and `{ noteLimit }`. It can be set below someone's current count: they keep their notes, but can't add more until they're under it. `UserSummary` gains `noteLimit`.

### Stylus-note limit
- **Each user can also have at most 5% of their note limit as stylus notes** (rounded down, and at least 1): 50 with the default 1000. It isn't set separately: the admin changes it by changing the note limit, and the Edit form says what it comes to ("5% of them can be stylus notes: <n> stylus notes.").
- **A stylus note** is a regular note with a handwritten title, or a long note with handwritten details (counted from when it's started, while its details are still empty). A long note's child notes count by their own titles. As with the note limit, archived and Bin notes count.
- **Adding a stylus note at the limit is refused** (`POST /api/notes`, 409): "You've reached your limit of <limit> stylus notes. Empty the Bin to make room, or ask the admin for a higher limit." So is converting a typed note to a long note with handwritten details (`PUT /api/notes/:id`, 409, the same message). Typed notes can still be added, and stylus notes already there can still be edited. It's shown like the note limit's refusal.
- **What people see:** once they've used at least 80% of it, the line at the top of Settings adds "You have <s> of your <limit> stylus notes." `GET /api/me/stats` and `UserSummary` also return `stylusNoteCount` and `stylusNoteLimit`.

### Category, tag and tab limits
- **Each user can have at most 20 categories** (the built-in Lifetime category doesn't count), **40 tags in each category**, and **40 tabs** (the built-in "All" tab doesn't count). These are fixed for everyone: the admin doesn't set them.
- **The server refuses more** (400, from the shared checks, so the page refuses them too before sending): "You can have at most 20 categories.", "A category can have at most 40 tags; this one has <n>.", and 'You can have at most 40 tabs, as well as "All".' Editing, renaming and reordering existing categories and tabs carry on as normal.
- **What people see:** once they're at the limit, Settings shows "You have the most categories you can (20). Delete one to add another." in place of **Add category**, and likewise for tabs in place of **Add tab**. On a category's page, once it has 40 tag rows, **Add tag** (and Enter in a tag box) gives way to "A category can have at most 40 tags."
- **Restoring a backup** (`--restore`) and the test endpoints aren't limited.

### Storage
- The free Supabase database holds 500 MB in all. Handwritten notes are the biggest items, so the users page also shows each user's number of notes. A limit per user isn't needed yet.
- **How much space notes take:** measured as the space the notes' rows take in the database, after its own compression (`sum(pg_column_size(data))` over the user's `notes` rows), since that's what counts towards the 500 MB. It includes every note (archived and Bin too). **The History's size** is measured the same way, over the "before" copies in the user's `change_items` (`sum(pg_column_size("before"))`), and shown alongside. Shown in bytes below 1 KB, otherwise in KB or MB (1024-based) to one decimal place, e.g. "2.4 MB".
- **Settings (everyone):** just under the "Settings" title, "You have <n> notes, taking up <size>, plus <history size> for their History." ("1 note" for one), from `GET /api/me/stats`, which returns `{ noteCount, noteBytes, historyBytes }` for the logged-in user. It shows "…" in place of the figures while loading, and nothing if it fails.
- **The users page:** each user's row shows their note count and sizes, e.g. "42 notes · 1.1 MB · 300.2 KB History" (`UserSummary` gains `noteBytes` and `historyBytes`). Above the list, a total for everyone, notes and History together: "All users: <n> notes, <size> with their History." Under it, the real size of the whole database, from `pg_database_size(current_database())` (every table, index and the database's own overhead, so more than the notes and History alone): "The whole database takes up <size> of its 500 MB, including indexes and its own overhead." It comes from `GET /api/users/database-size` (admin only, `{ bytes }`), fetched alongside the list; if that fails, the line is left out.

### Tests
- A new `users.spec.ts`:
  - The admin adds a user; the generated password is shown once and has the right form; the new user can log in and sees an empty notebook ("All" only, no categories).
  - Two users' notebooks are separate: notes, categories and tabs added by one never show for the other, through the pages or the API, and their ids both start at 1.
  - Live updates reach only the same user's other windows.
  - Changing your own password: the old one stops working, this window stays logged in, another window of the same user is logged out, and one "Your nwsnotes password was changed" email is sent, saying "in Settings". The admin's reset sends none.
  - Resetting a password and turning an account off log that user out; a turned-off account can't log in, with "This account is turned off."; turning it on again lets them log in.
  - A non-admin sees no Users section, and `/api/users` answers 403.
  - The login form refuses a wrong name or password.
  - Login names must be email addresses when adding or editing a user (in the page and the API); saving an unchanged name is allowed.
- A new `signup.spec.ts`: asking on the sign-up page (with its checks), logging in before it's confirmed; the warning icon appearing live and linking to the users page; confirming (they're emailed the login link, and log in with their own password to an empty notebook) and declining; non-admins seeing no icon or requests; a waiting email refused for Add user; the server's checks and the limit of 20 waiting.
- A new `account.spec.ts`:
  - Changing your name in Settings (with the page's and the server's checks).
  - Changing your email: the page's and the server's checks (wrong password, the current email, someone else's) send nothing; a good ask sends one link email to the new address, on the test server's address, and changes nothing yet; opening the link on another, logged-out device asks first, and the token is gone from the address bar; confirming changes it, the person's open Settings shows it live, the new email logs in and the old doesn't, and the old email gets "Your nwsnotes email was changed"; the link then works no more.
  - An email-change link stops working when the password changes; a password-reset link made before an email change stops working after it; a cut-short link doesn't work.
- A new `password-reset.spec.ts` (reading the sent emails from `/api/test/emails`, as `signup.spec.ts` does):
  - "Forgot your password?" carries the typed email over; asking sends one email, with the link on the test server's address; following it, choosing a new password (with the page's checks) and logging in with it works, and the old password doesn't.
  - Another window logged in to the same account is logged out by the reset, and a "Your nwsnotes password was changed" email is sent, saying "using a link emailed to you", with the forgot-password link on the test server's address.
  - The link works only once; an older link stops working once a newer one is used or the password is changed in Settings; an expired link (made with a past expiry by `POST /api/test/password-reset-token`, test mode only) and a cut-short one show "This link has expired or has already been used."
  - The token is gone from the address bar once the page has opened.
  - An unknown email, a turned-off account and a waiting request get the same page and 204, and no email is sent (checked with `/api/test/emails?to=<address>`, which test mode adds for any address).
  - A second ask within 5 minutes sends no second email; the sixth ask in an hour from one address is refused. (In test mode, asks are limited to 1000 an hour, as all the tests share one address, apart from those sending an `X-Test-Client` header, which are counted by it under the real limit of 5.)
- The existing tests log in as the admin (`admin@example.com` / `dev`).
- `database.spec.ts`: a database from before users (no `users` table and no `user_id` columns) is moved to user 1 on start, with its notes, history and order unchanged, and the old password still logs in.

## Logging in with an emailed link (built)

Anyone can log in by having a link emailed to them, instead of typing a password. Guests (see "Guests" in [teams.md](teams.md)) have no password, so this is their only way in. The login page treats everyone the same: a guest never needs to know they're a guest to log in.

Built for people with accounts. What this section says about guests comes with guests themselves (stage 2 of "Guests" in [teams.md](teams.md)).

### Requirements

#### The login page
- The same address (`/login`) and the same boxes, in a new order:
  - **Email** (as now), then **[Email me a login link]**.
  - "Or, if you have a password, enter it below."
  - **Password**, then **[Log in with password]**, then the "Forgot your password?" link.
  - "No account yet? Ask for one", as now.
- **Both ways share the Email box,** and both are in one form, so the browser's password manager still fills in the email and password.
- **Pressing Enter** in the Password box logs in with the password. In the Email box it sends a login link while the Password box is empty, and otherwise logs in with the password.
- **Checked in the page:** "Please enter your email address, e.g. pat@example.com." for either button with no email. **Log in with password** with no password: "Please enter your password."
- **Logging in with the password** works exactly as now, with the same messages.

#### After asking for a link
- The top part of the page changes to:
  - "If there's an account for pat@example.com, we've sent it a login link. It works once, for 15 minutes."
  - "Open the link on this device, or type the code from the email here."
  - A **Code** box (6 digits) and **[Log in]**.
  - "Send another link" and "Use a different email" (which puts the page back as it was, keeping the email).
  - "It can take a few minutes to arrive. If it doesn't, check your junk folder."
- The password part stays below, unchanged.
- **The page says the same for every email,** whether or not there's an account, so it can't be used to find out who has one, or who is a guest.

#### The email
Through Brevo, as plain text and HTML, to the login email:
- Subject: "Your nwsnotes login link"
- "Hello <name>,"
- "Log in to nwsnotes: <link>"
- "Or type this code on the login page: 482913"
- "The link and the code work once, for 15 minutes. If you didn't ask for this, ignore this email: nobody can log in without it."

#### Opening the link
- A page of its own, outside the app, like the reset-password page. It says "Log in to nwsnotes as pat@example.com?", with **[Log in]**.
- You're logged in only when **Log in** is pressed, never when the page opens, so an email app or link scanner that opens the link can't use it up.
- You're logged in on the device that opened the link, and taken to the app (a guest goes to the team they last viewed on that device, or else their first team, alphabetically).
- **A link that doesn't work** (run out, already used, replaced by a newer one, or for an account turned off since): "This link has expired or has already been used." with "Go to the login page".

#### Typing the code
- The code works only in the browser that asked for it. It's the same code as in the link, and works once, for the same 15 minutes.
- A wrong code: "That code isn't right." After 5 wrong codes the link and code stop working: "Too many wrong codes. Ask for a new login link."
- A run-out code: "That code has expired. Ask for a new login link."

#### Who gets a link
- A person whose login email matches (ignoring case), and who isn't turned off.
- A guest who is still in at least one team.
- **Nobody else is emailed:** an unknown email, a turned-off account, a guest in no team, a request still waiting to be confirmed, or a name from before the email rule. The page says the same as for an account.
- **Without email set up,** **Email me a login link** is refused: "Login links can't be sent just now. If you have a password, log in with it below." This says nothing about the email typed.
- **If Brevo refuses,** it's logged on the server, and the page still says the link was sent. It can't say otherwise without showing whether there's an account. (The same as for forgotten passwords.)

#### How long the login lasts
- The same rules as logging in with a password, for the kind of account: for a person, 15 days unused or 180 days since logging in; for a guest, 15 days unused or **30 days** since logging in (see "Guests" in [teams.md](teams.md)).
- A login link starts a new login, like typing the password. It doesn't change the password, or log out any other device.

### Agreed technical decisions

#### Asking
- `POST /api/login-link` with `{ loginName }` answers 204 for any email (400 for something that isn't an email; 503 without email set up, with the message above).
- **The ask:** for an account that gets a link, the server makes an ask: a random id, a 6-digit code (from a cryptographically secure generator, `000000` to `999999`), the user's id, an expiry 15 minutes on, and a count of wrong codes. Asks are kept in the server's memory, so a restart forgets them (asking again is the fix). A new ask for the same account replaces any earlier one, so only the newest link and code work.
- **The browser that asked** gets an HttpOnly, `SameSite=Strict` cookie (like the session cookie), `nwsnotes_login_ask`, lasting 15 minutes, holding a signed ask reference (`login-ask.<random>.<signature>`). It's set for every email, with a reference that matches no ask for an email that gets no link, so the answer looks the same either way.
- **Sent after answering,** like the password-reset email, so how long the answer takes doesn't show whether there's an account.
- **Limits:** 5 asks an hour from one address ("Too many requests from here. Please wait an hour and try again."), and at most 5 emails an hour to each account, and one a minute (more asks are answered 204 but send nothing). Kept in memory, like the password-reset limits. In test mode, the address limit is raised as for password resets, apart from requests with an `X-Test-Client` header.

#### The link
- `https://<siteHost>/login-link#<token>`, built from `siteHost` like the reset link (in development and the tests, the address the request came to), with the token after the `#` for the same reasons.
- **The token** is `<ask id>.<code>.<signature>`: an HMAC-SHA256, with the session secret, of `login-link.<ask id>.<code>.<user id>`, in base64url. The `login-link.` start keeps it from passing as any other token, or them as it.
- `POST /api/login-link/check` with `{ token }` returns `{ loginName }` while the ask is still waiting. `POST /api/login-link/use` with `{ token }` checks it again, ends the ask, sets the session cookie (a new login, as `POST /api/login` does, updating `lastLoginDateTime`), and returns `{ ok: true }` (the page then opens the app). Both answer 400 "This link has expired or has already been used." otherwise.

#### The code
- `POST /api/login-link/code` with `{ code }`, with the `nwsnotes_login_ask` cookie. The ask must match the cookie's reference and still be waiting. A wrong code adds to the ask's count, and the fifth wrong one ends the ask. A right one ends the ask, clears the cookie, and logs in as above.
- Errors (400): "That code isn't right.", "That code has expired. Ask for a new login link.", "Too many wrong codes. Ask for a new login link." A missing or unknown cookie answers "That code has expired. Ask for a new login link."
- The Code box has `autocomplete="one-time-code"` and a number keyboard.

#### Shared with other routes
- `/api/login-link/check`, `/use` and `/code` are rate limited like logging in, sharing the login page's count (10 attempts per 15 minutes from one address). With codes of 6 digits, that and the 5 wrong codes per ask keep guessing hopeless.
- A turned-off account, or a raised `sessionVersion` (a password reset, say), ends that account's waiting ask.

#### Tests
- A new `login-link.spec.ts`:
  - The rearranged login page: both buttons, Enter in each box, the page's checks, and logging in with a password still working.
  - Asking, then logging in by opening the link (checked with `/api/test/emails`), on the same browser and on a second browser context.
  - Logging in by typing the code, and the code not working in another browser context.
  - The link and code working only once, running out after 15 minutes (the test-only `POST /api/test/login-link-age` with `{ loginName, byMs }` makes the account's ask, and the times it was emailed, older), and being replaced by a newer ask.
  - Five wrong codes ending the ask.
  - No email, and the same page, for an unknown email, a turned-off account and a waiting request (and, with guests, a guest in no team).
  - The limits on asks.
- `login.spec.ts` checks the password part's own checks and Enter; `password-reset.spec.ts`, `signup.spec.ts`, `share-target.spec.ts` and `sessions.spec.ts` are re-run for the login page's new layout. The `logIn` helper in `fixtures.ts` presses **Log in with password**.
- **Help:** the Getting started page says how to log in with an emailed link.
