# Teams: notebooks shared by a group of people

## Requirements

A **Team account** is a notebook that belongs to a group of people rather than to one person. It has its own notes, categories, tabs, History and settings, exactly like a person's own (**Personal**) account. The difference is that nobody logs in to it: people who already have Personal accounts use it by switching to it.

### Who is in a team
- Each team has one or more **team admins** and any number of **members**. Both are people with Personal accounts.
- **Guests (planned):** a team can also have up to 20 **guests**, people without an nwsnotes account, invited by email. See "Guests" at the end of this file.
- "Team admin" is not the same as the site's **admin** (user 1, see [users.md](users.md)). Being a team admin gives no powers outside that team. In the code the team role is `teamAdmin`, never `admin`.
- **Anyone can create a team,** and becomes its first team admin. Each person can create at most **5** teams (teams can't be deleted, so this counts every team they've ever created). The site admin has no such cap.
- **Name and initials:** a team has a display name and initials, both required when it's created, with the same rules as a person's (a name of 1 to 60 characters; initials of 1 to 3 letters, numbers or symbols, saved in capitals). They don't have to be unique.
- **Limits:** a team has the usual limits of any account: the note limit (1000 unless the site admin changes it), the stylus-note limit, and the category, tag and tab limits.

### What team admins and members can do
- **Everyone in the team** can do everything with the team's notes that a person can do with their own: add, edit, set Lifetime (including Move to Bin), use multi-select, reorder, use the Undo button, and so on.
- **Only team admins** can open the team's Settings (categories, tabs, Lifetime settings and buttons such as Empty Bin, filters, History and going back in it, Download backup), change the team's name and initials, and change who is in the team.
- **Team admins can:**
  - add people by their exact login email, as a member or as a team admin. Only existing accounts can be added: "There's no nwsnotes account for that address." The person is added straight away; they can't turn it down;
  - remove anyone, including another team admin;
  - make a member a team admin, or a team admin a member.
- **Members can leave** a team themselves. A team admin can leave too, unless they're its last team admin.
- **A team always has at least one team admin:** removing, demoting or the leaving of the last one is refused: "A team must have at least one team admin." If the site admin turns off the account of a team's only team admin, the team is left without a working one until the site admin adds a new one (below).
- **Everyone in a team can see who is in it,** with their roles. Only team admins can change it.
- **Teams can't be deleted** for now.

### The site admin
- On the Teams page the site admin first sees only the teams they're in, like anyone else, plus a **Show all teams** button.
- After pressing it, the page lists every team on the site, and the site admin can act as a team admin for any of them: change its name and initials, open its Settings, and add, remove and change its members.
- **The site admin can't read a team's notes** unless they're in the team, just as they can't read anyone's Personal notes. To read them, they add themselves as a member, which everyone in the team can then see.
- The site admin can also set a team's note limit, from the team's row on the Teams page (with "Show all teams"), in the same way as on the users page.

### The account menu (the initials button)
- **In your Personal account** the menu is: **Settings**, **Teams…**, then a divider, then one item for each team you're in, by name, in alphabetical order. With no teams, the divider and the list are left out.
- **In a team** the menu is: **Personal**, **Settings** (your Personal Settings), **Teams…**, then a divider and the teams, with the current one ticked.
- Choosing a team switches the app to that team's notes, tabs and so on, opening on the tab it was last on in this browser (the "All" tab the first time). The initials button then shows the team's initials, looking just the same as a person's. **Personal** switches back.
- **Settings** in the menu always opens your own Personal Settings, including when you're looking at a team. Team admins reach a team's Settings from the Teams page.
- **Offline,** the whole button is greyed out, as now: you can't switch accounts while offline.
- **While a note is being edited,** switching follows the same rule as Settings: with a title, the note is saved first; otherwise the team items and Personal are greyed out with "Finish or cancel the edit first".

### The Teams page
- Opened by **Teams…** (address `/teams`, with "← Notes" in the header). Heading "Teams", then "A team has its own notes, which everyone in it can see and change. Its team admins can also change its name, initials, settings and who is in it."
- **The list** (labelled "Teams"): every team you're in, alphabetically: its initials (drawn like the account button), its name, your role ("Team admin" or "Member"), and **Open** (switches to the team, on the tab it was last on in this browser; not for a team the site admin isn't in). With none: "You're not in any teams yet."
- **Create team:** boxes "Team name" and "Initials" (hint "Up to 3 letters, numbers or symbols, with no spaces. Shown on the button at the top right while you look at the team's notes."), "You'll be its team admin, and can then add other people.", and **Create**. Checked in the page first ("Please enter the team's name.", then the initials rule). A sixth is refused by the server: "You've already created 5 teams, the most you can."
- **For each team you're a team admin of** (or every team, for the site admin after "Show all teams"):
  - **Edit name and initials:** the same two boxes, with Save and Cancel.
  - **Settings:** opens that team's Settings page ("Settings for <team>", at `/team/<id>/settings`). It has only the notebook's own sections: the note count, Lifetime (with its buttons and days), Filters, History, Backup, Categories and Tabs. Nothing kept on the device (Stylus mode, Columns, Zoom, Pen...), and nothing of the person's own (App version, Reminders, Text messages, Alexa, Google Calendar, Users, Server errors, Account). The site admin, not in the team, also gets no History, Backup or Lifetime buttons, which are about its notes. A member opening its address sees "Team admins only: Only the team's admins can open its settings."
  - **Who is in it:** each person's name and email, with a role choice ("Team admin" or "Member", saved as soon as it's changed) and **Remove** (not on your own row), after "Remove <name> from <team>? They'll no longer see its notes."
  - **Add someone by their email**, with "As" (Member or Team admin), the hint "They need an nwsnotes account already. They're added straight away, and emailed a link to the team's notes.", and **Add**. Checked in the page first: "Please enter their email address, e.g. pat@example.com."
- **For each team you're a member of:** who is in it, with their roles (read only).
- **Leave team,** for every team you're in, after "Leave <team>? You'll no longer see its notes." The last team admin is refused, under the team: "A team must have at least one team admin."
- **The site admin** also sees each team's note limit ("Note limit: 1,000"), and its edit form has a "Note limit" box. After **Show all teams**: "Showing every team. As the admin, you can manage any of them, but only read the notes of those you're in."; a team they're not in is marked "Not in it", and has no Leave team.
- **Live:** the list is loaded again whenever someone else changes a team (any live "data changed"), so a person leaving or being added shows without a reload.
- Not available offline, like Settings: "Teams aren't available offline. They'll be back once there's a connection."

### Addresses
- A team's pages have the team in their address: `/team/<team id>/` for its notes (with `?tab=` and `&note=` as for Personal notes), and `/team/<team id>/settings…` for its Settings pages. Personal addresses don't change, so existing bookmarks keep working.
- **Each browser tab shows the account its address names,** so one browser tab can show a team while another shows your Personal notes.
- **Opening the app with no team in the address** in a new browser tab (e.g. from the home screen icon) opens the account last viewed on this device, on its last tab. Within a browser tab, `/` is always the Personal notes, so choosing Personal, or Back to a Personal page, stays there.
- **A team you're not in** (or no longer in): the page says "You're not a member of this team.", with "Go to your Personal notes". If you're removed while viewing a team, the page switches to your Personal notes and says "You're no longer in <team>, so you're back in your Personal notes." If the team was only the last one viewed (not named in the address), the app just opens on the Personal notes.
- **Side by side** always shows one account: all its columns are the open account's tabs.

### Emails
Both are sent through Brevo, as plain text and HTML, after answering, and never waited for. Without email set up, nothing is sent and everything else still works.
- **Added to a team** (to the person added), subject "You've been added to the <team> team on nwsnotes":
  - "Hello <name>,"
  - "<adder's name> has added you to the team <team> on nwsnotes, as a <member | team admin>."
  - "A team has its own notes, which everyone in it can see and change. Open them here: <link to the team's All tab>"
  - "To switch between your own notes and the team's, use the button with your initials at the top right."
  - For a team admin only: "As a team admin, you can also change the team's name, initials, settings and members, on the Teams page."
- **Someone left** (to each of the team's team admins), subject "<name> has left the <team> team":
  - "Hello <admin's name>,"
  - "<name> (<email>) has left the team <team> on nwsnotes, and can no longer see its notes."
  - "You can add them again on the Teams page: <link to the Teams page>"
- No email is sent when someone is removed, or their role changes, for now.

### Other features in a team
- **Reminders:** team notes don't send reminders, for now. Nothing in the app says so: a team note's due date is shown and can be set as usual, it just sends no reminder. (Each is still recorded as reminded when it falls due, so turning reminders on later doesn't send a flood of old ones.) Waiting notes set to return when due still go back to Active.
- **Text messages and Alexa** always add to your Personal notes, whichever account you're viewing.
- **Google Calendar:** a team has no Calendar sync, for now. The team's Settings leave that section out.
- **Sharing:** a team can't share its tags, and nobody can share a tag with a team, for now. A team's category pages have no share buttons. Your own "Shared with me" isn't shown in a team.
- **Moving notes between accounts** (Personal and a team) isn't possible, for now.
- **The Conversation page** works on the account you're viewing.
- **Daily jobs** run for teams as for people: New notes becoming Active, the Bin being emptied, the History being pruned, and the daily backup.
- **Live updates:** a change anyone makes in a team shows straight away on the pages of everyone viewing that team, as a change to your own notes shows on your other devices.
- **Who made each change:** the team's History says who made each change, as " (by <name>)".
- **Two people editing the same long note:** works as it does for one person on two devices today: one editor holds the note, and the others are locked with a padlock until it's released. The padlock says who holds it: "Pat is editing this note."

### Offline
- Each account you've opened on a device (your Personal one and each team) keeps its own offline copy and its own outbox of changes waiting to be sent. Each copy is refreshed whenever you view that account online.
- When the connection comes back, every account's outbox is sent, not only the one on screen.
- Opening the app offline shows the account last viewed on the device.
- **Logging out** clears every account's offline copy from the device, asking first if any account still has changes waiting, with the total count.
- If you're removed from a team, its offline copy is cleared from your devices the next time they're online. Changes still waiting for it are refused by the server and named as not saved, like any refused change.

## Agreed technical decisions

### Words used here
- **Person:** a Personal account (someone who logs in).
- **Account:** any notebook owner: a person or a team. Everything in [data.md](data.md) that's "per user" is per account.
- **Acting person:** who is logged in and making the request. **Target account:** whose notebook the request reads or changes.

### Storage
- **A team is a row in `users`,** so its notebook, `user_id` columns, History, backups and daily jobs all work unchanged:
  - `login_name` is null (the `NOT NULL` is dropped; the unique index on `lower(login_name)` allows any number of nulls).
  - `data` has `kind: "team"` (missing means a person), `displayName`, `initials`, `createdDateTime`, `createdBy` (the person's id), and `noteLimit` when it's been set. It has no `passwordHash`, `sessionVersion`, `admin`, phone, Alexa or Google Calendar link, and it can't log in: every login, password-reset, email-change and sign-up path refuses a team row.
  - Teams get ids from the same numbering as people.
- **A new table, `team_members`:** `team_id`, `user_id` (together the key), `role` (`admin` or `member`) and `added_date_time`. Not in the History, backups or save-files. Kept in memory, loaded at start.
- **The cap of 5** counts the teams whose `createdBy` is that person.

### Which notebook a request is for
- The website sends the target account's id in an `X-Account` header on every data request. Without it, the target is the acting person's Personal notebook, so older pages, texts, Alexa and the Google Calendar sync are unchanged.
- **Every route is split into acting person and target account.** The code that today uses `userOf(res)` to mean both is changed so that each route asks for the one it means. The acting person is used for: who made a change (the History's " (by <name>)"), sharing, device and push subscriptions, and the Account page. The target account is used for everything about the notebook.
- **Membership is checked on every request** with `X-Account` set to a team: a person not in it gets 404 ("There's no such team, or you're not in it."), as for a note they can't see, so nobody can find out which teams exist. A header that isn't a number, or names another person, is answered the same. The routes that read the header are the notebook's (`/api/notes`, `/api/images`, `/api/categories`, `/api/tabs`, `/api/history`, the test routes that act on a notebook) and `/api/me/stats`, `/bin-days`, `/new-days` and `/recent-hours` (a team's own Lifetime settings, which answer with its `TeamSummary`). Every other route is the person's own, whatever the header says.
- **What members can't do** (403, "Only the team's admins can change this."): anything under `/api/categories`; `/api/tabs` apart from whiteboard placements, labels and rectangles (part of the notes page); the Lifetime buttons without `noteIds` (the Settings page's; with `noteIds`, from edit-order mode, members may); `GET /api/history` and going back; Download backup; `/api/me/stats` and the Lifetime settings. Undo (`POST /api/history/undo`) is the notes page's, so members may.
- **The site admin, when not in the team,** passes the team admins' checks, but nothing about its notes: `GET /api/notes` answers with the team's categories, tabs and settings but no notes, note order, whiteboard placements or labels (for its Settings); every other note, image, History and backup route answers 404.
- **Shared tags:** nothing is ever shared with a team, so its notes and categories have no "Shared with me", and the share routes answer 400 "Teams can't share tags yet." with a team's `X-Account`.

### API
- `GET /api/teams`: the teams the acting person is in (`TeamSummary[]`: id, name, initials, their role, the members with their names, emails and roles). With `?all=1`, every team (site admin only, 403 otherwise).
- `POST /api/teams` with `{ displayName, initials }`: creates a team with the acting person as its team admin, and returns its `TeamSummary`. 409 at the cap.
- `PUT /api/teams/:id` with `{ displayName?, initials?, noteLimit? }` (`noteLimit` for the site admin only).
- `POST /api/teams/:id/members` with `{ loginName, role }`: adds someone, and emails them. Refused for an unknown address, a team row, or someone already in the team ("<name> is already in this team.").
- `PUT /api/teams/:id/members/:userId` with `{ role }`, and `DELETE /api/teams/:id/members/:userId`: change a role, or remove someone. A person removing themselves is leaving (any member may), which emails the team admins.
- `GET /api/me` gains `teams: { id, displayName, initials, role }[]`, for the account menu.
- Changing a team's name, initials or members sends a live "data changed" to everyone in it (and to whoever was removed), so menus and pages update without a reload.

### Live updates
- Each WebSocket connection says which account it's showing (`/ws?id=…&account=<team id>`), and is checked like a request: a team the person isn't in (or the site admin's view of one they're not in) is refused. "Data changed" for an account goes to every connection of that person (whatever it shows: their name and teams show on all of them) and every connection showing that team, other than the one that made the change.
- Editor-lock messages (see `client/src/editorLock.ts`) are relayed to every connection showing the same account, not only the person's own (stage 3). The server adds the sender's person to each one it relays (`fromUser`, `fromName`), so when the page holding a note, or the one a page is waiting for, is someone else's, the locked editor names them: its padlock "Pat Smith is editing this note: tap to edit here", its line "Pat Smith is editing this note · updated 12 seconds ago", and while taking over "Waiting for Pat Smith to save…". The person's own other windows still say "another window".
- Being taken out of a team (or leaving) closes that person's connections showing it, with close code 4002 (`LIVE_LEFT_TEAM_CLOSE_CODE`). The page then reloads its data, gets 404 for the team, and switches to Personal.

### Offline copy and outbox
- The offline copy and the outbox in IndexedDB are kept under the account's id rather than the person's (`client/src/offline.ts`). Each account has its own temporary ids, and its outbox is sent with its own `X-Account`. The outbox lock is shared by every account, which only means one is changed at a time.
- **When the connection returns, every account's outbox is sent:** the one on screen first, then each other account opened on the device, in turn, under the same "one tab sends at a time" lock. Another account's changes are sent with its id in `X-Account` (`asAccount` in `client/src/api.ts`, which also sends any images they need to that account), and changing its outbox doesn't touch what the page shows. The notice afterwards counts them all, and names a change that couldn't be saved with its account: `"Fix the gate" (in Home)`.
- A page looks at the other accounts' outboxes once after it opens, and again whenever another browser tab says it queued changes for one of them, so a reload of the notes doesn't read them every time.
- The last account viewed on the device (`nwsnotes.account`), and every account opened on it (`nwsnotes.opened`), are kept in local storage, next to the saved `Me`. Logging out clears every opened account's copy and outbox, and its "<n> changes haven't been saved" question counts every opened account's waiting changes. Being found not to be in a team clears that team's.
- Each account's last tab in this browser is kept in local storage (`nwsnotes.lastTabs`), for switching back to it.

### Addresses in the app
- `Page` (`client/src/route.ts`) gains the team: `team?: number` on the pages of a notebook (notes, Settings, History, Conversation, a category's and a tab's page), read from and written to the `/team/<id>/` prefix. The others (Teams, Account, Password, Users, Server errors) are always the person's own, and keep the account shown in the background, so "← Notes" goes back to it.
- **Switching account opens the app afresh** (a full page load of the new address), as does Back or Forward to another account's page. So nothing of one account (what's shown, the outbox being sent, the selected tags, side by side, temporary tabs) can mix with another's, and every request carries the right `X-Account` from the start.
- `navigate` keeps the account shown unless told otherwise, and links (`pathFor`) do too, so opening a tab's link in a new browser tab opens the team's tab.
- `GET /api/me`'s `teams` also carry each team's `binDays`, `newDays` and `recentHours`, used in place of the person's while the team is shown.
- Download backup is a plain link, which can't send a header, so a `GET` may name the account as `?account=<id>` instead.
- **"Email tab"** (by text or Alexa) always works on the Personal notes, so its emails never link to a team.

### The site admin's users page
- Teams aren't listed on the users page, and aren't in its "All users" total; they're managed from the Teams page. The whole database's size, under it, includes them.

### Backups and restoring
- **Daily backups** go to `backups/<team id>/`, as for people.
- **Download backup** (team admins, from the team's Settings) gives the team's notebook.
- **Restoring by hand:** `node server.cjs --restore <file> --team <team id>`, as `--user` is for a person.

### Tests
- A new `teams-api.spec.ts`: creating teams (the cap, and not for the site admin); adding, changing and removing people, and the last-team-admin rule; that nobody outside a team can read or change anything in it through any route (404), that members get 403 on the team-admin routes, and that the site admin with "Show all teams" can manage a team but can't read its notes; that a team row can't log in or reset a password; the emails sent.
- A new `teams.spec.ts`: the Teams page; the account menu and switching; team addresses (including one for a team you're not in, and being removed while viewing it); live updates between two people viewing a team; the editor lock between two people, naming who has the note; the History page's " (by <name>)".
- `teams.spec.ts` also covers a change made offline in a team going to the team, a team's waiting change being counted by logging out from Personal, and it being sent by a page showing Personal.
- `account.spec.ts`, `side-by-side.spec.ts` and `settings.spec.ts` are re-run for the account menu's new items.

## Stages
Each stage is its own pull request, released on its own. This spec and the help pages are updated in the stage that builds each part.

1. **Server groundwork** (built), with nothing for people to see: team rows and `team_members`; the acting person and target account split, with `X-Account` and its membership checks on every route; the teams API; daily jobs, backups and `--restore --team` for teams; no reminders for team notes; texts and Alexa always Personal; no sharing for teams. Covered by `teams-api.spec.ts`.
2. **The Teams page** (built): **Teams…** in the account menu, creating a team, name and initials, adding, removing and changing people, leaving, both emails, and the site admin's "Show all teams". Switching to a team isn't possible yet.
3. **Switching accounts** (built): the teams and Personal in the account menu, the team's initials on the button, `/team/<id>/` addresses, the team's Settings for team admins, live updates to everyone viewing a team, and the offline copy and outbox kept per account. Teams become usable at the end of this stage.
4. **Offline for every account opened on the device** (built): each account's copy is kept (stage 3); every account's outbox is sent when the connection returns, not only the one on screen, and logging out's question counts every account's waiting changes.
5. **Who made each change, and two people editing a long note** (built): the History's " (by <name>)" for team changes (most of which exists already, from sharing), and the editor lock between different people, with "Pat is editing this note."
6. **Help pages** (built): a Teams page in `docs/teams.md` (after Sharing in the contents), and mentions of teams in the Getting started, Settings, History, Long notes and Offline pages.

## Guests (built)

A **guest** is someone without an nwsnotes account whom a team admin invites into a team by email. A guest can do everything with the team's notes that a member can. They have no notes of their own, and they can only log in by an emailed link (see "Logging in with an emailed link" in [users.md](users.md)).

### Requirements

#### What guests can do
- **Everything a member can do with the team's notes,** and nothing more: no Settings, not team admin, no changing who is in the team. There's no view-only guest, for now.
- **No notes of their own:** no Personal notebook, Personal Settings, tag sharing, text messages, Alexa, Google Calendar or reminders.
- **Several teams:** one person can be a guest in any number of teams, with the same email and name.
- **Up to 20 guests in each team.** Invites still waiting, or run out, count towards the 20. Members and team admins don't count, and there's no limit on them.
- **Any team admin can invite guests** (and the site admin, acting as a team admin after "Show all teams").

#### Inviting someone
- **The same box as now:** a team admin types the email in **Add someone by their email**, with "As" (Member or Team admin), and presses **Add**. Its hint becomes: "If they don't have an nwsnotes account, you can invite them as a guest. People with an account are added straight away, and emailed a link to the team's notes."
- **The email has an account:** added straight away, as now.
- **The email is already a guest's, in at least one other team:** added straight away as a guest, whatever "As" says. They're emailed a link to the team's notes (see "Emails to guests" below).
- **The email has no account,** or is a guest's in no team, **and "As" is Member:** the page asks first:
  > **Invite pat@example.com as a guest?**
  > They don't have an nwsnotes account. We'll email them a link to join Allotment. As a guest they can add, change and bin the team's notes, but can't open its Settings or have notes of their own.
  > **[Invite as guest]** **[Cancel]**

  **Invite as guest** emails the invite. The page then says "We've emailed pat@example.com an invite to join Allotment. It works for 7 days.", and the invite shows under Guests.
- **"As" is Team admin,** for an email with no account or a guest's: refused, "Only people with an nwsnotes account can be team admins."
- **Refused:**
  - the team already has 20 guests or waiting invites: "A team can have at most 20 guests.";
  - the email already has a waiting invite to this team: "pat@example.com has already been invited. You can send the invite again from the list of guests.";
  - email isn't working (not set up): "Guests can't be invited just now, because email isn't working.";
  - Brevo refuses the email: "The invite couldn't be emailed just now. Please try again later." Nothing is saved.
  - too many invites: "You've sent a lot of invites today. Please try again tomorrow." (see the limits in the technical decisions).
- **A request for an account that's still waiting** doesn't stop the invite. If the request is confirmed first, see "A guest becoming a full account" below.

#### Guests in the Teams page's list
"Who is in it" gets a **Guests** part, below the members, headed "Guests (3 of 20)", and left out while there are none. One row per guest or invite, the joined guests first (by name), then the invites (newest first):

| Row | Shows | Buttons (team admins only) |
|---|---|---|
| Invite waiting | pat@example.com, "Invited 2 days ago" | **Resend**, **Remove** |
| Invite ran out | pat@example.com, "Invite ran out" | **Resend**, **Remove** |
| Joined | Pat Smith, pat@example.com, "Guest" | **Remove** |

- **Members and guests** see the same list, without the buttons. Waiting and run-out invites are shown to team admins only.
- **Resend** emails a new link, which works for 7 days. The old link stops working. Allowed once an hour for each invite: "You can send this invite again in <n> minutes."
- **Remove** asks first:
  - for an invite: "Remove the invite to pat@example.com? Its link will stop working.", with **Remove invite**;
  - for a guest: "Remove Pat Smith from Allotment? They'll no longer see its notes."

  Removing a guest works as removing a member does today: their pages showing the team switch away straight away. If it was their last team, they're logged out of every device.
- **A guest has no role choice.** They can't be made a member or team admin; they need a full account first (below).

#### Emails to guests
Through Brevo, as plain text and HTML, sent as for other team emails.
- **The invite**, subject "Sam Jones has invited you to the Allotment team on nwsnotes":
  - "Hello,"
  - "Sam Jones (sam@example.com) has invited you to join the team Allotment on nwsnotes. A team has its own notes, which everyone in it can see and change."
  - "Join here: <link>"
  - "You don't need an nwsnotes account. The link works once, for 7 days. If you weren't expecting this, you can ignore it."
- **Added straight away** (already a guest in another team), subject "You've been added to the Allotment team on nwsnotes":
  - "Hello <name>,"
  - "<adder's name> has added you to the team Allotment on nwsnotes, as a guest."
  - "Open its notes here: <link to the team's All tab>"
  - "To switch between your teams, use the button at the top right."
- **Someone left** goes to the team admins when a guest leaves, as for a member.

#### Joining
- **The link** opens a page of its own, outside the app, like the sign-up page:
  - **Join Allotment**
  - "Sam Jones invited pat@example.com to see and change the Allotment team's notes on nwsnotes."
  - **Your name** (filled in if they've been a guest before), with the hint "Shown to the team, beside the changes you make."
  - **[Join]**
  - "By joining, you agree to the Terms and the Privacy policy.", linking to both help pages.
- **Checked in the page:** "Please enter your name." **On the server:** the usual 1 to 60 characters.
- **Join** makes them a guest of the team (a new guest, or the one who was a guest before), logs them in on this device for 30 days, and opens the team's All tab. Opening the page alone changes nothing, so an email app or link scanner can't use the link up.
- **Other waiting invites to the same email,** from other teams, are accepted at the same time, so they're in all those teams at once.
- **The email has had an account made since the invite** (a confirmed request): Join adds that account to the team as a member, and doesn't log in. The page says "You're now in Allotment. Log in with your nwsnotes account to see its notes.", with "Go to the login page".
- **A link that doesn't work** (run out, used already, sent again since, or the invite removed): "This invite isn't working any more. Ask whoever invited you to send a new one."

#### What a guest sees in the app
- **Always a team:** a guest's app shows one of their teams, the last viewed on the device, or else their first team alphabetically. `/` and any Personal address open that team. The initials button shows the team's initials, as for anyone in a team.
- **The account menu:** **Teams…**, **Your name…** and **Log out**, then a divider and their teams by name (the current one ticked), in the same order as a person's menu lists Settings and Teams… before their teams.
- **The Teams page:** the teams they're in, with their role as "Guest", **Open**, who is in each, and **Leave team**. No **Create team**, and its intro says "A team has its own notes, which everyone in it can see and change." only.
- **Your name…** opens a small page, "Your name", with the "Your name" box and **Save**. A guest can't change their email: to use another one, a team admin removes them and invites the new email.
- **Leaving:** **Leave team** asks "Leave Allotment? You'll no longer see its notes." Leaving their last team also logs them out of every device, and the login page says "You've left Allotment. You're not in any teams now, so you've been logged out."
- **Logging out** works as for anyone, clearing the offline copies from the device.
- **Offline:** a guest's teams are kept offline on their devices, as a member's are.

#### How long a guest stays logged in
- **30 days since logging in** at most, however much they use the app, and **15 days unused**, as for everyone. After either, they ask for a new login link.

#### A guest becoming a full account
- A guest can ask for an account on the sign-up page with their guest email. It's not refused as "There's already an account…".
- **When the site admin confirms it,** the guest becomes a full account: the same user, with the password they chose and an empty Personal notebook. In each team they were a guest of, they become a **member**. Their name becomes the one in the request. Their changes in each team's History stay theirs, under the name they had when they made them (the History keeps the name, as after anyone's rename). Their devices stay logged in, now with a person's limits (180 days since logging in).
- **Confirming a request whose email has waiting invites** (not yet joined) makes the new account a member of each of those teams. Invites that have run out don't, but every invite to the email is removed, since an account can't be invited as a guest.

#### The site admin
- **The users page** lists guests after the people, with a "Guest" label and "Guest in <teams>" in place of their note counts. A line under the "All users" total says "<n> guests, listed after everyone else." The site admin can **Turn off** and **Turn on** a guest, and **Edit** their name (only their name). There's no password to reset.
- **A turned-off guest** can't log in or join, and is logged out everywhere, as for anyone.

#### Other features
- **The History** names a guest's changes as " (by <name>)", as for a member.
- **The editor lock** names a guest holding a long note, as for a member.
- **Help pages:** the Teams help page explains guests. The Privacy page says a team's guests can see and change its notes, and that a guest's email and name are kept.

### Agreed technical decisions

#### Storage
- **A guest is a row in `users`,** with their email as `login_name`, and `data` with `kind: "guest"`, `displayName`, `initials` (from the email, as for a new person; not shown anywhere), `sessionVersion`, `createdDateTime`, `lastLoginDateTime` and `disabled`. Their `passwordHash` is empty, which no password matches. No phone, Alexa or Google Calendar link.
- **They have no notebook:** nothing is ever stored under a guest's id in `notes`, `categories`, `tabs`, `meta` or `changes`.
- **In a team,** a guest is a `team_members` row with `role` `guest` (the column is plain text, so nothing changes in the table). `TeamRole` in `shared` gains `"guest"`, and `TeamAccess` gains `"guest"`, allowed everything `"member"` is.
- **The row is kept** when a guest leaves or is removed from their last team, so their name still shows in the Histories. Being invited again reuses it.
- **Invites** are a new table, `guest_invites`: `id`, `team_id`, `login_name`, and `data` with `invitedBy` (the person's id), `invitedDateTime`, `sentDateTime` and `nonce` (random, replaced on each Resend). One waiting invite per team and email (ignoring case). Kept in memory, loaded at start, like `team_members`. Not in the History, backups or save-files. An invite has run out once its `sentDateTime` is 7 days old; run-out invites are kept until a team admin removes or resends them.

#### The invite link
- `https://<siteHost>/join#<token>`, built like the password-reset link, with the token after the `#`.
- **The token** is `<invite id>.<nonce>.<signature>`: an HMAC-SHA256, with the session secret, of `guest-invite.<invite id>.<nonce>.<team id>.<login name>`, in base64url. It works while the invite exists with that nonce and hasn't run out. Resend's new nonce stops the old link working, and joining removes the invite, so a link works only once.

#### API
- `POST /api/teams/:id/members` with an email with no account (or a guest's in no team) and role `member` answers 409, `{ error, guestInvite: true }`, so the page can ask before inviting. With role `admin`, it answers 400 "Only people with an nwsnotes account can be team admins.". For a guest already in another team, it adds them as a guest straight away (and emails them), whatever the role.
- `POST /api/teams/:id/guest-invites` with `{ loginName }`: checks as above, emails the invite **before answering** (so the page can say if it couldn't be sent), and saves it only if the email was sent. Returns the `TeamSummary`. 503 without email set up, 502 if Brevo refuses, 409 at 20 guests.
- `POST /api/teams/:id/guest-invites/:inviteId/resend` and `DELETE /api/teams/:id/guest-invites/:inviteId`: team admins (and the site admin) only.
- `PUT /api/teams/:id/members/:userId` for a guest answers 400 "A guest can't be given a role. They need an nwsnotes account first."
- `POST /api/guest-invite/check` with `{ token }` returns `{ teamName, inviterName, loginName, displayName? }`. `POST /api/guest-invite/join` with `{ token, displayName }` does the joining, sets the session cookie, and returns `{ joined: true, teamId }`; for an email that now has an account, it returns `{ member: true, teamId }` and sets no cookie. Both answer 400 with the "isn't working any more" message for a bad link, and are rate limited like logging in.
- `TeamSummary` gains `guests: { userId?, inviteId?, displayName?, loginName, state: "joined" | "invited" | "ranOut", sentDateTime? }[]` (the invites only for team admins and the site admin) and `guestLimit: 20`. Guests aren't in `members`.
- `GET /api/me` gains `guest: true` for a guest. A guest's `teams` have `role: "guest"`.
- `PUT /api/me/account` lets a guest change `displayName` only. Every other route that's a person's own (`/api/me/password`, `/api/me/email`, phones, Alexa, Google Calendar, push devices, sharing, `POST /api/teams`) answers 403 "Guests can't do this." for a guest. This is a list of what a guest may use (`guestsOnlyWhereAllowed` in `server/src/requestAccount.ts`: the notebook routes, `/api/teams`, logging out, `GET /api/me` and `PUT /api/me/account`), so a new route is refused to guests until it's added there.
- `PUT /api/users/:id` (the site admin) changes only a guest's `displayName` and `disabled`; anything else answers 400 "Only a guest's name can be changed."

#### Which notebook a guest's request is for
- A guest's request must name one of their teams in `X-Account` (or `?account=`). Without it, or naming anything else, a notebook route answers 403 "Guests have no notes of their own." A team they're not in answers 404, as for anyone.
- Texts and Alexa can't reach guests (they can't link phones or Alexa), so those paths need nothing new.

#### Logging in
- A guest can't log in with a password: `POST /api/login` with a guest's email answers "Incorrect email or password.", as for a wrong password.
- **The absolute limit** on a session depends on the kind of user: 30 days for a guest, 180 for a person. `readSessionToken` checks it against the user, and `refreshedSessionToken` never refreshes past it. The idle limit (15 days) is the same for both.
- **Ending a guest's sessions:** leaving or being removed from their last team raises their `sessionVersion`, as turning them off does. Their waiting login-link ask ends too.

#### Becoming a full account
- `POST /api/account-requests` allows an email that's a guest's (it still refuses a person's, a team's, or a waiting request's).
- **Confirming it** (`POST /api/users/requests/:id/confirm`) in one transaction: removes `kind` from the guest's row, sets `passwordHash` from the request (and `displayName` from it too), changes their `team_members` rows from `guest` to `member`, and removes the request. Their `sessionVersion` stays, so their devices stay logged in. A live "data changed" goes to them and to each team they're in.
- For an email with waiting invites but no guest, confirming makes the user as now, then adds them as a member to each invite's team, and removes the invites.

#### Limits
- 20 guests and waiting or run-out invites per team (`GUEST_LIMIT` in `shared`).
- Each person can send at most 20 invite emails a day (invites and Resends together, across all their teams), kept in memory. The site admin has no such limit.
- Resend once an hour for each invite.

#### Tests
- A new `guests-api.spec.ts`: inviting (409 then the invite; Team admin refused; the 20 limit; a duplicate invite; the daily limit. "No email set up" isn't tested: the tests' server always has its fake email); Resend replacing the link; removing an invite; joining, and the link then not working; joining accepting other teams' waiting invites; joining after an account was made for the email; a guest reading and changing the team's notes but getting 403 on team-admin routes, 403 on every Personal route, and 404 for other teams; a guest's password login refused; the 30-day and 15-day session limits (with `/api/test/session-cookie`); leaving or being removed from the last team logging them out; a guest already in one team added straight away to another; the upgrade on confirming their account request.
- A new `guests.spec.ts`: the Teams page's invite flow and Guests list, the join page, a guest's app (menu, Teams page, Your name, Leave team), the History's " (by <name>)" for a guest, and a guest logging in again by a login link.
- `teams.spec.ts`, `teams-api.spec.ts`, `signup.spec.ts` and `users.spec.ts` are re-run.

### Stages
Each stage is its own pull request, released on its own. This spec and the help pages are updated in the stage that builds each part.

1. **Logging in with an emailed link** (built), for everyone (see [users.md](users.md)): the rearranged login page, the email with its link and code, and the Getting started help page. Useful on its own, and needed for guests to log in again.
2. **Guests on the server** (built): the `guest` role and guest rows, `guest_invites`, the invite and join routes, the checks on every route, the 30-day session limit for guests, login links for guests (only while in a team), the emails. Covered by `guests-api.spec.ts`.
3. **Guests in the app** (built): the invite flow and the Guests list on the Teams page, the join page, and a guest's app (menu, Teams page, Your name, leaving). The users page's guests.
4. **A guest becoming a full account** (built): the sign-up page allowing a guest's email, and confirming turning them into a member.
5. **Help pages** (built): guests in `docs/teams.md` and `docs/privacy.md`.
