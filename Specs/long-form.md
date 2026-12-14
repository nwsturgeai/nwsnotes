# Long notes

## Long Notes

A long note has "details" (text or image) as well as a title.  The title of a long note must always be text (i.e. never an image).  Long notes can have "child" notes, regular or long (see "Parent notes" below).
When creating or editing a long note, the long note editing area takes up all of the screen apart from the create/edit regular note section (which takes up the bottom 150px or 250px).  In other words, the long editing area covers over both header strips and the whole note list area.  (Side by side, it covers only its own column: see "Long notes side by side" below.)
While creating or editing a long note with typed details, the create/edit regular note section can still be collapsed or expanded. While creating or editing a long note with handwritten details, that section switches to collapsed mode and can't be expanded.
The button to create a new long note appears when the create-regular-note section is expanded to 250px height.  When this happens, a new "create long note" button should appear underneath the create-note button (or underneath the "clear" button in stylus mode).  The new button should be the same size as the create-note button, and should have icon fa-file-lines, in its outline style (Font Awesome "regular").
After clicking "create long note", the long note editing area should be shown, and the long-form-note workflow begins (see below).  The chevron to collapse the create-regular-note section should be disabled whilst creating or editing a long note.

The long note editing area contains the following:
A textbox to type the title, across most of the top of the screen.
An "accept title" icon button (fa-check) in the top-right.
A set of dropdowns for setting tags.  These appear underneath the title textbox.
A large textarea (multiline text accepted) or canvas for entering the details of this note (canvas if in stylus-mode, textarea otherwise).
A "Finish" icon button at the right-hand end of the strip below the textarea/canvas.  The textarea/canvas should occupy all the vertical space between the dropdowns and that strip.

### Exporting handwritten details
When creating or editing a long note whose details are handwritten, there is an Export option in the "…" menu at the end of the bottom strip (see "The … menu" below). It exports the handwriting (not the title) as an image, using the device's share options (so it can be saved or sent to another app).

### Pages of handwritten details
Handwritten details can have several pages (at most 10), each its own image. In the bottom strip, after the pen-thickness buttons: the page number and count (e.g. "2/5", always shown, "1/1" for a single page), Previous page and Next page buttons (hidden when the screen is too narrow for them; on narrower screens still, the pen-thickness buttons are hidden too), and a page-options button (`fa-copy`, outline style) that opens a menu: Previous page, Next page, Add page after this one, Add page before this one, Switch with next page, Switch with previous page, Extract this page to a new note, Extract this page to another note, Delete this page.
Next page on the last page adds a blank page and moves to it, without asking. Deleting a page asks first. Export joins all the pages into one long image.

### Eraser
When creating/editing a long note in stylus mode, alongside the Finish button (and maybe Cancel button), right at the left-hand edge of the page, there should be an icon button with icon fa-eraser.
This button can be in 2 states: unselected (default), and selected.  Pressing the button toggles between the states.  In selected state, the button colours should be inverted.
Whilst this button is selected: if/when the stylus is touched down within the details-editing area, then instead of drawing a new line, the stylus acts as an eraser, wiping out any lines underneath it, within a circle of diameter 20 pixels centered on the point the stylus is touching.


### Workflow
Details of a long note can only be created / edited after the title has been set.  The title has to be non-empty.
**Suggested title in stylus mode:** when a new long note is started in stylus mode, the title box is prefilled with "<tab name> <YYYYMMDD> <HH:mm>": the name of the tab it was started from ("All" for the built-in tab; side by side, the editor's column's tab), then the local date and 24-hour time when the editor opened, e.g. "Work 20261208 14:37". The suggestion is selected and the title box focused, so tapping "accept title" straight away keeps it (and the details can be handwritten at once), while typing replaces it. Outside stylus mode, and when editing an existing note, there's no suggestion.
Clicking "accept title" causes the new long note to be created (details initially empty) and makes the details available to be edited.
Clicking (or tapping) the locked details area while the title is being edited does the same as clicking "accept title": for a new note, once a title has been typed, the note is created and the details can be written (typed details get the focus). An empty title shows its error, as for "accept title".
Once the title is set, the "accept title" button changes to become an "edit title" button (icon fa-pen).  If the title is being edited then the details are locked and uneditable - the details can only be edited whilst the title is locked and uneditable.
When "edit title" is clicked then the title becomes editable and the details locked.  The "edit title" button reverts to being "accept title".  Clicking "accept title" for a note that has already been created causes the new title to be sent to the server, the title becomes locked again, the details editable, and "accept title" once again becomes "edit title".
Once the long note details are being edited: if the details are changed then an updated version of the note should be sent to the server.  Wait for 30 seconds before sending an updated note to the server, and send new updates at most once every 30 seconds.
If the browser tab is closed or reloaded while changes are waiting for those 30 seconds, while a save is on its way to the server, or while a title is typed but not yet accepted, the browser's own "Leave site? Changes you made may not be saved" question is shown (`client/src/unsavedWork.ts`). Changes queued while offline don't count: they're kept on the device and sent next time.
The tags for a long note can be updated either when the title is being set/edited, or when the details are being edited.
Tags for a long note are not limited to the tags matching the current Tab.  In other words, once finished, this new long note might not appear in the current tab.

When "Finish" is clicked, then:
the current version of the note is saved i.e. don't wait for the 30-second timer to complete.
the screen reverts to the regular notes-list view, including the 2 header strips.

When initially creating a new long note (not when editing one), there is a "Cancel" icon button just to the left of the "Finish" button.
If Cancel is clicked and the details are empty, then the new long note page closes and the screen reverts to the notes list.  If the new long note had already been saved (because the title had been set), then it is deleted.
If Cancel is clicked and the details are non-empty, then a confirmation modal opens: "Are you sure you want to delete this note?", with options "Yes" and "No".

On the server, when receiving an update for a long-form-note (either because of the timer, or a click of the Finish button):
If the most recent previous save file was also created because of an edit of this same long note, then after creating the new save file, delete the previous save file.

New long notes should start with the "New" lifetime tag (the same as regular notes).
Long notes are displayed in the notes list the same as regular notes.  The only difference: after any tag pills, there should be an extra pill with text "Long", followed in brackets by how long the note is, e.g. "Long (12)".  This final pill should have a different colour.

For a note with typed details, the number is its number of lines; for one with handwritten details, it's the number of pages, followed by a page icon.


### Editing a long note
Within the notes list, when the Edit button is clicked on a long note:
The main page area should switch into long note editing mode.  The current title and details of the note should be populated into the appropriate controls.  The title is initially locked so that the details can be edited.  The button "edit title" is shown (i.e. not "accept title").

### Long notes and going offline
These rules stop a long note being edited from an out-of-date copy, which can lose writing.

- **Opening a long note always fetches it from the server first,** so the editor starts from the latest version, never from the copy kept on this device. "Opening the note…" shows meanwhile.
- **Offline, an existing long note opens read only,** from the copy on this device. Nothing in it can be changed, a padlock and the line "Offline: read only" say why, and Finish closes it. Once the app is back online, the editor fetches the note again and can then be edited (the view starts again from the top). The same happens while the note's own offline changes are still waiting to be sent ("Read only until its offline changes have been sent"). If the server answers but the note can't be fetched, it opens read only, saying why, and stays so until it's opened again. A note deleted meanwhile doesn't open: "That note has been deleted."
- **New long notes can still be created offline,** and a long note created offline can be opened and edited again while still offline: it's only on this device, so there's nothing to clash with.
- **Offline, nothing can change another long note already on the server:** "Convert to long note", "Extract this page to another note" and "Copy / Cut selection and append to existing" are greyed out, with the hint "Not available offline". (Extract to a new note, and copy to a new note, still work.)
- **This applies however the editor opens:** the pen on a note, Back and Forward, the app reopening on a note's address, side by side, and pinned notes. It covers typed and handwritten notes alike.

### Offline for 5 minutes
An editor open on a note that's on the server closes by itself when the app has been offline for 5 minutes and nothing has been changed in it since the connection went. A notice says: `"Garden plan" was closed after 5 minutes offline. It can be read while offline, and edited once you're back online.` A pinned note's editor isn't closed: it opens again, read only.

- **Typed details locked in stylus mode:** with the details padlock closed, the editor doesn't close: at the same moment it turns read only instead, as if it had been opened offline ("Offline: read only", the greyed-out padlock, nothing can be changed), and stays open however long the app is offline. Once the app is back online, the note is fetched again and the editor can be edited, with the details padlock closed as when it opens. With the padlock open, it closes as above.

- **The 5 minutes** count from when the app was last known to be online, or from the last change in the editor, whichever is later. When the device sleeps, the app can't tell, so it counts from when it went to sleep.
- **Noticing the connection has gone:** an open editor asks the server once a minute (at once if the live-updates connection has dropped), as a dropped connection can look open for minutes. So it closes 5 to 6 minutes after the connection actually went.
- **After the device wakes up** (or the app comes back from the background after a while), the app first asks the server. If it answers, the app is online and nothing closes. If not, the editor closes straight away when the 5 minutes have passed.
- **It stays open** if anything was changed in it after the connection went, or anything changed before isn't on the server yet (still waiting for the 30-second autosave, or in the outbox). Such changes are sent when the connection is back, as before (see "Changes queued offline").
- **Not mid-way through something:** it doesn't close while a stroke is being drawn, the title is being edited, a save is under way, or a question, menu or pop-up is open; it checks again every 15 seconds.
- A new note whose title hasn't been accepted, and a note created offline, aren't closed: they're not on the server, so nothing can clash. Side by side, each editor follows the rule on its own.

### Handwriting that doesn't load
- **Nothing can be written on a page until its saved handwriting has loaded.** Before, a stroke made too soon threw the loaded writing away, and the next save replaced the page with only the new stroke.
- **A page that can't be loaded** (e.g. a damaged image) makes the note read only in that editor, with the error "Page 2's handwriting couldn't be loaded, so this note can't be changed here. Close it and open it again."
- **A page that hasn't been touched is saved exactly as it was loaded,** whether or not it has finished loading or been shown.
- **A page that had writing is never saved blank** unless it was erased or cleared ("Delete this page" on the only page). If that ever seems to happen, its writing is kept instead, with the notice "Page 2 looked blank although it had writing, so its writing was kept." Typed details aren't checked like this: deleting their text is always deliberate.

### Converting a regular note to a long note
When editing a regular note with the new-note area expanded, the "go into select mode" (list-check) button should be hidden instead of just being greyed out.
In its place there should be a new "Convert to long note" button, icon fa-maximize.  Clicking this causes the note to open into the long note editor with the title accepted.

### The long note's tags and parent: in the bottom area
The long editor has no tags of its own (the band of tag dropdowns between the title and the details, and the fa-tags button that showed or hid it, are gone). Instead, while a long note is created or edited, the bottom area is in **"Long note tags/parent" mode** by default: it shows that note's tags and parent, under the label "Tags for this Long note:". Alongside the label is a text link, "Add a regular note", which turns the bottom area back to the normal add-regular-note mode. Once a note has been added, or Clear has been pressed, the area goes back to the long note's tags. The long note's tags and parent are kept as they are while a regular note is being added. See "The long note's tags in the add area" below.
A new long note starts with the tags that match the tab it was created from: within this Tab, any filters that have single values cause that Tag to be selected. (There used to be an fa-tags button at the far right of the bar that did this on demand; it's gone.)

### Printing a long note
"Print" is the first option in the "…" menu (see below), with the `fa-print` icon. It opens the browser's print dialog with only the note's title and details: not the editor's buttons, the tags, the headers, the note list or the create-note section, and not its child notes. Ctrl+P (Cmd+P on a Mac) while the editor has the focus does the same.
- **Typed details:** printed in full (not just the part that fits the text box), with their formatting applied and the markers hidden, tickboxes drawn as boxes, in black on white in a serif font. Long details run on over as many sheets as they need.
- **Handwritten details:** every page with writing (blank pages left out), each cropped to its ink as for Export, packed one under another at the size it was written (narrowed to fit the sheet if wider). A page is kept whole on one sheet where it fits.
- The title prints as written in the title box, even if it hasn't been accepted yet. In stylus mode finger taps on Print are ignored and flash red, as for Finish.
- The browser's own Print menu (rather than the button or Ctrl+P in the editor) prints the page as it is.


### The … menu
- **The button:** a 40px icon button (`fa-ellipsis`, tooltip and accessible label "More options") in the bottom row, immediately left of Finish (after Cancel and the padlock, when they're shown). On a pinned note's tab, which has no Finish, it's last in the row.
- **The menu** opens above the button, lined up with its right edge, like the page menu, and closes on choosing an option, tapping elsewhere, Escape or a resize. Each option has its icon. It's at least 14rem wide, but never wider than the editor from its left edge to the button's right: in a narrow column (side by side) it stays inside the column and the options' text wraps onto more lines. In this order, each only where it applies:
  - **Print** (`fa-print`): see "Printing a long note" above. Always there.
  - **Export as image** (`fa-share-from-square`): handwritten details only (see "Export" below). Greyed out until the title is accepted ("Accept the title first"), and while nothing has been written ("Nothing has been written yet").
  - **Open a tab alongside** (`fa-table-columns`): see "Opening a tab alongside".
  - **Expand this note across all columns** (`fa-up-right-and-down-left-from-center`): side by side only, in an editor in a column. Every other open editor is finished first, as a column's Expand does (if one can't be, everything stays side by side), then side by side goes off, showing this editor's column's tab, and the editor goes to one tab as it is (not saved and opened again, as for Back after "Open a tab alongside"), with the note in the address. A new note's is greyed out until its title is accepted ("Accept the title first"). For a pinned note's editor in a column it's that column's Expand: its tab is shown on its own, with the editor as it is.
  - **Set due date** / **Change due date** (`fa-alarm-clock`, outline): see "Long notes" in [due-dates.md](due-dates.md). While the note has a due date, the date is shown under the option in small grey text (e.g. "Due 12/11 20:00").
- **Stylus mode:** finger taps on the button and on the options are ignored and flash red, as for Finish; a stylus or mouse works.

### Regular notes whilst creating / editing a long note
Whilst a long note is being created / edited, after the long-form-note title has been set for the first time, then new regular notes can be created, using the standard new note area at the bottom of the screen.
New regular notes created whilst creating/editing a long note can have any Tags.  By default, when a long note is being created/edited, the new-regular-note tags should be preselected to match the currently-active Tab, but they can subsequently be clicked to be changed to any different set of Tags.

Any regular note created whilst creating/editing a long note:
These new regular notes should have their "parentId" field populated with the id of the long-form-note.
When these regular notes are shown in the notes-list: after any pills for their tags, the regular note should have an additional final pill with the title of the long note, truncated to at most 20 characters.  This pill has a different colour from the "Long" pill described above.

### Editing the same note in two windows

This stops two windows (browser tabs, browser windows, or the app on two devices) logged in as me from overwriting each other's changes to the same long note. Only one window at a time can edit a note. The others show it, but can't change it.

- When I open a long note for editing, my other windows are told. If one of them is showing the editor for the same note, that window saves any unsaved changes straight away and its editor becomes locked. My new editor waits for that save, loads the note as saved, and then I can edit it.
- The editor's padlock button (the one that already locks typed details in stylus mode) also shows the lock between windows:
  - **Closed padlock:** I can't edit the note in this window. Tapping it always means "let me type here". If another window is editing the note, tapping takes the note over: that window saves its changes and becomes locked, this window reloads the note, and then it's unlocked here.
  - **Open padlock:** this window is the one editing the note. If another window also has it open, the open padlock shows even when the stylus-mode padlock wouldn't (for example with handwritten details, or outside stylus mode). Then it's only a sign, and tapping it does nothing.
- While an editor is locked by another window, nothing in it can be changed: not the details, the title, the tags, the parent or the due date. Finish just closes it.
- A locked editor keeps up with the window that's editing: each time that window saves (at most every 30 seconds, or when it finishes), the locked editor shows the new version. It stays scrolled where I left it. Just left of the due-date button, a short line says "● Editing in another window · updated 12 seconds ago", so I can see it's keeping up.
- Taking over is normally instant. If the other window doesn't answer within 3 seconds (it's closed, asleep or offline), this window takes over anyway. If it answers that it's saving, this window waits up to 30 seconds for the save. While it waits, tapping the padlock again takes over at once. If the other window saves something later, I'm asked which version to keep, so nothing is overwritten without my knowing.
- Changes made in a window while it was offline never replace changes made elsewhere in the meantime. If they clash, they're saved as a separate copy of the note (see "Changes queued offline" below).

### Opening a tab alongside
When a single long editor is open not in side-by-side mode (either from a pseudo-tab or regular), the button bar has an extra button, `fa-table-columns`. Clicking it opens a dialog with a single-select list of all the tabs, with the current tab selected. The dialog has the buttons "Open tab alongside" and "Cancel". "Open tab alongside" puts the window in side-by-side mode, with the long editor on the left and the chosen tab on the right.

## Parent notes

Long notes can be children of other long notes, so notes form a tree.

### "Long" filter
A dropdown in the filter row, just before the Properties dropdown, titled "Long". It's only shown when the tab has any long notes (with the filter row cleared).
Its options are one tickbox per long note in the tab. A long note (Y) that is a child of another (X) is listed immediately under X, slightly indented.
Ticking an option filters the list to that long note and every note under it (its children, their children, and so on).
Ticking X also ticks Y, which stays ticked (and can't be unticked) while X is ticked. Unticking X always unticks Y.

### Pills
The "Long" pill is a different colour from the pill showing a child note's parent.
A long note with child notes (direct children only) shows another pill: the fa-chart-diagram icon, then the number of child notes. If some of them aren't shown in this tab (ignoring the filter row), the pill says "<icon> <shown in this tab> of <total>".

### Parent line and pop-up
When adding or editing a regular note (not while a long note is being created or edited), at any add area height, and when there's at least one long note not in the Bin: the add area has a last line after the categories (after "Shared with me"), titled "Parent", with a single pill in the parent pill's colour. In the collapsed area (below 180px) it's there too; if the lines don't all fit, the area scrolls, as it does for the dropdowns.
For new notes the pill starts as "(none)". When the note being added or edited has a parent, the pill is the same as the note's parent pill in the list.
Tapping the pill opens a pop-up for setting, changing or removing the note's parent: every long note in the system (not just those in the tab), with tickboxes laid out like the "Long" filter. Zero or one can be ticked.
When creating or editing a long note, the same "Parent" title and pill are the last line of the long note's tags in the add area (see "The long note's tags in the add area"), with the same pop-up.
In multi-select, the Parent line sets one parent for every selected note: see "Multi-select" in [tags.md](tags.md).

## Agreed technical decisions

### Long notes
- **Data:** a long note has a text title (`titleText`, never `titleImage`) and exactly one of `detailsText` (at most 10,000 characters) or `detailsImage` (a PNG data URL). Handwritten details with more than one page keep the first page in `detailsImage` and the rest, in order, in `detailsMorePages` (see "Pages" below). Having one of these fields is what makes a note long. The kind is chosen when the note is created, from stylus mode at that moment (canvas → `detailsImage`, otherwise `detailsText`), and never changes afterwards, like a regular note's title type. A new long note starts with empty details (`detailsText: ""` or `detailsImage: ""`).
- **Child notes:** regular notes created while a long note is open get `parentId` set to its id. Any note, long ones included, can also be given a parent with the Parent pill (see "Parent notes" below).
  - The server checks that `parentId` names an existing long note in the same notebook: a child note always belongs to the same person as its parent, including for people a tag is shared with.
  - On `PUT /api/notes/:id`, `parentId` sets the parent, `null` takes the note out of its parent, and leaving it out keeps the parent it has (so other edits, like tapping the date, don't need to know it).
  - No loops: a note can't be its own parent, nor go inside one of its own descendants. The server refuses (400) and the pop-up greys those out.
  - If a parent is deleted (Empty Bin, or cancelling a new long note), its children lose their `parentId`, as part of the same change. Going back to before it in the History brings the links back with the parent.
  - The History describes a change of parent on its own as `Moved "Book flights" under "Holiday plans"` or `Took "Book flights" out of "Holiday plans"`; with other changes, it's added to "Edited …".
- **Titles** follow the usual title rules (trimmed, not empty, at most 500 characters). They don't need to be unique.
- **Image size:** handwritten details fill a much larger canvas than a title, so `detailsImage`, and each page in `detailsMorePages`, may be up to 2 MB (counting the data URL's characters). With up to 10 pages, the server's request size limit is 24 MB. Like titles, the drawing is cropped to what's written plus a margin, and stored at 2× pixel density.
- **API:** `POST /api/notes` with `{ "titleText": "...", "detailsText": "" | "detailsImage": "", "tagIds": [...] }` creates a long note (New, like any new note). `PUT /api/notes/:id` updates it with the same fields; the details kind can't change. Child notes are created with `POST /api/notes` plus `"parentId": <id>`.
- **Converting a regular note:** while a regular note is being edited in the expanded (full-tag-list) area, a "Convert to long note" button (`fa-maximize`) takes the list-check button's place.
  - Clicking it saves the note with its title and tags as they are in the edit, plus empty details, using `PUT /api/notes/:id` with `detailsText: ""`, or `detailsImage: ""` in stylus mode. The details kind is chosen from stylus mode, as when creating one.
  - It then opens in the long editor with the title accepted, ready for the details (typed details get the focus), like editing an existing long note: no Cancel button, and new regular notes become its children.
  - The note keeps its id, created time, Lifetime and place in the list.
  - The server allows a regular note to gain details only if it has a typed title. Otherwise the button is greyed out, with the hint "Only typed notes can become long notes". A child note keeps its parent.
  - A long note can't be turned back into a regular one.
  - Offline, it's greyed out with the hint "Not available offline" (see "Long notes and going offline"), unless the note was created offline.
- **Opening the editor:** the "create long note" button (`fa-file-lines`, the outline ("regular") version, 40px like Add) appears under Add (or under Clear in stylus mode) only while the bottom area is at 250px. The pen on a long note in the list opens the same editor with the title locked and the details editable. While the editor is open:
  - **Typed details:** the bottom area's chevron works as usual, and changing it changes the remembered setting, as anywhere else.
  - **Handwritten details:** the bottom area collapses to 150px when the editor opens, giving the canvas more height, and its chevron is disabled. This doesn't change the remembered setting: when the editor closes, the area goes back to how it was before. If the area was already dragged lower than 150px, it keeps the height it has.
  - **Orientation lock:** while any long editor is open, the screen is locked to the orientation it was in when the first one opened (landscape or upright), with `screen.orientation.lock`, and unlocked when the last one closes. Turning the tablet then changes nothing. This works only where the browser allows it: Chrome on Android, in the installed app (the PWA) or fullscreen, not in an ordinary browser tab (the lock's refusal is ignored).
  - **The chevron is drawn above the editor** while it's open, so the whole round button shows on the divider, as it does over the note list, rather than its top half being hidden under the editor. It's in the middle of the editor's bottom edge, clear of the eraser, pens and page buttons at the left and Export, Cancel and Finish at the right. With handwritten details it shows in full but greyed out.
- **Editor layout:** it covers the header, the filter row and the note list, leaving only the bottom add-note area. Top: the title box with the accept-title (`fa-check`) / edit-title (`fa-pen`) button at the top right; the box is 40px high, the same as that button. Under it, the details textarea or canvas filling the space down to the bottom row, with the Finish button at its right-hand end. The note's tags and parent are in the add area below the editor (next item).
- **The long note's tags in the add area** ("Long note tags/parent" mode):
  - **When:** while a long note is open (one-tab mode's editor, or a pinned note's; side by side, see below), the add area shows its tags instead of the title box, by default. It's in this mode whenever the editor opens or another long note's tags are to be shown, unless a regular note is part-way written (text typed, or ink on the canvas): that's kept, with the area as it is. Not while a regular note is being edited, or in multi-select.
  - **What it shows:** a first line with the label "Tags for this Long note:" (bold) and, right-aligned on the same line, a text link "Add a regular note". Under it, the note's tags as in the add area (each category as pills or a dropdown, the same per-tab choice, and the same scrolling), with no tab rules (nothing locked or required) and no Lifetime, then the "Parent" line with the note's parent pill and its pop-up. The button columns at the right are empty, but keep their room, so nothing moves when the mode changes. The area has the editor's white background, and its dropdown buttons have a 2px border: dark grey when no tag is chosen, and accent green, with dark text, once one is, so the note's tags stand out.
  - **Changes** are the long note's: saved like any change in the editor (with the 30-second autosave, or with the title before it's first accepted; side by side, a parent at once). They can be chosen before the title is first accepted. A note shared with you keeps its tags (only its owner changes them). While the editor is locked by another window or read only, the tags and Parent pill can't be changed.
  - **"Add a regular note"** turns the area back to adding a regular note, whose tags start as the long note's tags (the regular note's tags can then be changed without changing the long note's). It's greyed out, with the hint "Set the long note's title first", until a new long note's title is first accepted.
  - **Back to the long note's tags:** once a note has been added, or Clear has been pressed (the typed Clear, or the canvas's in stylus mode; Clear is always clickable, even with the box empty). The long note's tags are as they were.
  - **Stylus mode:** finger and palm taps on everything in this mode (the link, the pills, the dropdowns and their lists, the Parent pill) are ignored, as on the rest of the add area while its canvas shows (a stylus or mouse works; an ignored tap on a button flashes red). Fingers can still scroll the area. So a hand resting on the area while writing on the long note can't change its tags. To be checked on the tablet.
  - **The editor's tags band and its show/hide toggle are gone.**
- **A new note's tags:** a new long note starts with every tag that the selected tab's filters (and the additional filters) fix to a single value, chosen in the add area. These are the same tags the new-note area locks in. Other categories, and filters that allow several tags, start with nothing chosen. Under "All" (with no additional filters) nothing is chosen. They're saved with the title, like any other tags. A note being edited (or converted to a long note) keeps its own tags.
- **Tab key:** in typed details, Tab types a tab character at the cursor (replacing any selected text) instead of moving the focus; Shift+Tab, and Tab with Ctrl, Alt or Meta, still move it. A tab is shown 4 characters wide, and Undo takes it back.
- **The text box's placeholder:** while the typed details are empty, the box shows in grey a first line, a blank line, then "Formatting:" and one line per marker: "\*text\* for bold", "\_text\_ for underline", "/text/ for italic", "-text- for strikethrough", "#text# for a yellow highlight" and "[ ] or [] at the start of a line for a tickbox" (see [formatting.md](formatting.md)). The first line is "Accept the title to write the details" while the details are locked (a new note before its title is first accepted, or a note with no details while its title is being edited), and "Details" once they can be written.
- **Before the title is first accepted,** "Add a regular note" is greyed out, with the hint "Set the long note's title first" (if a regular note was part-way written when the editor opened, the area stays as it was, greyed out with that hint). After that, regular notes added there are children of the long note. Their tags are free (see "Tags on child notes" below).
- **Tags on child notes:**
  - Each time "Add a regular note" is clicked, the new-note tags start as the long note's own tags. They aren't locked, any tags can be chosen, and the tab's required categories aren't enforced.
  - A child note that doesn't match the tab and the filters is saved but isn't shown in the list, with the notice "Note added, but it doesn't match this tab, so it isn't shown here."
  - When the editor closes, the dropdowns go back to the selections they had before it opened, and the tab's rules apply again.
- **Saving:**
  - Accepting the title (first time) creates the note; accepting it again saves the new title. Tag changes made while editing the title are saved with it. After accepting, typed details get the focus.
  - While the title is locked, clicking the title box does the same as "edit title".
  - Details and tag changes made while editing the details are saved at most every 30 seconds: the first change starts a 30-second timer, and when it runs out the latest version is sent; later changes wait for the next window.
  - **Finish and Cancel buttons:** 40px icon buttons, like the editor's other buttons, at the right-hand end of the bottom row: Finish (`fa-circle-check`, filled in the accent colour) at the far right, with Cancel (`fa-x`, plain) just to its left when shown. Their tooltips and accessible labels are "Finish (Ctrl+Enter)" (just "Finish" in stylus mode) and "Cancel".
  - "Finish" sends any pending change straight away, then closes the editor. A pending change is also sent straight away if the app goes into the background.
  - Outside stylus mode, Ctrl+Enter, Alt+Enter or Cmd+Enter (Mac) anywhere in the editor does the same as clicking "Finish" (plain Enter still adds a line in the details, or accepts the title).
  - **The details padlock (typed details in stylus mode):** (also the lock between windows: see "One editor per note across windows" below, which adds to these rules) a 40px icon button just left of the "…" menu and Finish (between Cancel, when shown, and the "…" button), only when the details are typed and stylus mode is on. It toggles between a closed padlock (`fa-lock`) and an open one (`fa-lock-open`), labelled "Unlock the details for typing" and pressed while open, with the hint "Locked: tap to type in the details" or "Unlocked: tap to lock the details". It starts closed each time the editor opens. While it's closed the details text box is read-only, so tapping it doesn't bring up the device's keyboard (tickboxes can still be ticked); open, it can be typed in as usual. It isn't remembered.
  - **Cancel (new notes only):** a "Cancel" button left of "Finish", shown only when the editor was opened to create a note (and still shown after its title is accepted), never when editing an existing one. Details count as empty when the typed text is only spaces or the canvas has no ink. With empty details it closes straight away. Otherwise it first asks "Are you sure you want to delete this note?" in the app's own pop-up, with Yes (red, focused) and No (Escape counts as No; the editor stays open). Closing drops any unsent change; if the title had been accepted, the note is deleted on the server (`DELETE /api/notes/:id`, a normal save) and the list reloads. If the delete fails, the error shows in the editor and it stays open. Child notes added while it was open are kept, and lose their parent pill, as when a parent is emptied from the Bin. In stylus mode, finger taps on Cancel are ignored, like Finish.
  - If a save fails, a small notice shows and it's retried at the next window.
  - Each save tells other open pages to reload. An open editor isn't changed by live updates. A save is refused if the note has changed on the server since the editor opened or last saved (it sends the `lastModifiedDateTime` it started from). The editor then asks whether to keep this version (replacing the other change) or discard this window's changes, and saves nothing more until I choose. Changes queued offline are sent without that check when the connection comes back, so they replace whatever is on the server. To stop two windows getting this far, only one window can edit a note at a time (see "One editor per note across windows" below).
- **Fewer save-files while editing:** the server remembers what caused its last save. When a long note is updated and the previous save-file was also an update of that same note, the previous file is deleted after the new one is written. So a long editing session leaves one save-file, not one per 30 seconds. A note's creation, other changes in between (e.g. a child note being added) and server restarts all break the run, so those files are kept.
- **Stylus mode:** fingers don't draw on the details canvas, and finger taps on "Finish", "Cancel" and the eraser button are ignored (a stylus or mouse works). The editor's other buttons respond to touch. There's no Clear button for the details canvas; the eraser is used instead (see below). If the canvas changes size (e.g. the device is rotated), nothing written is lost (see "Canvas size" below).
- **Canvas size:** each page of handwritten details is kept on a page behind the canvas that never shrinks while the editor is open, so a smaller canvas (the tablet turned upright, a narrower window) never cuts writing off.
  - **Full size when it fits:** if all the writing (plus the crop margin) fits in the canvas, the page is shown at full size from its top-left corner, as written.
  - **Smaller when it doesn't:** otherwise the canvas shows the page scaled down just enough for all the writing to fit, and a small label in its top-right corner says how much (e.g. "75%"). Writing and erasing still work: strokes land under the pen, and are stored at full size. Pen thickness is in page pixels, so new strokes look thinner while scaled down, like the rest; the eraser stays 20 pixels across on the screen, so it covers more of the page.
  - **When the scale changes:** only when the canvas changes size or a note is opened, never while writing or erasing, so the writing doesn't jump about.
  - **Opening a note:** saved handwriting is put on the page at the size it was written, never shrunk to fit, so editing it on a smaller screen doesn't make it smaller when it's saved.
  - **Saving and exporting** crop from the page, so they always have all the writing at full size.
  - **Memory:** the pages that aren't shown give up their canvas's pixels, keeping only the page, and are drawn again when turned to.
- **Eraser:**
  - **When it shows:** whenever a long note's details are a canvas, whatever the stylus-mode setting. Handwritten details stay a canvas even with stylus mode off.
  - **Button:** an `fa-eraser` icon button (the same 40px icon style as the editor's other buttons). It sits at the far left of the row, followed by the three pen-thickness buttons (see [stylus.md](stylus.md)) and the page buttons (see Pages below), with the export button (see Export below), the due-date button (see "Long notes" in [due-dates.md](due-dates.md)), Cancel and Finish at the far right.
    - Tapping it toggles it between unselected and selected. When selected its colours are inverted (accent background, light icon) and it's marked as pressed for screen readers.
    - It starts unselected each time the editor opens, and stays selected across strokes until tapped again.
    - It's greyed out while the details are locked, i.e. while the title is being edited.
    - In stylus mode, finger taps on it are ignored, like Finish.
  - **Erasing:**
    - While it's selected, a stylus or mouse on the canvas erases instead of drawing. Fingers still do nothing.
    - It rubs out the ink under a circle 20 CSS pixels across (40 canvas pixels at 2× density), centred on the pointer.
    - Dragging erases a continuous band, not just dots, and only the ink under the circle goes, so a line can be partly erased.
    - While erasing, a thin circle outline the size of the eraser follows the pointer, and while hovering if the pen reports hover.
  - **The pen's eraser end:** if the browser reports the stylus's eraser end or eraser button (`buttons` bit 32), that always erases, whether or not the button is selected. Whether a given tablet reports it can only be checked on the device.
  - **Saving:** erasing counts as a change and is autosaved like drawing. When each erase stroke ends, the remaining ink is re-measured, so the saved image is cropped tightly again. A fully erased canvas counts as empty, so Cancel closes without asking.
- **Pages:**
  - **Data:** `detailsImage` is the first page; `detailsMorePages` (only with `detailsImage`) lists the pages after it in order, each a PNG data URL or `""` for a blank page. It's left out when there's only one page, and has at most 9 entries (10 pages in all). The server refuses (400) more pages, `detailsMorePages` without `detailsImage`, or a page that isn't a PNG within the 2 MB limit. A `PUT` sets exactly the pages it sends: leaving `detailsMorePages` out means a single page. A note shared with you can be deleted by someone it's shared with only when every page is blank.
  - **Where:** in the bottom row after the pen-thickness buttons, with the same 16px gap: the page counter and the page-options button (`fa-copy`, the outline ("regular") version), 4px apart; a 40px button like the others. They show whenever the details are a canvas, like the eraser. Previous page (`fa-chevron-left`) and Next page (`fa-chevron-right`) are not in the row: they float over the handwriting, thin (16px) and tall (96px) buttons centred against its left and right edges, semi-transparent (more opaque on hover or focus), always shown while the details are a canvas.
  - **Counter:** "2/5" (this page / pages), always shown, "1/1" for a single page. Plain text to the left of the buttons, not a button; its tooltip is "Page 2 of 5".
  - **Narrow screens:** Export and the due date are in the "…" menu, so they're always available. Only below 300px is the pen-thickness button hidden (the setting is still in Settings), so everything else fits on a phone.
  - **Previous page:** greyed out on the first page.
  - **Next page:** on the last page, adds a blank page after it and moves to it, without asking. With 10 pages it's greyed out on the last page, with the tooltip "10 pages is the most a note can have".
  - **Page options menu:** opens above its button, and closes on choosing an option, tapping elsewhere or Escape.
    - **Previous page** and **Next page:** as the buttons (greyed out in the same cases).
    - **Add page after this one:** adds a blank page straight after the current one and moves to it, without asking. Greyed out with 10 pages.
    - **Add page before this one:** adds a blank page straight before the current one and moves to it (so it's now the current page), without asking. Greyed out with 10 pages.
    - **Switch with next page / Switch with previous page:** swaps the current page with the one after (or before) it; the view stays on the same page, which has moved. Only shown with more than one page, and not on the last page (next) or first page (previous). Saved like any other change.
    - **Extract this page to a new note:** always shown, including with a single page. Asks for a title (a pop-up with a text box and the tags, and the buttons Create note, Save and set parent, and Cancel; Save and set parent saves the note exactly as Create note does, then opens the Parent pop-up for the new note, where Set Parent saves the chosen parent to it, and Cancel leaves it without one); the page then moves into a new handwritten long note with that title and the same tags as this note, and this note shows the page that took its place (with a single page, a blank one: a note always has at least one page). The page only leaves this note once the new note is saved.
    - **Extract this page to another note:** always shown, including with a single page (this note is then left with one blank page). A pop-up lists the other handwritten long notes (not in the Bin, not read-only shares) that have fewer than 10 pages, with one chosen; the page is added at the end of that note and leaves this one. If that note has changed since this editor got it, nothing moves and the error is shown.
    - **Delete this page:** asks "Delete this page?" (Yes in red, No). Yes deletes it and moves to the page before it, or to the new first page if page 1 was deleted. When it's the only page, Yes clears it instead, leaving one blank page ("1/1"), the same as replacing it with a blank page.
  - **Greyed out** while the details are locked (the title being edited), like the eraser. In stylus mode, finger taps on the buttons and menu options are ignored.
  - **Each page keeps its own canvas** while the editor is open (only the current one is shown), so turning the page never moves or redraws what's written. The eraser and pen thickness carry across pages.
  - **Saving:** adding or deleting a page counts as a change and is autosaved like drawing. Each page is cropped to its own ink, like a single page. Cancel counts the details as empty when no page has ink.
- **Export:**
  - **Where:** "Export as image" in the "…" menu (see "The … menu"), whenever the details are a canvas, like the eraser.
  - **Greyed out** while no page has ink, and while the details are locked (the title being edited). In stylus mode, finger taps on it are ignored.
  - **The image:** what's on the canvases at that moment, including strokes not yet autosaved, as one PNG of black ink on a white background (the stored image is transparent, which some apps show as black). Each page with ink is cropped to it with the usual margin, and the pages go one under another, lined up on the left, with a 32-pixel gap and a thin grey line between them; blank pages are left out. Only the handwriting: no title.
  - **File name:** the note's title and the date, e.g. `Garden plan 2026-11-19.png`, with characters not allowed in file names taken out (just the date if nothing is left).
  - **How it's handed over:** the device's share sheet (`navigator.share` with the file) where the browser can share files, as on Android, so it can be saved to Photos or Files or sent to another app. Elsewhere (most PC browsers) the file is downloaded instead. Closing the share sheet without choosing anything does nothing.
- **Copying or cutting the selection (typed details only):**
  - **Button:** an `fa-scissors` icon button (40px, like the others) at the far left of the bottom row, where handwriting has the eraser. Tooltip "Copy or cut the selection into another note"; accessible label "Copy or cut the selection". Greyed out ("Select some text to copy or cut it into another note") while none of the details is selected (just the cursor counts as none), and while busy saving. The text box keeps its selection when the button takes the focus. In stylus mode, finger taps on it and its menu options are ignored.
  - **Menu** (opens above the button, like the page-options menu): Copy selection to new note, Cut selection into new note, Copy selection and append to existing, Cut selection and append to existing. The selected text goes as it's saved (a ticked box as "[x]").
  - **Copy / Cut selection into a new note:** like "Extract this page to a new note": the same pop-up for the title and tags (starting as this note's), with Create note, Save and set parent and Cancel; the text becomes the typed details of a new long note. Save and set parent then opens the Parent pop-up for the new note, and the parent is saved without changing its details.
  - **Copy / Cut selection and append to existing:** a pop-up, "Add the selection to", lists the other long notes with typed details (not in the Bin, not read-only shares, and with room for the text within 10,000 characters), in note order, each with its line count ("3 lines"), with one chosen: "Add selection" (greyed until one is chosen) and Cancel. The text is added at the end of that note, always starting on a new line: after a line break unless the note already ends with one (nothing before it when the note is empty) — `appendOnNewLine` in `shared/src/index.ts`. If that note has changed since this window got it, nothing is added and the error is shown.
  - **Cut** takes the text out of this note only once the other note is saved, and then saves this note straight away (not at the end of the 30 seconds). If the details changed in the meantime, the text is left where it was ("The selection was copied, not cut: the details changed meanwhile"). The two Cut options are greyed out while the details are read-only (another window is editing the note); the Copy options still work.
  - **Tests:** `selection.spec.ts`; `appendOnNewLine` in `shared/test/appendOnNewLine.test.ts`.
- **In the list:** long notes show their title and tag pills, then a "Long" pill in a distinct colour (amber); their details aren't shown. The pill says how long the note is, in brackets (`longNoteSize` in `shared/src/index.ts`):
  - **Typed details:** "Long (12)": the lines as typed, split at each line break, blank lines included except at the end. Empty details show "Long (0)". Wrapping on screen doesn't count.
  - **Handwritten details:** "Long (3 <page icon>)": the pages, blank ones included, then the outline page icon (`fa-file`).
  - **Its accessible name and tooltip** spell the unit out: "Long (12 lines)", "Long (1 page)".
  - The count is worked out when the list is drawn, from the details the page already has, so it changes when the note is saved (Finish, or an autosave). The Long filter, the Properties rule and the tab email still say just "Long" / "long note". Child notes show, after their tag pills, a pill with the parent's title cut to at most 20 characters (19 and "…"), in purple (`--parent-pill-bg`, `--parent-pill-text`). Long notes get the usual buttons (edit, waiting, archive and so on).

### Long notes side by side
Several editors at once, one per column. In one-tab mode nothing here applies unless it says so.

- **Which column it opens in:**
  - **An existing note** opens in the column whose copy was clicked (when the same note is shown in several columns, the one clicked, not the first or Active column).
  - **A new note** ("Create long note") opens in the Active column. If that column already has an editor open, that editor is finished first (as its Finish button does); other columns' editors are left alone. Its own parent is the note whose editor was just finished there, as in one-tab mode; if none was open, the add area's Parent pill choice.
  - **"Convert to long note"** (editing happens in the full-width add area): the note opens in the Active column, finishing any editor already open there, and becomes the selected parent.
  - **A note can only be open in one column at a time.** While it's open, its copies in other columns have every button greyed out (edit, Lifetime, due date, the New pill) with the hint "Already open in another column", so it can't be put in the Bin or have its due date changed and put back by the editor's next save.
  - **The editor fills its column,** covering its header, which can't be used until the editor is closed: the tab dropdown and expand button; in the first column, Undo; in the last column, the header icons (offline, stylus mode, accounts waiting) and the "…" menu. The editors are drawn in one layer over the columns, each in its column's place, so an editor keeps its state when its column is hidden.
  - **Columns without an editor** work as usual: regular notes can be edited in place, and their headers work normally.
- **The add area** stays full-width across the bottom, under every column. Its height is held at 150px (its chevron disabled) while **any** open long note has handwritten details, unless it's already lower.
- **What the add area shows** follows the Active column:
  - **A column with a long note open** (an editor, or a pseudo-tab's pinned note) is Active: the area shows that note's tags and parent, as in one-tab mode ("Long note tags/parent" mode, with its "Add a regular note" link), labelled "Tags for '<title>':", with the note's title as saved, cut to 20 characters (19 and "…"). A new note before its title is accepted is "Tags for this Long note:".
  - **A column showing a list of notes** is Active: the area is in the standard add-regular-note mode.
  - Making another column Active with a regular note part-way written (typed or handwritten), or being edited, keeps it, with the area as it is, until it's added (or updated) or Clear (or Cancel) is pressed. With nothing written, the area follows the new Active column.
  - **"Add a regular note" with the parent button off** adds a note that isn't a child: the add area's Parent line shows (starting on "(none)", and can be changed), the tags start as the long note's tags, and the Active tab's rules apply as usual.
- **The parent button** (which note new regular notes go inside): side by side only, each editor's bottom row has an extra 40px toggle button, `fa-bullseye` when not selected, and when selected the app's own SVG drawn on the free `fa-bullseye` like Font Awesome Pro's `fa-bullseye-arrow`, white on dark green. It's greyed out ("Accept the title first") for a new note before its title is accepted.
  - **At most one is selected.** Selecting one unselects the others; clicking the selected one unselects it, so none can be selected.
  - **Opening an existing note** selects its editor. **A new note** leaves the selection as it is until its title is accepted, when the new note becomes selected; cancelled before then, the selection is unchanged.
  - **When the selected editor finishes,** none is selected: no other editor takes over.
  - **With none selected,** new regular notes have no default parent and the add area's Parent pill is back and can be clicked. **Before a new note's title is accepted** the add area isn't greyed out: it keeps working with the current selection (or none).
  - **The selected parent's "Long" pill is red** in the list, in every column showing it (not clickable here).
- **The Active column rules:**
  - The Active column follows the selection: whenever an editor becomes selected (clicked, opened, or a new note's title accepted) its column becomes Active. Unselecting doesn't change it.
  - Clicking or typing in a column makes it Active: in its editor, on its notes, or on its header.
  - **Another column becoming Active unselects the parent**, however it happens (a click, Back or Forward to another tab, the selected tab deleted so "All" is selected), so a selected parent is always in the Active column, and adding at the top and the jump to a new note go with it. Columns, not tabs: with the same tab in two columns, clicking the other column's header also unselects.
  - **Clicking or typing in an editor whose column isn't Active** makes that column Active and selects that editor. Clicking a column's notes or header selects none. **An unselected editor in the Active column** is selected again only by its parent button.
- **The add area's tags (adding a regular note):** they start as the long note's tags when "Add a regular note" is clicked. With an editor selected they're unlocked, as in one-tab mode. With none selected, the Active tab's rules apply: its tags locked and required.
- **The bottom row** keeps today's rules for hiding buttons as it gets narrower, with the parent button's room made: at a row 300px wide or less the page counter ("2/5") isn't shown in the row but as a line ("Page 2 of 5") in the page-options menu, and the widths at which Previous / Next (648px), then the pen-thickness button (344px) are hidden are each 44px higher than without the parent button.
- **Handwritten details** have no minimum width: in a narrow column they're shown scaled down as needed.
- **Finishing editors:**
  - **"Expand this tab", the expand buttons and Settings** first finish every open editor (as their Finish buttons do). Every editor first saves while staying open; only when all of them can be finished do they close and the action happen. If any fails (today only when the note was changed elsewhere, or an edited title couldn't be saved; offline never fails, changes wait in the outbox), all stay open, the page stays side by side or on the notes page, and once the failure is resolved (e.g. "Keep mine") the action doesn't carry on by itself: it has to be done again. A new note whose title was never accepted is discarded.
  - **"Create long note" / "Convert"** when the Active column's editor can't be finished: it stays open and nothing new starts.
  - **When the columns change** (three going down to two, or two to one tab, including the mode going away because tabs were deleted), the editor of each column that goes is finished, as part of reducing the columns.
  - **A column that can't be finished is held:** hidden but kept as it is (the editor stays open, unsaved changes are still autosaved), with a notice above the columns ("Column 3 is hidden because the window is too narrow. Make it wider to see it.") and a "Finish it" button that finishes it as Finish does (a question about two versions still shows). Widening shows it again as it was. A held editor isn't the selected parent. Expand and Settings finish held editors with the others.
  - **A turned screen holds a column that no longer fits, without trying to finish it.** If `screen.orientation` changes (not just the window's size) and a column with an open editor no longer fits, that column is held in the same way, with "Column 3 is hidden while the tablet is upright. Turn it back to see it."; turning back shows it exactly as it was, and the other columns work normally meanwhile. A window made narrower without turning the screen (e.g. on a computer) finishes the columns that go. (With the orientation lock working, the screen doesn't turn.) A one-tab editor still open when the columns come back is finished.
- **Address and history:** side by side, an open long note isn't put in the address (no `note=`) and doesn't add History entries: opening, finishing and moving between editors leave the address and History alone. Opening the page side by side, a `note=` in the address (a link, or a reload) is ignored: no editor opens and it's dropped from the address, in place. Reloading (or Android closing the app) doesn't bring open editors back; their changes are saved first (each editor saves when the app is hidden).
- **Related notes open together:**
  - **Parent changes are saved straight away** side by side (not with the 30-second autosave), so another editor's Parent pill already greys out a choice that would make a loop. Each editor saves only its own note's parent.
  - **A parent that's gone** (a new note deleted by Cancel, or deleted elsewhere, e.g. Empty Bin on another device) is cleared from an open editor's Parent pill when the list reloads, with no notice; if it was the selected parent, none is selected afterwards; regular notes added inside it lose their parent pill.
  - **A regular note being edited** can be given an open long note as parent with its Parent pill (including a new one whose title has been accepted).
  - **Changes from elsewhere:** as in one-tab mode, an open editor isn't changed by live updates, and a save is refused if the note changed elsewhere, for each editor separately. Each editor takes part in "One editor per note across windows" on its own.
  - **The note leaving its column:** if a note's tags or lifetime change so its column's tab no longer matches it, its editor stays open in that column. **Keyboard:** Escape and other shortcuts act on the editor that has the focus.
- **Reorder notes** (and so dragging notes between columns) is greyed out while any long editor is open ("Finish the long notes first"); if it's on when an editor opens, it's turned off. **Undo** is blocked while any editor is open, as in one-tab mode.
- **Palm and finger touches in stylus mode:** while any editor is open side by side, finger (and palm) touches in the columns outside the Active column are ignored: they don't make another column Active, open a note, or press anything there (a question being asked, in a dialog, works as usual). A stylus or mouse works everywhere. Ignored taps on buttons flash red, as elsewhere in stylus mode. (The add area keeps its own stylus-mode rule.) To be checked on the tablet.
- **Tests:** in `side-by-side.spec.ts` (and `longform.spec.ts`, `stylus.spec.ts` where one-tab behaviour changed): the parent button's rules, the Active column rules, tags and Parent pill, Create / Convert, one-column-per-note and the greyed copies, the red pill, finishing on Expand / Settings / narrowing (with a refused save and a held column), the turned screen (with `screen.orientation` mocked) and the lock, the address and History, Reorder blocking, ignored palm touches, the bottom row, the add area following the Active column, and saved-at-once parents. Still to be checked on the tablet: the orientation lock, ignored palm touches, and the order in which Chrome reports a resize and an orientation change.

### Opening a tab alongside
- **When:** in one-tab mode, while a long editor is open (one opened from a list, or a pseudo-tab's), on a window where side by side is available (at least two tabs besides "All", and room for two columns). Otherwise (a narrower window, fewer tabs, multi-select on, or an editor already side by side) the button isn't there at all.
- **The option:** "Open a tab alongside" (`fa-table-columns`) in the editor's "…" menu (see "The … menu"). For a new note before its title is accepted it's greyed out, "Accept the title first". In stylus mode finger taps on it are ignored and flash red, as for Finish; a stylus or mouse works.
- **The dialog:** the app's own pop-up, "Which tab should open alongside this note?", with a list to pick one from (radio buttons) of every tab in the usual order ("All" first, tabs on the left strip and pseudo-tabs included), with counts and sharing icons as in the column dropdowns. The selected tab starts chosen. The open note's own pseudo-tab, if it has one, is greyed out ("This note is already open"), since a note can't be open in two editors; if that's the selected tab (the editor is the pseudo-tab's), the tab before it starts chosen, or failing that the one after it. "Open tab alongside" (focused) opens the chosen tab; so do Enter and a double-click on a tab. Cancel or Escape closes it, changing nothing.
- **What it does:** side by side comes on with two columns (even where three fit): the first shows the selected tab (the one the editor was opened on, or the pseudo-tab itself), the second the chosen tab. Both are remembered as the columns (`nwsnotes.sideBySide`), the first one Active.
  - **The editor goes across as it is:** not saved, closed and opened again, so unsent changes, the page of handwriting, the padlock, a new note's Cancel button and the lock between windows all stay. It fills the first column (a pseudo-tab's editor sits under that column's header, as usual). Like a note opened side by side, it becomes the selected parent (its parent button pressed).
  - The editors are all drawn in one place (`.one-tab-editors` / `.side-editors`, keyed by editor), and a pseudo-tab's editor in its own element moved into its slot (`PinnedSlot` in `NotesPage.tsx`), so moving between one tab and a column doesn't open it afresh.
- **History:** a new History entry, without `note=` (side by side, the address never names an editor). The entry before it is marked "one tab" and the new one "side by side, with these two columns" (`layout` in `history.state`, `client/src/route.ts`).
  - **Back to the entry before it,** while side by side: every other open editor is finished first (as Expand does; if one can't be, everything stays side by side, as with Expand). Then side by side goes off and the editor goes back to one tab as it is, with the add area's dropdowns as when a one-tab editor opens. If that editor was finished meanwhile, the note in the address opens again as usual (a pseudo-tab's entry just shows its tab).
  - **Forward to the entry after it,** in one tab: side by side comes on again with those two columns, the one-tab editor (if open) going into the first as it is. On a window too narrow for side by side, Back and Forward work as usual.
- **Tests:** `alongside.spec.ts`.

### Choosing where a long note opens
- **The long press:** in a note list (one-tab mode or a side-by-side column; not a whiteboard), holding a long note's Edit button for a second (`useLongPress`, with the ring and burst as for Add) and letting go opens a menu below it ("Where to edit") instead of opening the note. A plain click still opens it in place. Not while a regular note is being edited (its edit's click-saving would get in the way), and not while the button is greyed out. The Edit button stays a link, so a mouse's right button still gets the browser's own menu ("Open link in new tab"); a finger or pen held on it gets this menu instead (the phone's link menu and callout are suppressed). Escape, a press elsewhere, scrolling or a resize closes it; pressing the button again closes it too.
- **Edit here:** as a click.
- **Edit in new column:** one-tab mode, where side by side would fit (as for "Open tab alongside"; otherwise greyed out, "There isn't room for another column", or side by side "Already side by side"). Side by side comes on with two columns, both the selected tab, and the note opens in the second, which becomes Active with the editor as the selected parent. It's done as "Open tab alongside" is (`openAlongside` in `App.tsx`, then `openInNewColumn` in `useLongFormEditors`): a new History entry, so **Back** finishes the editor and goes back to one tab.
- **Edit in other column:** side by side only (otherwise greyed out, "Only side by side"). With two columns, the other one; with three, the rightmost that isn't this one (`otherColumn` in `LongNoteEditButton.tsx`). Any editor already open there is finished first, as when a note is opened in its own column.
- **Tests:** `long-edit-menu.spec.ts`.

### One editor per note across windows
The user-facing rules are in "Editing the same note in two windows" above. Built in `client/src/editorLock.ts` (the rules), `server/src/live.ts` (the relay) and `shared/src/index.ts` (the messages).

- **Words used here:** a *page* is one loaded copy of the app (a browser tab or window, or the installed app), identified by its live-updates connection id (`connectionId` in `client/src/live.ts`). A note *open* in a page means a long editor for it is open there: one-tab, in a side-by-side column, or pinned. One page already never has the same note open in two editors (side by side, its copies in other columns are greyed out). The *holder* of a note is the page whose editor may change it. The lock is between pages; within a page the existing rules apply.
- **Only my own pages:** pages logged in as the same user. Other people a note is shared with aren't locked out; the "changed elsewhere" check still protects against them.
- **New notes:** a note is only included once it has an id (its title has been accepted). Before that, no other page can have it open.

#### The server only relays
The server keeps no record of which notes are open or who holds them. The pages work that out from the messages they see. The server does three things:
- **Relays editor messages:** a page sends editor messages up its existing live-updates WebSocket (today it only receives on it). The server adds the sending page's connection id as `from` and passes each message to every page of the same user, **including the sender**, in the order it received them. So every page sees the same messages in the same order, and a page knows its own message has gone out (and where it falls in that order) when it receives it back.
- **Says when a page has gone:** when a connection closes for any reason (the page closed, a missed ping, logged out), the server sends `{ type: "page-gone", page }` to that user's other pages.
- **Checks the messages:** it only relays a message whose type is one of those below, that names a note by a positive whole number, and that's under 1 KB (`maxPayload` on the WebSocket server, which closes a connection that sends more; the page then reconnects). Anything else is ignored (`parseEditorMessage`, with a unit test). A user's messages only ever go to that user's pages.

#### Messages
All go in `LiveMessage` in `shared/src/index.ts`, alongside `data-changed`, and each has `noteId`.
- **`hello`** (no `noteId`): sent by a page each time its connection opens (first load and every reconnect). Every other page answers with `open` for each note it has open.
- **`open { noteId, holding }`:** I have this note open, and I'm (or I'm not) the holder. Sent when answering `hello`, when answering a `claim` (see below), and by a reconnecting page for each note it has open.
- **`claim { noteId }`:** I want to edit this note. Sent when an editor opens for an existing note, and when its closed padlock is tapped.
- **`released { noteId, claim, lastModifiedDateTime }`:** the holder's reply to a claim. `claim` identifies the claim (its sender). Sent only after the holder's save has reached the server; `lastModifiedDateTime` is the saved version (or the version it already had, if it had nothing to save).
- **`saving { noteId, claim }`:** the holder's first reply to a claim, sent the moment it sees the claim, before it starts saving. It tells the claimant the holder is alive, so it's worth waiting longer.
- **`not-released { noteId, claim, reason }`:** the holder can't hand over (see "When the holder can't hand over").
- **`closed { noteId }`:** I closed my editor for this note.

#### What each page keeps
- For every note open in another page: which pages have it open, and which of them (if any) holds it. Built from `open`, `claim`, `closed` and `page-gone` messages. On reconnect it's thrown away and rebuilt from the answers to `hello`.
- For each of its own editors: holding, locked, or *taking over* (waiting for a holder to hand over).
- These can be wrong after missed messages. The server's "changed elsewhere" check is the backstop.

#### Who holds a note
- **The last claim wins:** a note belongs to the page whose `claim` for it came last in the order the server relayed. Every page applies claims in that order, so they all agree. A page that sees someone else's claim after its own has lost, even if it hasn't finished taking over.
- **A page that's only just loaded** (its connection isn't open yet) claims when it connects, unless the app is offline, where there's nobody to ask and the editor is used as it is.
- **Opening a note claims it:** the newest page to open a note gets it. A page that's holding gives it up. This is deliberate, including when an old tab is reopened, Android restores a tab, or the Edit link is opened in a new tab: the window where I was typing saves its changes first, then locks.
- **Taking over:** when a page sees its own claim come back:
  - If, as far as it knows, no other page holds the note, it holds it straight away and the editor is unlocked. Opening a note nobody else has open doesn't wait.
  - Otherwise its editor stays locked (the padlock shows a spinner, with the hint "Waiting for the other window to save… tap to take over now") until:
    - `released` for its claim arrives: it reloads the notes and shows the saved version in place, unlocked (see "Taking over" below).
    - `not-released` arrives: it stays locked, with a notice saying why.
    - `page-gone` for the holder arrives: it takes over at once (nothing to wait for).
    - **3 seconds** pass with no answer at all (no `saving`, `released` or `not-released`): the holder is taken to be gone, and it takes over anyway, with the notice "The other window didn't answer. If it saves later, you'll be asked which version to keep."
    - The holder sent `saving`, then **30 seconds** pass without `released` or `not-released`: it takes over anyway, with the notice "The other window didn't finish saving. If it saves later, you'll be asked which version to keep."
    - The padlock is tapped again while the spinner shows: it takes over at once, without that notice. The holder's save carries on, and if it arrives later, this window's next save gets the "changed elsewhere" question.
  - Taking over without `released` doesn't reload first: the editor unlocks with the version it already shows (kept up to date by "Following the holder's saves").
- **Handing over:** when the holder sees another page's claim, its editor locks at once (nothing more can be changed), then saves as Finish would without closing (`finish(false)`): pending details, tags, parent and due date, and a changed title that hasn't been accepted yet if it's valid. It sends `saving` first, as soon as it sees the claim. When the save reaches the server, it sends `released`. A pending timer save is cancelled; the save that's running is waited for.
- **When the holder can't hand over:** it sends `not-released` and stays the holder, unlocked again, if:
  - its "changed elsewhere" question is showing (reason `question`: "The other window has a question to answer first"), or
  - its save couldn't reach the server (reason `not-saved`: "The other window couldn't save its changes"). It doesn't queue the change offline in this case, so it can't later replace the other window's work.
  - Tapping the closed padlock again in the claiming page sends a new claim.
- **Viewers that don't hold:** a page that has the note open but locked answers a claim with `open { holding: false }`, so the claimant knows it's there (for the open padlock), and stays locked.
- **The holder closing:** it sends `closed`. The other pages' editors stay locked; tapping the padlock takes over straight away, since no page holds it.
- **Two holders after a reconnect:** if a page learns from `open` messages that another page also says it holds a note it holds, the one whose `open { holding: true }` came later in the relayed order hands over to the other, as if the other had claimed it (it saves first, which may bring up the "changed elsewhere" question).
- **While the connection is down:** a page can't send or hear messages. Its editors stay as they are: a holder keeps editing, and a locked editor stays locked, with its padlock greyed out ("Can't reach the server, so this window can't take over"). On reconnect it sends `hello` and `open` for each note it has open, and the rules above sort out any clash.

#### Changes queued offline
The lock can't protect a page that's offline: it doesn't hear that another page has taken the note. So queued saves of long notes are checked too, and a clash makes a copy rather than losing anything.
- **What's checked:** a queued update of a long note keeps the version it started from (`startedFrom`, the editor's base version). When the outbox sends it, the server refuses it if the note has changed since (`ApiError.isNoteChanged`), as it does online. When several offline edits of the note are merged into one outbox entry, the entry keeps the earliest version. Updates of regular notes are sent as now, without the check, and the last change to reach the server still wins for them.
- **No check when there's no version:** a note created offline (a temporary id) and a save after "Keep mine" (no base version) are sent as now.
- **A refused save becomes a copy:** instead of being dropped with "changes lost", the queued version is saved as a new long note:
  - Title: the note's title plus " (offline copy)". If that's too long, the original title is shortened to make room.
  - Its details, tags and parent are as in the queued version. It has no due date, so a reminder doesn't go off twice.
  - The original note is left as the server has it, with its children.
  - Notice: `Your offline changes to "Garden plan for spring" clashed with changes made elsewhere, so they were saved as a new note: "Garden plan for spring (offline copy)".`
- **The note deleted elsewhere** (the server answers 404): the same, with the notice `"Garden plan for spring" was deleted elsewhere, so your offline changes were saved as a new note: "Garden plan for spring (offline copy)".`
- **An editor still open on the note** when this happens: it's closed, as after "Discard my changes", since what it shows is now the copy's content and the note it's editing has changed. The notice says where the changes went.
- **Fewer such clashes:** since an existing long note can't be opened offline for editing, and closes after 5 minutes offline (see "Long notes and going offline"), queued long saves come only from an editor that was open when the connection went and was written in after that.
- **Code:** `client/src/offline.ts`: `updateNote` stores `startedFrom` in queued long updates, and `send` passes it on and makes the copy on a refusal. Its comment at `updateNote` ("A queued edit is sent without it") changes to match. See also [offline-and-updates.md](offline-and-updates.md).

#### The padlock button
One button, just left of the "…" menu and Finish (between Cancel, when shown, and the "…" button), does both jobs: the stylus-mode details padlock from "Saving" above, and the lock between windows. A closed padlock always means "tap to type here".
- **When it shows:** as today (typed details in stylus mode), and also whenever this editor is locked by another page, or holds the note while another page has it open. Otherwise it's hidden, as today.
- **Locked by another page:** closed padlock (`fa-lock`), not pressed, with the hint "Being edited in another window: tap to edit here". Tapping sends a claim. Once this page holds the note:
  - In stylus mode with typed details, the padlock is open (as if it had also been tapped for typing), so one tap is enough to start typing. The keyboard isn't brought up until the text box is tapped.
  - Otherwise it shows the open padlock while another page still has the note open, or hides.
- **Taking over:** a spinner in place of the padlock, with the hint "Waiting for the other window to save… tap to take over now". Tapping it takes over at once (see "Who holds a note").
- **Holding, another page has it open, not stylus-mode typed details:** open padlock (`fa-lock-open`), disabled-looking but not greyed out (it's a sign, not a control), with the hint "Also open in another window: you're editing it here". Tapping does nothing.
- **Holding, stylus mode with typed details:** works exactly like today's details padlock (closed or open, toggled by tapping). Closing it here only stops typing in this window; it doesn't give the note to another page. While another page has the note open, the hints add "Also open in another window", e.g. "Locked: tap to type in the details (also open in another window)".
- In stylus mode, finger taps on it are handled as today (they work on the padlock, unlike Finish).
- Its accessible label is "Edit the note here" while locked by another page, and "Unlock the details for typing" otherwise, as today.

#### The "updated" line
A sign of life in a locked editor, showing that it's following the holder's saves.
- **When:** only while the editor is locked by another page, or taking over.
- **Where:** in the bottom row, just left of Cancel, the padlock, the "…" menu and Finish, with the spare space of the row to its left.
- **Look:** 13px text in the muted grey (following dark mode), on one line, no wrapping. It starts with an 8px dot: green while connected, grey while not.
- **Text:**
  - Locked and connected: "Editing in another window · updated 12 seconds ago".
  - The time counts from when this window last showed a new version from the holder, or from when it became locked, by this device's clock. It reads "just now" for the first 10 seconds, then "10 seconds ago", "15 seconds ago" and so on in steps of 5, then "1 minute ago", "2 minutes ago" and so on, then "over an hour ago". It's redrawn every 5 seconds.
  - Not connected: "Not connected · updated 3 minutes ago" (grey dot). It shows how stale the view might be.
  - Taking over: "Waiting for the other window to save…", with no dot (the padlock shows the spinner).
- **A new version arriving:** the dot gets a soft green ring for 1 second, and the time goes back to "just now".
- **Narrow rows:** when the row is too narrow, the line first drops "Editing in another window · " (leaving "Updated 12 seconds ago", or "Not connected"), then shows just the dot. The full text is always its hint (tooltip). It's done with container queries on the bottom row, like the page buttons (`.lf-page-step`). The widths are chosen when it's built, so that it never pushes a button out of the row.
- **Screen readers:** it's ordinary text, not a live region, so it isn't announced every 5 seconds. The padlock's label already says the note is being edited elsewhere.

#### A locked editor
While another page holds the note (or this page is taking over), nothing in the editor can change the note. It follows the holder's saves (see "Following the holder's saves").
- Read-only: the typed details (tickboxes can't be ticked), the canvas (drawing and the eraser), the title box and accept/edit-title button, the tag dropdowns, the Parent pill, the due-date button, the page buttons (add, delete, switch, extract), and the scissors menu's Cut options. Page counter and Previous/Next page still work, as does Export. (The tags and Parent pill are in the add area.)
- Cancel is greyed out ("Being edited in another window").
- Finish (and Ctrl+Enter) closes it without saving. Nothing is saved when the app is hidden.
- It sends no saves at all: no autosave timer runs.

#### Following the holder's saves
Each save by the holder already makes the server tell the other pages to reload the notes (`data-changed`). No new message is needed.
- **When:** after each reload of the notes, a locked editor compares the reloaded note's `lastModifiedDateTime` with the version it shows. If it's newer, the editor shows the new version in place: title, typed details or handwriting pages, tags, Parent pill and due date. The holder saves at most every 30 seconds (and on Finish, when the app is hidden, and when handing over), so that's how far behind a locked editor can be.
- **In place, not a fresh editor:** the editor isn't closed and reopened. Nothing else about it changes: an open pop-up, the handwriting page shown.
- **Scrolling stays put:** typed details keep their scroll position (if the text got shorter, as far down as it now goes). Handwriting stays on the same page number (or the last page, if there are fewer now), scrolled as it was. The view doesn't follow where the holder is working.
- **The note deleted or put in the Bin elsewhere:** the locked editor closes, with the notice "That note has been deleted." (as for a link to a deleted note).
- **Only while locked:** a holder's editor is never changed by reloads, as today.

#### Taking over
- **A claim while catching up:** a page that has been released the note reloads it before it holds it. If another page claims meanwhile, the note goes straight on to that page once the reload is done (nothing has been changed here yet), rather than the claimant waiting 30 seconds.
When a page takes over after `released`, it reloads the notes (as for `data-changed`). If the reloaded note's `lastModifiedDateTime` is older than the one in `released` (the reload raced the save), it reloads again, up to 3 times, a second apart, then takes over with what it has. It shows that version in place, exactly as when following saves (same scroll position and page), then unlocks: the title locked and the details editable. Its base version for the "changed elsewhere" check is the reloaded note's. In one-tab mode this doesn't change the address or History.

#### Code
- **Server:** `server/src/live.ts` listens for messages on each connection, checks them, adds `from`, and relays them to the user's pages (`notifyChanged`'s loop, without skipping the sender). It sends `page-gone` from the existing `close` handler, and from `logOut`/`sessionEnded`, which drop connections without one.
- **Client:** `client/src/live.ts` gets a way to send messages and to subscribe to editor messages. A new module keeps the per-note record and runs the rules above. `LongFormEditor.tsx` gets the locked state (read-only everywhere, no saves), the merged padlock, and handing over through its existing `finish(false)`. A locked editor updates itself in place from the reloaded notes (it already gets them), keeping its scroll position and page. `client/src/offline.ts` checks queued long saves (see "Changes queued offline").

#### Tests
In a new `e2e/tests/two-windows.spec.ts`, with two pages logged in as the same user: opening a note open in another page locks that one and waits for its save; the padlock's states and hints in both pages, with typed and handwritten details, in and out of stylus mode; taking over by tapping the padlock, with an unsaved change in the holder that reaches the new holder; a locked editor can't change anything and Finish closes it without saving; a locked editor shows each of the holder's saves in place, with the "updated" line counting from it and its shorter forms in narrow rows, keeping its scroll position (typed) and page (handwriting), and closes if the note is deleted elsewhere; a holder with a "changed elsewhere" question showing refuses to hand over; the holder's page closing (`page-gone`), not answering at all (the 3-second wait), and answering `saving` but not finishing (the 30-second wait), with shorter times in tests; tapping the spinner to take over at once; a queued offline save of a long note that clashes, or whose note was deleted, becomes an "(offline copy)" note with the notice, while a queued save of a regular note still replaces the server's version (in `offline.spec.ts`); side by side and pinned editors; three pages. A unit test in `shared/test/` for the message checks, if they live in `shared`.

#### Later, perhaps
- **Faster following:** it's at most 30 seconds behind. Later, the holder could send its unsaved text through the relay (a `draft` message) about half a second after typing stops, with handwriting sent as a page image when each stroke ends.

### Long notes and going offline
- **API:** `GET /api/notes/:id` returns one note as `GET /api/notes` has it (the user's own, or one shared with them; 404 otherwise), with `Cache-Control: no-store`. The client gives it 30 seconds (a note can be several pages of handwriting) before the server counts as unreachable.
- **Opening:** `LongFormEditor` is a wrapper: for an existing note (a positive id) it calls `openFresh`, which returns the note read only (`readOnly: { reason: "offline" | "waiting" | "error" }`) when offline, when the note is still in the outbox after trying to send it, or when the fetch fails; otherwise the server's version. The editor proper (`LongFormEditorBody`) then mounts with it. A read-only editor doesn't claim the note (see "One editor per note across windows"); it's `locked` in every other way, with a disabled padlock and its own line in place of the "updated" line. When it's back online and the note isn't in the outbox, the wrapper fetches it again and mounts a fresh editor on it.
- **Last known online:** `offline.ts` notes the time every 10 seconds while online (`lastOnlineAt`). A tick more than 30 seconds late means the device slept (or the page was frozen): the time isn't moved on, and the server is pinged (`checkServer`), which makes the app online or offline; then the editors are told (`onWoken`) and check at once. Showing the page again after such a gap does the same.
- **Auto-close:** each editor checks every 15 seconds (and on waking). While the app thinks it's online, it pings the server (`checkServer`) every minute, or at once with the live-updates connection closed. Then: offline, a note with a positive id, nothing changed while the app knew it was offline (`editedOffline`, cleared once back online with nothing waiting), nothing dirty or scheduled, not in the outbox, and at least `OFFLINE_CLOSE_MS` (5 minutes) since the later of the two. It then shows the notice and finishes, as Finish does; or, with typed details locked in stylus mode, the editor body calls `onOfflineReadOnly` with the note it shows (`shownNote`: as opened, its last save, or the version it last took in), and the wrapper mounts a fresh editor on it with `readOnly: { reason: "offline" }`, which is fetched again once back online as when opened offline.
- **Canvas loading:** `StylusPad` ignores strokes until `initialImage` has loaded, calls `onLoadError` if it can't be, and reports `changed()`, `erased()` and `drawing()`. The editor saves an unchanged page's original image (`pageImage`).
- **Storage:** `idbSet` resolves to whether the write worked. A failed write of the offline copy or the outbox sets `storageFailed` in the offline state, and the notes page says: "This device couldn't save its offline copy of your notes (its storage may be full). Notes opened offline may be out of date." The app asks the browser to keep its storage (`navigator.storage.persist()`), so it isn't cleared when space runs low.
- **Tests** (`e2e/tests/offline.spec.ts`): an existing long note opens read only offline, typed and handwritten, and becomes editable once back online; a long note created offline opens editable offline; Convert, extract to another note and append to existing are greyed out offline; opening fetches the server's version even when the list is out of date; an editor closes after 5 minutes offline with no changes (the clock run on), stays open with changes made offline, a read-only editor stays open past 5 minutes offline and after sleeping, in stylus mode one with its typed details locked turns read only instead (and is fetched again once back online) while one with them unlocked closes, and closes on waking after more than 5 minutes asleep (the clock jumped); strokes before a page has loaded draw nothing; a page that can't load makes the note read only.

### Parent notes
- **Pill order** after a note's tags: "Long", then the parent's pill, then the child-count pill.
- **Child-count pill** (long notes with children): purple like the parent pill, the `fa-chart-diagram` icon, then the count of direct children not in the Bin (Archived and Waiting ones count). "Shown in this tab" uses the tab's own filters, not the filter row. Tapping it ticks just that note in the Long filter, unticking any others (not while selecting or ordering notes, nor while a note is being edited).
- **Long filter:**
  - **Options:** the long notes that match the tab's own filters, in the notes' shared order, each followed by the long notes under it (indented 1.25rem per level). A note whose parent isn't an option is at the top level. Titles are cut to 40 characters; other people's notes show whose, like shared tags.
  - **Folding:** like the Parent pop-up's list, a note with notes under it in the list has an `fa-caret-down` button left of its tick box (expanded, the default). Clicking it hides every note under it, at every depth, and it becomes `fa-caret-right`; clicking again shows them. Notes without any have a space the same width, so the tick boxes line up. The button is outside the tick box's label, so it never ticks it, and the list stays open. Folding doesn't change the ticks: a hidden note stays ticked (or not). Not remembered: every note starts unfolded each time the list opens.
  - **Ticks:** stored with the row's other choices (per tab, per device) under the made-up category id -1001, as the ticked notes' ids. A note under a ticked one is never stored: it shows ticked, greyed and locked ("Ticked because a note it's inside is ticked"), and unticking the parent unticks it.
  - **Matching:** while any are ticked, a note must be a ticked note or under one (any depth, through notes the tab doesn't show too), as well as passing the tab, the other dropdowns and the search.
  - **Like the other dropdowns:** it turns the row yellow, "reset filters" clears it, and each option shows how many notes ticking only it would list, with the TOTAL line. No "select all". The other dropdowns' counts take it into account.
  - **New notes:** while exactly one note is ticked, new notes (regular and long) start with it as their parent, so they stay in the list. Otherwise a note that doesn't match is still added, with the notice "Note added, but it doesn't match the Long filter." An empty list says "No notes match the Long filter."
- **Parent line:** the parent chosen for new notes is kept for the next note, like the tags. Changing tab goes back to the Long filter's default (above). While editing, the pill starts on the note's parent and the choice is saved with Update (or when converting to a long note).
- **Parent pop-up:** titled "Parent note", with "Set Parent" (primary) and "Cancel" (and Escape). It lists every long note not in the Bin, as a tree like the filter, with full titles.
  - **Folding:** a note with notes inside it in the list has an `fa-caret-down` button left of its tick box (expanded, the default). Clicking it hides every note inside it, at every depth, and it becomes `fa-caret-right`; clicking again shows them. Notes without any have a space the same width, so the tick boxes line up. The button is outside the tick box's label, so it never ticks it. Not remembered: every note starts unfolded each time the pop-up opens.
  - **Waiting and Archived notes:** a small pill after the title says so, in the list's colours for those notes (Waiting light grey `#c0c0c0` with black text, Archived `#606060` with white text), with the icon of the list's button for that state (`fa-hourglass`, `fa-box-archive`) and the hint "This note is Waiting" / "Archived". New and Active notes have none. It's outside the checkbox's name. On a note that can't be chosen it's faded with the rest of the row.
  - **Filter by tag:** under the sort buttons, a "Filter by tag" section that folds away (an accordion: a header button with a chevron, closed at first; open or closed is remembered on the device, `nwsnotes.parentTagsOpen`). Open, it has the add area's own tag controls: each category as pills or a dropdown (see [tags.md](tags.md)), with one saved pills/dropdown state for the pop-up on this device (`nwsnotes.collapsedCategories.parent-dialog`), wherever it's opened from, separate from the tabs' add areas. No tab rules apply.
    - The ticked tags are remembered on the device (`nwsnotes.parentTagSelection`), so the pop-up opens filtered as it was last left, wherever it's opened from; tags since deleted are ignored. While any are ticked, the header says how many ("(2 ticked)", shown when folded too) and a "clear tags" link clears them.
    - **Matching:** like the filter row: any ticked tag within a category, and every category with ticks.
    - **The tree stays readable:** the notes that match are listed with every note they're inside, greyed and not choosable ("Doesn't have the ticked tags: shown because a note inside it has them"). The chosen parent is always listed, so it can be unticked. With nothing matching: "No long notes have the ticked tags."
    - Escape while a dropdown's list is open closes just the list.
  - **Sort:** radio buttons at the top, "Note order" (the default: the notes' shared order) or "Alphabetical" (by title, ignoring case and formatting markers, numbers in number order). Either way child notes stay under their parent, sorted the same way among themselves. The choice is remembered on the device (`nwsnotes.parentSort`). Greyed out, with the reason on hover: the note being changed itself, notes under it, and notes in someone else's notebook (a parent must belong to the same person: the note's owner, or for a new note the owner of the shared tags it has).
- **For a long note:** the Parent pill is the last line of its tags in the add area (see "The long note's tags in the add area"), always shown there. A change is saved like a tag change (with the 30-second autosave, or straight away with the title).

## Pinned to a tab bar

A long note can also be pinned to a tab bar (a pseudo-tab), where its editor has no Finish button and sits in the list's place instead of covering the tabs. See "Pinned notes (pseudo-tabs)" in [tabs.md](tabs.md).
