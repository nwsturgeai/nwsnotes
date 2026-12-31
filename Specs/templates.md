# Templates

## Requirements

A template is a named snippet of text that can be inserted into the typed details of any long note, so the same text doesn't have to be typed again in each note.

### Managing templates
- Settings has a new section, **Templates**, just above "App version", with a **Templates** button. It opens a **Manage Templates** page.
- Manage Templates lists my templates. I can create, edit and delete them.
- Each template has:
  - a **name**: 1 to 20 characters, made of letters, numbers and spaces only. Names are unique, ignoring capitals, and a template can't be called "pick" (in any capitals).
  - a **body**: multiline text. It can't be empty. It can have at most 50 lines and 10,000 characters, and blank lines are fine.
- A body can't contain "~", "<Template" or "<End Template>" (in any capitals). So templates can't be put inside each other.
- At most 20 templates.
- A template can't be renamed (for now). To change a name, create a new template and delete the old one.

### Inserting a template
- In a typed long note's details, on a line with nothing else on it, I type "<Template " (the "<" is needed; "Template" can be in any capitals). As soon as the space after "Template" is typed, a small menu appears under it, listing my templates' names.
  - It only happens when typed: not for pasted text, voice dictation, or a line edited into that shape.
  - If I have no templates, nothing happens.
  - It doesn't happen in a note shared with me, or while the details can't be changed (locked by another window, read only offline, or the stylus-mode padlock closed).
- **Choosing a name** turns the line into "<Template Name>". Below it come the template body's lines, each with "~" added at its end. Then comes a last line "<End Template>", and a line break after it, so the cursor ends up at the start of the line below "<End Template>".
- **Closing the menu without choosing** (clicking or tapping away, Escape, or the Android back button) turns the line into "<Template pick>". "pick" is a link: clicking it opens the menu again.
- The inserted text is a copy. Editing or deleting the template later doesn't change notes that already have it.

### Template text in a note
- **Blocks:** a block is a "<Template Name>" line, then lines up to the next "<End Template>" line. Both marker lines can be in any capitals. A "<Template Name>" line with no "<End Template>" after it isn't a block.
- **Template text** is the two marker lines, and on each line between them, the text from the start of the line up to and including its first "~".
- **How it looks:** template text is dark blue on a faint light blue background. Formatting (bold, highlights, links) and tickboxes work in it as everywhere else, and its tickboxes can be ticked.
- **Locked:** I can't change template text by typing. I can:
  - type after the "~" on any line,
  - press Enter at the end of a template line, at the end of the "<Template Name>" line, or at the very start of a template line, to add lines of my own. My own lines are in the normal colours and can be edited as usual.
- **Removing a block:** only a selection that covers a whole block (from the start of "<Template Name>" to the end of "<End Template>") can be deleted or cut (for now).
- **Copying:** template text copied and pasted elsewhere is ordinary text there, unless it forms a whole block.
- **Undo:** inserting a template, and deleting a whole block, can each be undone in one step.

### Other places
- **Print:** template text shows in blue, as in the editor.
- **Conversation "Read details"** reads the "Template Name" and "End Template" lines, and leaves out the "~" characters. Template text is read like any other text.
- **Search** finds template text in notes, as for any typed text.
- **Handwritten details** (stylus mode) aren't affected.
- **The details placeholder** lists "<Template at the start of a line to insert a template", and "Ctrl+V to paste an image".
- **Help pages:** the Long notes and Settings help pages describe templates.

### Later, not now
- Using templates offline (decided later).
- Deleting or changing parts of a block.
- Renaming templates.
- A "New Template" choice in the insert menu.
- Updating notes when their template is edited (see "Updating notes from an edited template" below).

## Agreed technical decisions

### Storing templates
- **Their own table,** `templates`, like `categories` and `tabs`: `user_id`, `id`, `position` and `data` as `jsonb` (`{ id, name, body }`). They belong to the notebook (so a team notebook has its own templates, as it has its own categories and tabs). Ids start at 1 in each notebook.
- **Order:** the list and the insert menu are in alphabetical order, ignoring capitals.
- **Line breaks** in a body are stored as "\n" ("\r\n" pasted in is turned into "\n"). Blank lines and spaces at the end are taken off before saving and before the limits are checked.
- **The checks** (name, body, limits) are one function in `shared/`, `templateProblems`, used by both the page and the server. The server refuses a broken rule with 400 and a clear message, which the page shows.
- **In memory and in `GET /api/notes`,** as `templates: [...]`, like categories and tabs. Live updates tell other pages when templates change, as for categories and tabs.
- **History:** creating, editing and deleting a template are changes (kind `template` in `change_items`), with summaries such as 'Added template "Weekly review"', 'Changed template "Weekly review"' and 'Deleted template "Weekly review"'. Saving a template without changing its text isn't a change. "Go back to here" brings templates back like other items.
- **Backups:** the save-file format goes up one version, adding `templates`. Older files load with no templates. `--restore` restores them.

### API
- `POST /api/templates` with `{ name, body }` returns the created template.
- `PUT /api/templates/:id` with `{ body }` returns the updated template. The name can't be changed: a `name` that differs is refused.
- `DELETE /api/templates/:id`.
- Each needs the login session and sends `X-Connection-Id`, as other changes do.
- Only a team's team admins can change its templates (403 for members), as for its categories and tabs. The site admin, who isn't in a team, doesn't see its templates (its Settings have no Templates section, and `GET /api/notes` sends them `templates: []`).
- Offline, the Manage Templates pages show the templates saved on the device, and saving says it couldn't reach the server, as saving a tab does (until offline use is decided).

### The Manage Templates page
- **Settings:** a "Templates" section just above "App version", saying "Text you can insert into the details of any long note.", with a **Templates** button opening `/settings/templates`. It's in a team's Settings too (the team's templates), where "App version" isn't.
- **List page** (`/settings/templates`, "← Settings" goes back): "New template" at the top, then each template's name with its number of lines. Clicking a name opens it. With none yet, a line says "No templates yet." At 20, "New template" is disabled, with "You can have up to 20 templates."
- **Template page** (`/settings/templates/<id>`, or `/settings/templates/new`; "← Templates" goes back):
  - A name box for a new template. For an existing one, the name is shown but can't be changed.
  - A body box labelled "Text": a plain text box in the app's usual font, without formatting shown.
  - Counts under the body box: "<n> of 50 lines · <n> of 10,000 characters".
  - **Save**, **Cancel** and (for an existing template) **Delete**. Delete asks first: "Delete the template 'Weekly review'? Notes that already have it keep their copy." with "Delete" and "Cancel".
  - Leaving with unsaved changes by the header's links ("← Templates", and the account menu) asks first: "Leave without saving your changes to this template?" (or "…this new template?"), with OK and Cancel. Closing or reloading the browser tab gets the browser's own warning (`useAskBeforeNavigating` in `unsavedWork.ts`). **Cancel** leaves without asking.

### Finding blocks (`shared/`)
- `templateBlocks(text)` returns each block: its name, its range, and its marker lines. `templateTextLengths(text)` gives, for each line, how many characters at its start are template text. The display layer, the editing checks, Print and Conversation all use them.
- **Marker lines:** "<Template Name>" is a line that's exactly "<Template " + a name of 1–20 letters, numbers and spaces + ">", in any capitals, with nothing before or after. "<End Template>" is a line that's exactly that, in any capitals.
- A block runs from a "<Template Name>" line to the next "<End Template>" line. Another "<Template Name>" line before it ends the first (unfinished) block, which isn't a block.
- **A line between them** has template text if it contains a "~": from its start up to and including its first "~". A line without a "~" is entirely my own.
- The "<Template pick>" line isn't a block and isn't locked. "pick" is a link only on a line that's exactly "<Template pick>" (in any capitals).
- It works through the text once. If the text has no "<template" in any capitals, it returns nothing straight away, so notes without templates cost nothing.

### Showing template text
- In the display layer under the text box, template text has dark blue text (`#1a3a8a`) on a light blue background (`#e6efff`). Highlights keep their own background, with dark blue text. Formatting markers in template text are a paler blue, as they're dimmed elsewhere. Like the other formatting, the colours don't change any letter's width, so the cursor still lines up.
- Print uses the same colours.

### Keeping template text locked
- **Like pasted images:** the text box's `beforeinput` checks each change (`templateSafeEdit` in `shared/`, unit tested) and cancels any change that would alter template text. Changes it allows are made as usual, so Undo works as before.
- **What's refused:**
  - Typing, deleting, pasting or cutting where the change would touch template text: a cursor inside template text (between its first character and its "~"), or a selection that covers part of it.
  - Backspace at the start of a template line or a marker line, and Delete at the end of the line before one, as these would join two lines. Likewise Backspace at the start of the line after a marker line.
  - Backspace just after a "~" (it would delete the "~").
  - Typing anything other than Enter at the end of "<Template Name>" or "<End Template>", as text there would break the block.
  - Tab inside template text, or at its start.
  - Typing or pasting "~" anywhere inside a block (pasted text has its "~" characters taken out), so text I type there never becomes template text.
  - A selection covering whole blocks plus other text can be deleted or cut: the whole blocks go with it.
- **What's allowed:** Enter (and only Enter) at the very start of a template line, at the end of the "<Template Name>" line, and at the end of any line between the markers. Anything after the "~" on a line, and on my own lines, as usual.
- **Word and line deletions** (Ctrl+Backspace, say): `beforeinput` doesn't say exactly what they'll take, so they're checked against an estimate first, and the result is checked again once made.
- **Phone keyboards and other unforeseen changes:** while a phone's keyboard is composing a word, a change can't always be cancelled cleanly, so it's checked when the keyboard finishes the word. Any change to the text box that wasn't checked exactly beforehand (a composed word, text dragged in) is checked afterwards, and if it altered template text it's undone straight away (`templateRepairEdit`), putting back the text from before. Undo and Redo aren't checked, as they only bring back earlier text. Only ordinary typing is protected: changes made some other way (Alexa or a text message adding to the details, a change from another device, History) aren't checked, and if they break a block, it simply stops being a block.
- **Cursor:** clicking or tapping in template text puts the cursor there as usual (so text can be selected and copied); only changes are refused.

### The insert menu
- **When it opens:** after typing a single space (or, on a phone, once the keyboard finishes a word ending in a space), when the cursor's line is now exactly "<Template " (any capitals) with the cursor at its end (`templateTriggerAt` in `shared/`). Not inside a template block. Also only when the note isn't shared with me, the details can be changed, and I have at least one template. Pasted text, even "<Template ", doesn't open it.
- **Where:** a small list just below the line, lined up with its start (found from an empty marker that DetailsTargets puts at the start of that line). If there isn't room below, it goes above the line. It stays inside the text area and scrolls if the names don't fit. Names are in alphabetical order. The templates reach the editor through a React context (`templatesContext.ts`).
- **Keyboard:** the text box keeps the focus. Up and Down move through the names, Enter chooses, and Escape closes the list (not the editor).
  - Backspace closes the list and takes back the space, leaving "<Template" as typed.
  - Shortcuts with Ctrl or Cmd (Undo, say) close the list and do what they usually do.
  - Any other key closes the list as clicking away does. A letter, Tab or Delete isn't typed; a key that moves the cursor still moves it.
- **Choosing:** the line and the inserted lines are one edit of the text box (`execCommand`), so one Undo takes it all back, leaving "<Template ". If the details would be too long, nothing is inserted and the usual "at most … characters" message shows.
- **Closing:** changes the line to "<Template pick>" as one edit. Clicking "pick" (an invisible link above the text box, as for web addresses) opens the list again, if a template could be inserted there. Choosing a name then replaces the "<Template pick>" line.
- **Android back button:** while a note is being edited, Back already stays on the page. While the list is open, Back closes it as clicking away does.

### Conversation
- "Read details" reads a "<Template Name>" line as "Template Name" and "<End Template>" as "End Template", and takes "~" out of template lines. It's done in the same place as the formatting markers are taken out.

### Tests
- **Unit tests** (`shared/test/templates.test.ts`): `templateProblems` (every rule), `templateBlocks` and `templateTextLengths` (blocks, unfinished blocks, capitals, lines with and without "~", "<Template pick>"), `templateSafeEdit` (each refused and allowed change above, whole-block deletion, "~" taken out of pastes), `templateRepairEdit`, and the Conversation reading.
- **e2e** (`templates.spec.ts` for the pages, `template-text.spec.ts` for template text in a note): creating, editing and deleting templates, with the limits and messages; the Settings button and pages; inserting from the menu (by clicking and with the keyboard, and on a phone), closing it to "<Template pick>" and choosing from "pick"; the inserted text and the cursor after it; template text drawn in blue; typing into it refused; typing after "~" and Enter allowed; deleting a whole block; Undo of an insert; no menu in a note shared with me, inside a template, or with no templates; History going back over a template change; a template surviving a reload and a backup.

## Updating notes from an edited template (later, not now)

Not to be built yet, but the design above keeps it possible without storing anything more.

- **Each note keeps its own version:** the template text in a block is exactly the template's body as it was inserted, because "~" can't be typed inside a block. Comparing it with the template's current body shows whether the block is out of date. The block's name says which template it came from, which is one reason templates can't be renamed.
- **Merging:** the update would compare the block's old template lines with the new body line by line (as a "diff" does), keeping my own text:
  - an unchanged line keeps any text after its "~" and my own lines under it;
  - a new line is put in its place;
  - a removed line's template text goes, but any text of mine on it stays, as a line of my own;
  - an edited line gets the new text, with my text after its "~" moved onto it;
  - tickboxes I've ticked stay ticked ("[x]" in the note matches "[ ]" in the template).
  It would be one function in `shared/`, heavily unit tested.
- **Suggested first step:** an **Update** link on the "<Template Name>" line of an out-of-date block, which updates that block in the editor (one Undo takes it back). The editor already has the note to itself, so nothing can be overwritten.
- **Possible second step:** "Update the 7 notes that use this template?" when a template is saved, done by the server as one History change. Notes open in an editor or with offline changes waiting would be skipped (an offline edit replaces the server's copy when it arrives, and would undo the update), keeping their Update link.
- **Still to decide:** two blocks of the same template in one note; what a block of a deleted template shows; whether an update counts as modifying the note (which can move it in lists); whether Manage Templates shows how many notes use each template.
