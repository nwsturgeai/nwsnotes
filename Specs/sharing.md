# Sharing tags with other users

## Requirements

A user (the **owner**) can share any of their own tags with other users (**recipients**). A recipient sees the owner's notes that have that tag, and can work on them as far as their permission allows. The notes stay in the owner's notebook.

### Sharing a tag
- The owner chooses who to share a tag with, and gives each recipient one of three permission levels: **read-only**, **edit**, or **edit-and-delete**.
- To choose a recipient, the owner picks from a list of users they're already linked with: everyone they've successfully shared a tag with, and everyone who has shared a tag with them. Anyone else is added by typing their exact email address. If there's no account for that address, the share is refused: "There's no nwsnotes account for that address."
- **Asking someone new first:** if the owner and the recipient aren't linked by sharing (neither has a share of the other's in use), a new share waits for the recipient to accept it. The recipient is emailed, asking if they're happy to see notes shared by the owner, with a link to a page (no login needed) with **Yes, accept** and **No, turn it down**. Until they answer, the share gives them nothing.
  - Accepting puts every share of that owner's waiting for them into use. Turning it down removes them all, and the owner is emailed that the recipient chose not to accept their sharing request.
  - When saving the share dialog emails someone to ask, the owner is then told so in a pop-up with just an **OK** button: "Pat will get an email that you want to share Shopping tagged notes with them. They will see the notes after they click the 'accept' link in the email." (one such paragraph for each person emailed).
  - A second tag shared with the same person while the first still waits isn't emailed about again: it's answered along with the first.
  - Once linked (either way round), new shares between the two take effect straight away. If all their shares end, they're no longer linked, and the next share asks again.
  - Without email (not set up in production), nobody is asked: shares take effect straight away.
- Otherwise, a share takes effect straight away.
- The owner can change a recipient's level, or stop sharing with them, at any time (a waiting share too). It takes effect straight away, including on the recipient's open pages.
- **Leaving a share:** a recipient can stop viewing a tag shared with them, from the "Shared with me" category's page (an exit button, `fa-right-from-bracket`, "Stop viewing Shopping (Pat)", beside each tag), after confirming. It ends that share straight away, and the owner is emailed that the recipient has stopped viewing their shared tag. Only the owner can share it with them again.
- If the owner renames the tag, the recipient sees the new name. If the owner deletes the tag, the shares of it end. If the owner removes the tag from a note, that note disappears for the recipient (but not the last shared tag of a note the recipient created: see "Moving your own notes into a shared tag" below).
- A recipient can't share the owner's tags onwards.

### Showing the owner what they've shared
- On the owner's notes, the pill of a tag they've shared shows one icon after the tag's name, for what the most generous of its shares allows: people (`fa-users`) if the shares are all read only; people with a pencil on their bottom right corner if anyone has edit; people with a trash can on their bottom right corner if anyone has edit-and-delete. The app draws the pencil and trash can itself (a longer pencil than `fa-pencil`; a trash can with its lid joined on and two slots), with a gap cut out of the people round them. Hovering says what it means, e.g. "Shared by you; someone can edit".
- **Tabs:** a tab that filters on a tag alone in its category hides that tag's pills, and so would hide these icons too. So a tab that filters on any of the owner's shared tags shows the same icons after its name (and count), for the most generous share among those tags. Top tabs and left tabs both show them. To make room, tabs are 20px wider than before at their narrowest: 75px, or 95px with tab counts on.
- **Settings:** the same icon shows after a shared tag's name in the categories' summary on the Settings page, and after its name box on its category's page (every tag row there keeps room for it, so the name boxes line up). Not in the tabs' "…" menu. While any share of the tag waits for someone to accept it, both places show an hourglass (`fa-hourglass-half`, "Shared by you; waiting for someone to accept") in place of the people icon. Elsewhere, the icon counts only shares in use. The share dialog marks a waiting person "Waiting for them to accept".
- **Tag pickers:** the icon also follows a shared tag's name in the dropdown lists of the filter row, the add area, a tab's page and the long editor; in the add area's pills (full tag list) and the selected notes' pills (edit-order mode); and in the tabs' list in Settings (the tags a tab filters on). Not on a closed dropdown's button. Inside a checkbox label or button it's hidden from screen readers (it still has its hover text), so the control's name stays the tag's name.
- Recipients don't see these icons. They change straight away when the owner changes a tag's sharing, on all the owner's devices.

### What each level allows
No level lets a recipient change the owner's tags on the owner's notes, apart from the Lifetime changes listed here. At any level, a recipient can put their own tags on them, which only they see (see "Recipients' own tags on shared notes" below).
- **Read-only:** see the notes. No note buttons.
- **Edit:** also edit the notes (title and details), and Waiting, Archive and Reinstate. Also create new notes with the tag (below).
- **Edit-and-delete:** also Move to Bin.
- **Nobody but the owner** can empty the owner's Bin (the only permanent delete), or set or change a due date.

A note's Lifetime is shared: if a recipient archives one of the owner's notes, it's archived for the owner and every other recipient too.

### "Shared with me"
- A user who has had any tags shared with them gains a new category, **"Shared with me"**, holding every tag shared with them, from every owner. It's multi-select, as one note can have several tags shared with the same person.
- Each tag in it always shows its owner's display name, cut to its first 10 characters followed by "…" when it's longer, e.g. "Shopping (Pat)" or "Shopping (Christophe…)": on the pills under a note, in the dropdowns and full-tag-list pills, in Settings (the categories' and tabs' lists, and the category page), and in messages that name it (e.g. ""Shopping (Pat)" is shared with you to read only, so you can't add notes to it."). Hovering a pill under a note shows its category, "Shared with me", as for the user's own tags.
- The recipient sets their own order of the tags in "Shared with me" and their own colour (hue) for each. These change only how the notes look to them, never to the owner. As now, a note takes its colour from its first tag with a hue, in the recipient's order.
- The recipient can't add tags to "Shared with me", rename or delete them, or add their own tags to the category.
- Tabs and additional tab filters can use "Shared with me" tags, alongside the recipient's own categories and Lifetime.

### What a recipient sees on a shared note
- The note itself, in full, so anything the owner tags with a shared tag is visible to that recipient.
- Only the tags of that note that are shared with them, and its Lifetime. The owner's other tags are hidden.
- **Long notes:** a child note is shared only if it has a tag shared with the recipient itself. Sharing the parent doesn't share its children.
- **Parents stay in one notebook:** a parent note can only ever have child notes owned by the same user as the parent. So a recipient can't put their own notes inside the owner's long notes, nor the owner's notes inside theirs; with edit permission they can put the owner's notes inside the owner's long notes shared with them.

### Note order
- The owner's order of their notes doesn't change when a recipient reorders.
- A recipient has their own order, covering their own notes and the owner's notes they can see, and can reorder both in the usual way. It never changes the owner's order.

### Creating notes with a shared tag (edit and edit-and-delete)
- A recipient with edit permission can add a note on a tab that filters on that shared tag. The note is created in the **owner's** notebook, with the shared tag(s) and Lifetime New, and counts towards the owner's limits.
- If the tab filters on several shared tags, the recipient must choose at least one of them, so the new note shows on this tab, the same as adding into a tab with several filter options today. They can only choose shared tags they have edit permission for, from the same owner.
- A note created with a shared tag can also be given the recipient's own tags: they stay the recipient's (see "Recipients' own tags on shared notes" below).
- A recipient can't add a shared tag to one of their own existing notes, except to move it into the owner's notebook (see "Moving your own notes into a shared tag" below).
- **Limits:** the owner's note limit and stylus-note limit apply. When one is reached, the recipient is told, e.g. "Pat's notebook is full, so this note can't be added." (not the owner's "Empty the Bin…" message).
- **Resetting New:** for a recipient, clicking the New pill resets New only on the notes they can change (their own, and the owner's notes shared with them at edit level or above). On a note shared read-only, the New pill does nothing.

### Multi-select (selecting notes in edit-order mode)
- In edit-order mode, the owner's shared notes can be selected, at any level: bulk tag changes give them only the recipient's own tags.
- "Shared with me" pills aren't offered for selected notes.
- The bulk Lifetime buttons in edit-order mode follow the recipient's level. "Waiting → Archive (N)" includes the owner's notes shared with them at edit level or above. "Archived → Bin (N)" includes them only at edit-and-delete. Notes they can't change are skipped and aren't counted in N.

### Other features
- **History:** a recipient's changes to the owner's notes are recorded in the owner's History, marked with who made them ("by Sam"), and the owner can go back past them as usual. The recipient gets no History of their own for the owner's notes.
- **Editing at the same time:** if two people edit the same note, the last save wins, as now. No warning for now.
- **Offline:** shared notes are in the recipient's offline copy, and can be changed offline as their level allows. Changes are checked when they reach the server: a change their level no longer allows, or a new note over the owner's limit, is refused like any other refused change.
- **Due dates and reminders:** only the owner can set or change a note's due date, and reminders go only to the owner's devices.
- **Text messages:** a recipient can add notes by text message into their tabs that use shared tags, under the same rules as adding in the app. If the tab filters on several shared tags (so the recipient would have to choose one), the text is refused, with a text back saying so. "Email tab" includes the shared notes on that tab.
- **Backups:** shared notes are only in the owner's backups. A recipient's "Download backup" leaves them out.

## Agreed technical decisions

### Global note and tag ids (built and released first)
Before sharing is built, note ids and tag ids become unique across all users. It's released on its own, ahead of sharing. **Done.**
- **No data moves:** only the admin has notes and tags in production, so existing ids stay as they are. On its first start, the new version checks that no note id and no tag id is used by more than one user, in their current data or their History, and refuses to start if one is. Once passed, the check is recorded (a `globalIdsChecked` row in `meta`, with `user_id` 0) and isn't run again. The tests' server only reports a clash, since its reset removes every other user anyway.
- **Category ids** come from a third sequence, `category_ids`, added later so a deleted category's id is never reused (see "Deleting a category" in [tags.md](tags.md)). It's moved past every category id in use, and in the History, in the same way.
- **On every start,** both sequences are moved past every id in use: in the notes and categories, in the History's copies, and in older notebooks' `lastNoteId`, which covers notes deleted since. They're never moved back.
- **Ids are never reused:** new note ids and tag ids come from two database sequences, one for notes and one for tags, shared by all users. A sequence hands each number out once, even when two people add at the same moment. Each sequence starts above the highest id already in use.
  - This replaces the per-user `lastNoteId`, and the current way of choosing a new tag's id (the highest tag id in use + 1, in `server/src/store.ts`), which reuses a deleted tag's id. With sharing, a reused tag id could point a share, a recipient's colour or an old History copy at a different tag.
  - A user's note ids will have gaps where other people's notes took numbers. Nothing depends on ids being consecutive: the order comes from `noteOrder`, then creation time.
- **Tab ids stay per user, and so did category ids** until deleting categories came in (since then, new ones come from a sequence; see [tags.md](tags.md)). "Shared with me" is a built-in category with the fixed id `-2` (Lifetime is `-1`).
- **Restoring a backup** (`--restore <file> --user <email>`) is refused if any of the file's note or tag ids belong to another user. After a restore, both sequences move past the highest id restored. A backup file's `lastNoteId` is ignored, and downloaded backups no longer need it.
- **Tests:** tests stop assuming particular ids (for example, a new account's first note being id 1). `POST /api/test/reset` also resets both sequences.

### Shares (built)
- **Stored** in a `shares` table: `tag_id`, `recipient_id` (together the key), `owner_id`, `permission` (`read`, `edit` or `delete`), the recipient's own `position` and `hue` for the tag, and `pending` (waiting for the recipient to accept: such a share is left out of everything the recipient sees, of `sharedOut` and of live updates). Shares aren't in the History, the backups or the save-files. The server keeps them in memory, loaded the first time they're needed (`server/src/sharing.ts`).
- **API:**
  - `GET /api/tags/:id/shares`: who one of your tags is shared with (`TagShare[]`: user id, display name, login email, permission). 404 for a tag that isn't yours.
  - `PUT /api/tags/:id/shares` with `{ shares: [{ loginName, permission }] }`: replaces the whole list. Refused (400) for an address with no account ("There's no nwsnotes account for <address>."), your own account, or anyone listed twice. A new recipient's tag goes at the end of their "Shared with me".
  - `GET /api/shares/people`: the people for the share dialog's list (`SharePerson[]`).
  - `PUT /api/shared-tags` with `{ tags: [{ id, hue? }] }`: the recipient's order and colours for every tag shared with them, once each.
  - `DELETE /api/shared-tags/:id`: the recipient stops viewing a tag shared with them (404 for any other tag). Emails the owner, and reloads both users' pages.
- **Asking someone new** (`server/src/shareInvite.ts`): `PUT /api/tags/:id/shares` saves a share with someone not linked with the owner as `pending`, and `TagShare` has `pending: true`; in the PUT's answer, those this save emailed also have `asked: true`, for the share dialog's pop-up. If no other share of the owner's was already waiting for them, they're emailed a link to `/share-invite#<token>`, the token being "<owner id>.<recipient id>.<signature>", signed with the session secret over "share-invite.<owner id>.<recipient id>.<the recipient's login name>". Nothing else is stored: the link works only while a share of the owner's waits for the recipient. The page's public routes (rate-limited with the login page's limit) are `POST /api/share-invite/check` (the owner's name and email, and the waiting tags' names: `ShareInviteLink`), `/accept` and `/decline`, each with `{ token }`; a link that doesn't work, or has nothing waiting, is 400 "This sharing request has already been answered, or is no longer waiting." Nothing happens on opening the page, only on pressing a button.
- **People:** `GET /api/shares/people` lists everyone the user has shared with (waiting or not), and everyone whose share they've accepted.
- **Deleted tags:** after a category is saved or deleted, or the owner goes back in the History, shares of the owner's tags that no longer exist are removed.

### What the owner's app is told
- `GET /api/notes`, and the categories sent back after adding, saving or reordering categories, mark each of the owner's shared tags with `sharedOut`: the highest permission of its shares in use, and `sharePending: true` while any of its shares waits to be accepted (neither is stored). Saving the share dialog (`PUT /api/tags/:id/shares`) tells all the owner's pages to reload, the one that saved included.

### A recipient's view
- `GET /api/notes` returns the recipient's own notebook plus, for each owner, the owner's notes with a tag shared with them. Each such note has `tagIds` holding only its shared tags and its Lifetime, and `shared: { ownerId, ownerName, permission }`, its permission being the highest of its shared tags'. `reminderSentFor` is left out.
- "Shared with me" is a category with id `-2` and `shared: true`, multi-select, sent after the user's own categories and before Lifetime, only when something is shared with them. Its tags carry `ownerName`, `ownerId`, `permission`, and the recipient's own `hue` (never the owner's).
- The recipient's tabs can filter on it. A filter on a tag no longer shared with them is left out of the tabs sent (a filter left with no tags is dropped), and comes back if the tag is shared again.
- The recipient's note order (`PUT /api/notes/order`) keeps their own notes' ids and those of the shared notes they can see.

### Changes a recipient makes
- Every note route finds the note among the user's own, then among the notes shared with them. Anything else is 404. Too low a permission is 403: "Pat has shared this note with you to read only." or "Only Pat can move their notes to the bin."
- **Editing** (`PUT /api/notes/:id`) the title or details needs edit. The shared tags sent must be the ones the recipient sees, and the due date the note's own, or it's refused (400, "You can't change the tags of Pat's notes." / "Only Pat can change the due dates of their notes."). The owner's note keeps all its tags, including those the recipient can't see. The recipient's own tags sent are saved in their notebook (below).
- **Lifetime:** Waiting, Archive and Reinstate need edit; Bin needs edit and delete.
- **Adding** (`POST /api/notes`) with any shared tag goes to the owner's notebook. Any of the user's own tags go on it in their notebook (below). It's refused if it has shared tags from two owners, has a tag shared read-only (403), or has a due date. A child note of a shared long note must have one of its owner's shared tags. The owner's note and stylus-note limits apply: "Pat's notebook is full, so this note can't be added."
- **Deleting** a shared note (`DELETE /api/notes/:id`) is only for cancelling a new long note: it needs edit, and the note's details must still be empty.
- **Bulk changes:** multi-select (`PUT /api/notes/bulk-tags`) gives shared notes only the user's own tags, and refuses a parent for them. Reset New covers the user's own New notes and the shared ones they may edit. With `noteIds`, Waiting → Archive includes shared notes they may edit, and Archived → Bin those they may also delete. Without `noteIds` (Settings), Archived to Bin is only the user's own notes, as is Empty Bin.
- **"By <name>" in the History:** each request runs as its user (Node's `AsyncLocalStorage`, `server/src/context.ts`). A change saved in someone else's notebook adds " (by <display name>)" to its History summary. A long note's autosaves only join the previous change if the same person made it.
- **Texts:** a texted note on a tab with one shared tag goes to its owner's notebook, under the same rules. A tab with several shared tags is refused with a text back. "Email tab" uses the recipient's view.

### The app
- **Settings:** "Shared with me" is listed with the built-in categories (it can't be moved). Its page (`/settings/categories/-2`) shows its tags as "Shopping (Pat)" with their colour boxes, grips and arrows, but no name boxes, delete buttons or Add tag; Save sends `PUT /api/shared-tags`. Each tag has a "Stop viewing" button, which (after a confirmation dialog) sends `DELETE /api/shared-tags/:id` straight away, keeping the other rows' unsaved changes; with no tags left, it goes back to Settings.
- **A category's page:** each saved tag has a share button (`fa-share-nodes`, "Share <tag>"), greyed out until the tag is saved. It opens the share dialog: the people it's shared with, each with a Read-only / Edit / Edit and delete choice and a remove button (`fa-xmark`); then a list of linked people not yet in it, with "Someone else…" for typing an email address, and **Add**. **Save** sends the whole list.
- **Labels:** everywhere a shared tag is shown, it's "Shopping (Pat)", the owner's display name cut to 10 characters and "…" (`tagLabel`).
- **Notes shared with you:** read-only notes have no buttons: an eye (`fa-eye`, "Shared by Pat, to read only") in their place. Edit adds Edit, Waiting/Reinstate and Archive. Edit and delete also adds Move to bin. Edit-order mode's Move to top / Move to bottom work on every note.
- **Editing one:** the "Shared with me" dropdown (or pills) is greyed out, in the long editor too; the user's own categories work. There's no due-date button.
- **New notes:** the app checks a note with shared tags before sending it, with the server's messages.
- **Selecting notes (edit-order mode):** shared notes can be selected (All selects them too), and get only your own tags; "Shared with me" pills aren't offered, and the Parent pill is greyed out while a shared note is selected.
- **Settings' Lifetime counts:** Reset New counts your own New notes and the shared ones you may edit. Archived to Bin and Empty Bin count only your own.

### Live updates
- Any change saved in a notebook tells the pages of everyone it's shared with, and of its owner when someone else made it (the page that made it isn't told, as for any change).
- Changing a tag's shares tells the people added, changed or removed. Ending shares of deleted tags tells those recipients.

### Access checks
- With global ids, a request can name another user's note. Every route that takes a note id checks that the note is the logged-in user's own, or is shared with them at a level that allows the action. Anything else is answered as if the note didn't exist (404), so nobody can find out which ids exist.
- Tests cover every note route at each level (none, read-only, edit, edit-and-delete), including trying other users' ids directly.


## Recipients' own tags on shared notes (built)

A recipient can put their **own** tags on the owner's notes shared with them, to file them in their own tabs. These tags are the recipient's alone: the owner and other recipients never see them, and the owner's note doesn't change. The owner's shared tags, the owner's other tags and the due date stay the owner's to change, as now.

### Requirements
- **Any level, read-only included:** adding or removing their own tags changes nothing of the owner's, so read-only is enough, as for placing a shared note on a whiteboard.
- **Only the recipient's own categories:** a shared note's "Shared with me" tags still can't be added or removed by the recipient, and Lifetime stays shared (its changes still follow the permission levels above). The recipient's single-select categories allow one tag on a shared note, as on their own notes.
- **Showing them:** the pills under a shared note show the recipient's own tags and its shared tags in the usual category order (the recipient's own categories, then "Shared with me"), then its Lifetime. A note takes its colour from its first tag with a hue in the recipient's order, own tags included. Tabs, the filter row, search by tag, tab counts, sort by category and the tab email all use them, as for the recipient's own notes.
- **Where they can be changed:**
  - **Editing** a shared note (edit level and above): the recipient's own categories' dropdowns (or pills) work; "Shared with me" stays greyed out. The same in the long editor's tags.
  - **Read-only notes** keep no Edit button. Their own tags change by multi-select and by dragging onto a tab.
  - **Multi-select:** shared notes can be selected, at any level. Bulk tag changes apply the recipient's own tags to them; "Shared with me" pills still aren't offered. They can't be given a parent: the Parent pill is greyed out while one is selected, and the server refuses it ("Only Pat can move their notes into or out of long notes.").
  - **Dragging onto a tab** (edit-order mode, or into another side-by-side column): a shared note takes the tab's tags from the recipient's own categories, and keeps its parent. A tab that also filters on a shared tag the note doesn't have, crosses one it has, or would change its Lifetime is refused: "You can't change the tags of Pat's notes." The shared tags of the tab it came from stay on it.
  - **Adding a note** with a shared tag may now also give it the recipient's own tags (on a tab that filters on both, or chosen in the add area). The note goes to the owner's notebook with the shared tags; the recipient's own tags go on it in their own notebook.
  - **Text messages, Alexa and voice "Add note"** on a tab with one shared tag give the new note the tab's own tags too, as above. Voice "Set tag" works for the recipient's own tags on a shared note, at any level; "Tags shared with you can't be set by voice" stays for "Shared with me" tags.
- **History and Undo:** a change to the recipient's own tags on a shared note is in the **recipient's** History (e.g. 'Changed your tags on Pat\'s note "Buy milk"', or 'Changed your tags on 3 notes shared with you' from multi-select), not the owner's, and Undo on the notes page offers it. Adding a note with shared and own tags makes one change in each notebook, as Reset New already can.
- **When a note stops being shared** (the tag is unshared, taken off the note, or the recipient stops viewing it), the recipient's own tags on it are kept, out of sight, and come back if it's shared with them again. Once the note no longer exists anywhere (the owner emptied it from their Bin, say), they're removed by the daily jobs.
- **Deleting one of the recipient's tags** (or its category) takes it off shared notes too, as off their own.
- **Not for:** Google Calendar (shared notes are synced only with their owner's calendar, as now), the owner's backups, and other recipients' views.

### Agreed technical decisions
- **Stored in the recipient's notebook,** never on the owner's note: a new part of the snapshot, `sharedNoteTags: { noteId, tagIds, tagsChangedDateTime }[]`, saved in a new table `nwsnotes.shared_note_tags (user_id, note_id, data jsonb, PRIMARY KEY (user_id, note_id))`, like notes. `tagIds` holds only the recipient's own tag ids: no shared tags, no Lifetime. A row with no tags is deleted.
  - Why not on the owner's note: its tag ids would point into another user's categories (breaking category and single-select checks), show in the owner's History and save-files, need hiding from the owner and every other recipient, and make every tag change an edit of the owner's note, with its "changed elsewhere" checks.
- **Checked** against the recipient's categories with `validateTagIds`, as for their own notes (`NoteStore.checkSharedNoteTags` and `changeSharedNoteTags`). The shared helpers `splitSharedNoteTags` and `sharedTagIdsOf` (`shared/src/sharing.ts`), `bulkTagsProblem` and `withBulkTags` (`shared/src/tags.ts`) and `tagsForSharedNoteTabMove` (`shared/src/tabs.ts`, all unit tested in `notes.test.ts`) are used by the server and the app.
- **History:** a new change-item kind, `'sharedNoteTags'`, keyed by note id, in the recipient's notebook's History diff (`server/src/persist.ts`), so going back in the History and the save-files' History cover it. `POST /api/history/undo` accepts changes of this kind, alongside notes and their order.
- **A recipient's view:** `Sharing.present()` adds the recipient's own tags: `tagIds` is the shared tags, then their own, then the Lifetime. `tagsChangedDateTime` on a shared note is the later of the owner's and the recipient's.
- **Changes:** the server splits the tags sent for a shared note into "Shared with me" tags and the recipient's own:
  - `PUT /api/notes/:id`: the shared tags must still be the ones the recipient sees (otherwise 400, as now); the recipient's own are saved in their notebook. A save changing only their own tags needs read; one changing the title or details still needs edit. The two notebooks are saved one after the other: the recipient's tags are checked first, then the owner's note is saved, then the recipient's tags, so a refused tag never leaves the owner's note half-saved.
  - `PUT /api/notes/:id/tab-move` and `PUT /api/notes/bulk-tags` accept shared notes, changing only the recipient's own tags (`NoteStore.moveSharedNoteToTab`; a side-by-side drop's new order is saved in the same change).
  - `POST /api/notes`: no longer refused for having the user's own tags as well as shared ones. They're checked first, then the owner's note is created, then the recipient's tags are saved (also when an add is sent again because its reply was lost).
  - Offline: changes from the outbox are split the same way when they reach the server. A change to the recipient's own tags made offline keeps its own time, as in [tags.md](tags.md).
- **Live updates:** a change to only the recipient's own tags tells only the recipient's other pages (it doesn't call the notebook's `onSaved`).
- **Pruning:** once a day, after the Bins are cleared out, rows whose note is in no notebook (Empty Bin, or the owner going back to before it was added) are removed, without a History entry (`NoteStore.pruneSharedNoteTags`). A row for a note that's no longer shared with them is kept.
- **Save-files:** the recipient's save-file gets `sharedNoteTags` (version 7). Older files are read without it. The owner's save-files and backups are unchanged.
- **Tests:** unit tests in `notes.test.ts` for the shared helpers above, and in `conversation.test.ts` for "Set tag" on a shared note; `sharing-api.spec.ts` for tagging a shared note read-only, the owner and another recipient not seeing it, the History and Undo, the recipient's single-select rule, multi-select, dragging onto a tab (and a tab that would change the Lifetime), unsharing and sharing again, deleting the recipient's category, and adding a note with both kinds of tags; `sharing.spec.ts` for multi-select and editing in the app.


## Moving your own notes into a shared tag (built)

A recipient can put a tag shared with them on a note they created. The note then **moves into the tag owner's notebook**, where the owner and everyone else the tag is shared with see it, as for any of the owner's notes with that tag. The note's creator stays in charge of whether it stays there: only they can take off its last shared tag, which moves the note **back into their own notebook**.

In this section, **Sam** is the note's creator and **Pat** is the tag's owner.

### Requirements

#### Which notes
- **Sam's own notes**, in Sam's notebook.
- **Notes Sam already added in Pat's notebook**, with a shared tag, from a tab, by text message, by Alexa or by voice (see "Creating notes with a shared tag" above). These count as Sam's from now on, exactly like notes Sam moved: Sam can take them back, and Pat can no longer take off their last shared tag.
- A note's creator is the user who added it (`createdByUserId`). Notes from before that was recorded have no creator: they belong to whoever's notebook they're in, as now.

#### Moving a note to Pat
- Sam can give one of their notes a tag Pat shares with them at **edit** level or above (not read-only, as Sam would lose the right to edit their own note). This replaces the rule "A recipient can't add a shared tag to one of their own existing notes".
- **Where:** in the edit dialog and in the long editor's tags, where "Shared with me" is no longer greyed out on Sam's own notes. Sam is asked first: "Move "Buy milk" to Pat's notebook? Pat, and everyone Pat shares Shopping with, will see it. Only you can take it back, by removing Shopping." Not in multi-select or by dragging onto a tab, which still refuse it.
- **Online only:** it needs the server, so offline the "Shared with me" choices on Sam's own notes stay greyed out.
- **Pat's limits apply:** if Pat's notebook is full (notes, or stylus notes), the move is refused: "Pat's notebook is full, so this note can't be moved there."
- **Long notes:** a note with a parent, or with child notes, can't be moved: "Take "Buy milk" out of its long note first." / "A long note with notes inside it can't be moved to Pat's notebook."
- **Sam's own shared tags:** a note with one of Sam's own tags that Sam shares with anyone (Kim, say) can't be moved, as Kim would silently stop seeing it: "Stop sharing "Buy milk" with others first: it has your tag Groceries, which you share."
- **Only one move:** the note goes to the tag's owner and no further (see "Which shared tags a moved note can have").

#### While Pat has the note
- It's one of Pat's notes in every way, except as listed here. Everyone else Pat shares its tags with sees it straight away, at their own level.
- **Sam** sees it as a note shared with them, at Sam's level for its tags. Sam keeps their own tags on it, shown as before.
- **Pat** can edit it, change its Lifetime (Bin included), set its due date (Pat gets the reminders, and it's synced with Pat's Google Calendar, not Sam's), and add Pat's own tags.
- **Nobody can put it into a long note, or put notes into it**, while it's away from its creator's notebook, so it can always go back whole. (Sam can still add a new note straight into one of Pat's long notes shared with them, as before: that note is Sam's, inside Pat's long note, and can't be taken back until it's taken out.)
- **Permanent deletion:** when Pat empties the Bin, or the daily clearing of Pat's Bin reaches it, the note isn't deleted. It goes back into **Sam's Bin** (even if Sam's notebook is full), and only Sam can delete it for good. Nobody but its creator ever permanently deletes a note.

#### Which shared tags a moved note can have
- **Every shared tag on it must be one of Pat's tags shared with Sam** (in use, not waiting). Pat's tags that aren't shared with anyone are fine. A tag of Pat's shared only with others, or a tag someone else shares with Pat, is refused: "Shopping isn't shared with Sam, so it can't go on Sam's note." This stops a note moving on again from Pat to someone else.
- Checked by the server only; the app doesn't need to check first.
- **Removing shared tags:** Sam (at edit level) or Pat can take off any of its shared tags while another stays on it. Only Sam can take off the **last** one, which moves the note back. For Pat, the last shared tag's pill can't be unticked: "Only Sam can remove this tag, as it's Sam's note."
- **If a tag on it stops being shared with Sam** (Pat stops sharing it with Sam, but not with others), that tag comes off the note.

#### Taking it back
- Sam takes the note back by taking off its last shared tag (edit dialog or long editor), after "Take "Buy milk" back from Pat? Pat and the people Pat shares Shopping with will no longer see it." Sam can do this **at any level**, read-only included (if Pat lowered Sam's level later): a regular note shared read-only that Sam created keeps its Edit button (beside the eye) for this, though saving any other change is still refused. (A long one shared read-only can't be opened to take it back; Pat can raise Sam's level.)
- **Sam's limits apply:** if Sam's notebook is full, it's refused: "Your notebook is full, so you can't take this note back. Empty the Bin to make room."
- **Online only**, like moving it.
- **What comes back:** the note's title, details, due date and Lifetime, as they are. Sam's own tags go back on it.
- **Pat's tags on it** stay Pat's: Pat no longer sees the note, but its tags are kept out of sight in Pat's notebook, and come back if the note is shared with Pat again (the same as "Recipients' own tags on shared notes" above). The same is true for every other recipient's own tags on it.
- **Long notes:** one of Sam's older notes that's inside one of Pat's long notes, or has notes inside it, can't be taken back: "Take "Buy milk" out of Pat's long note first." / "Take the notes out of "Holiday plans" first."

#### When the note goes back by itself
The note goes back to Sam straight away, as if Sam had taken off its last shared tag, whenever it's left with no tag of Pat's shared with Sam:
- Pat deletes the tag, or its category.
- Pat stops sharing the tag with Sam (or a tag on it stops being shared with Sam, above, and it was the last).
- Sam stops viewing the tag ("Stop viewing" on the "Shared with me" page).
- Pat goes back in the History to before the tag existed, or was shared with Sam.

These happen even when Sam's notebook is full, since the note can't stay where it is. A note with notes inside it doesn't go back by itself (it's left, and the server log says so); one inside one of Pat's long notes is taken out of it as it goes back.

They apply to every note Sam created in Pat's notebook, including those added before this was built: the first time one of the events above happens for Pat, any such note that has no tag shared with Sam goes back to Sam.

#### History and Undo
- **One change in each notebook:** moving is 'Moved "Buy milk" to Pat's notebook' in Sam's History and 'Added Sam's note "Buy milk" (by Sam)' in Pat's. Taking it back is 'Took back "Buy milk" from Pat' and 'Returned Sam's note "Buy milk" to them (by Sam)'. A return by itself is '"Buy milk" came back from Pat's notebook (by Pat)' in Sam's History; from the Bin, '"Buy milk" came back to your bin from Pat's notebook' and 'Returned Sam's note "Buy milk" to them, as it was emptied from the bin'.
- If the same save also changes the note's title, details or other settings, that's saved first, as an ordinary edit, then the note moves. Sam's own tags go with the move itself.
- **Undo** on the notes page, after moving, takes the note back (with the rules above: it's refused if Sam's notebook is full). Redo moves it again, with the tags it had in Pat's notebook that are still shared with Sam to edit. Likewise after taking it back. Undo of a move only moves the note back: an edit saved with it stays. A move made by someone else (a return caused by Pat) can't be undone on Sam's notes page.
- **Going back in the History never moves a note between notebooks.** A note that has moved into or out of the notebook since the point gone back to is left as it is: going back neither brings it back, removes it nor changes it. The same applies to the hidden own-tags of such notes. The summary says so: "Went back to an earlier change (12 changes undone; 1 note moved to or from another notebook since left as it is)". If nothing else changed, going back saves nothing.

#### Other features
- **Note order:** Sam keeps the note where it was in Sam's order (which covers notes shared with Sam). In Pat's order it goes where a note added by someone a tag is shared with goes. When it comes back, it keeps its place in Sam's order.
- **Whiteboards:** where Sam placed it on Sam's whiteboards stays. Pat's placements of it are kept out of sight once it's back with Sam, as for any note no longer shared.
- **Pasted images** in its details go with it, so they still show in Pat's notebook and again when it's back.
- **Backups:** the note is in the backups of whoever's notebook it's in. A backup holding a note that has moved between notebooks can't be restored into either notebook while the other has the note, or has it in their History (a backup with another user's note ids is refused, as now).
- **Text messages, Alexa and voice** can't move a note or take it back.

### Agreed technical decisions
- **No new stored field:** a note's creator is `createdByUserId`. A note is **away from home** when its creator isn't the owner of the notebook it's in (and still has an account). Notes without `createdByUserId` are never away from home; one of Sam's moved by Sam gets Sam's id if it had none.
- **What the app is told:** in the owner's view (`GET /api/notes`) an away note has `creator: { userId, name, tagIds }`, `tagIds` being its tags shared with the creator (the app locks the last one); in the creator's view it's a shared note with `shared.yours: true`. Neither is stored.
- **Moving and taking back** are done by `PUT /api/notes/:id` (and the long editor's saves) whose tags add a shared tag to Sam's own note, or take off an away-from-home note's last shared tag. They're refused with 400 and the messages above when a rule is broken.
- **Tags:** moving splits the note's tags. Pat's tags stay on the note. Sam's own tags go into a `sharedNoteTags` row in Sam's notebook, and any row Pat already had for the note (Pat's tags from an earlier time it was shared with Pat) goes back onto the note and is deleted. Taking it back does the reverse: Pat's tags on the note go into a `sharedNoteTags` row in Pat's notebook, and Sam's row goes back onto the note and is deleted.
- **One transaction:** moving and taking back write both notebooks' rows and both History changes in one database transaction, then update both notebooks in memory. If anything fails, neither notebook changes. `NoteStore.transferNote` waits for both notebooks' queues (always the lower user id's first, so two moves the opposite ways can't wait for each other), works the move out from the note as it then is, and writes it with `changeWriter` (the work of `writeChange`, which every other change still uses for one notebook).
- **Server checks** (`server/src/sharing.ts`, with the rule itself as `awayNoteTagsProblem` in `shared/src/sharing.ts`, unit tested in `notes.test.ts`). Every save of a notebook checks its away notes' tag changes (`NoteStore.awayCheck`, set by Sharing), so multi-select, dragging onto a tab and Google Calendar keep to the rules too; going back in the History and the moves themselves aren't checked. The parent rules are in `NoteStore.parentFor`.
  - Moving: the tag is shared with the user at edit or above, the note has none of the user's own tags that they share (waiting shares included), no parent and no children, and Pat's limits.
  - Every save of an away-from-home note, by anyone: every shared tag on it is one of the owner's tags shared with its creator; nobody but the creator takes off the last one; no parent and no children.
  - Taking back: the creator's limits, no parent and no children.
- **Returns by themselves:** after a category is saved or deleted, a tag's shares are saved, a recipient stops viewing a tag, or the owner goes back in the History, the server takes off each away-from-home note's tags that are no longer shared with its creator, and moves back those left with none. This runs where shares of deleted tags are already removed.
- **Emptying a Bin:** Empty Bin and the daily clearing move away-from-home notes into their creator's notebook (with the Bin Lifetime) in place of deleting them, first; `emptyBin` and `emptyExpiredBin` never delete one either way. Empty Bin's count includes them.
- **Going back in the History:** `revertedSnapshot` skips note and `sharedNoteTags` items for any note moved into or out of the notebook after the change gone back to. A move's change has an extra item of a new kind, `noteMove`, keyed by the note's id, with an empty copy, so they can be found (and Undo finds moves with `movesIn`).
- **Images:** moving copies the images the note names into Pat's `images`, as saving a note in someone else's notebook already does (`requireImages`); taking back copies them into Sam's.
- **Due dates:** the due date goes with the note, so reminders and the Google Calendar sync follow whoever's notebook it's in.
- **Live updates:** both notebooks' saves tell their usual pages (each notebook's recipients, and its owner when someone else made the change).
- **No save-file change:** `createdByUserId` is already saved; the save-files stay at version 7.
- **Tests:**
  - Unit tests for the shared rule (which shared tags an away-from-home note may have, and who may take off the last).
  - `sharing-api.spec.ts`: moving and taking back, with tags on both sides; read-only refused for moving but allowed for taking back; a note with one of Sam's own shared tags refused; Pat can't take off the last shared tag but can take off others; a tag shared with others only, or someone else's, refused; both notebooks full; long notes both ways; older notes Sam added in Pat's notebook; every return by itself; Empty Bin and the daily clearing; going back in either History; Undo and Redo; another recipient seeing it straight away; a transaction that fails part-way leaving both notebooks unchanged.
  - `sharing.spec.ts`: moving and taking back in the edit dialog and long editor, with their confirmations, and Pat's locked pill.
