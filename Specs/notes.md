# Notes

## Notes and main screen

Each note will have the following attributes:
id - a unique integer id.  Should be auto-created on the server, starting at 1, each new note takes the next id value.  Ids should never be reused even after notes get deleted.
titleText - a string.  May not be empty - notes with empty title should be rejected.  Trim leading/trailing whitespace.  Max length 500 characters.
titleImage - a string containing the base64 image data if the note has been created from stylus handwriting.  Exactly one of titleText and titleImage should be populated on each note.
createdDateTime
lastModifiedDateTime
timestamps should be set by the server.  Dates should be stored in ISO 8601 format, UTC timezone.
Tags - can have multiple.  More details below.  The note should reference/store the ids of the tags it is tagged with.
detailsText (string, max length 10000 character)
detailsImage - a string containing base64 image data.  Exactly One of detailsText or detailsImage will be populated for long notes
parentId - an integer, nullable.  When this note is a child of a long note, then parentId gives the id of that associated long note.  Any note can have one, long notes included (see [long-form.md](long-form.md#parent-notes)).
dueDateTime - an optional date-time value for when this note is due to be resolved.  May only be populated for regular notes, not long notes.

The main app screen will show:
A list of all notes occupying most of the page.  Notes should appear in created-date order with the most recently created at the bottom of the list, apart from notes put in order (see "Setting the order of notes").  Each row should show the note title.  Rows should be separated by a thin horizontal line, dark enough to show clearly between notes of any colour.
If there isn't enough space to show all notes, then scroll vertically to see the rest.
There will be an area to enter a new note at the bottom of the page - always visible even if there are more notes than fit.  This area at the bottom should not scroll when the list of notes scrolls.  This area should be fixed height, 150px tall.
There should be no "New note" heading.
Horizontal padding in the "New note" area should be very small, to maximise the horizontal space for note content.
The Add button (in the New note area) should have an icon (fa-circle-plus) and no text.  The button should be the same size as the cog icon Settings button in the top header.
For now, phone layout is not important, I will make changes later to address that use-case.

### Columns

The Settings page should have a "Columns" setting with four choices: a single column; or "Wide", "Medium" or "Narrow" columns, where as many columns are shown as fit with each at least 500, 400 or 300 pixels wide (so with "Wide", 2 columns only show when there are at least 1000 pixels). There's no upper limit on the number of columns. Default: "Medium".
This setting should appear alongside the "Stylus mode" setting at the top of the list of Settings.
The value for this setting should be saved into browser local storage so that it is remembered / retained on this device.
This setting controls how notes are shown within the notes list.  Notes should be shown in vertical columns, the number of columns following from this setting and the width available.
The order of notes should be: top to bottom in the first column, then continuing top to bottom in the second column, and so on (columns go from left to right).

## Setting the order of notes
In the second header (with the additional filter dropdowns): to the far right of the screen, have a new button with icon fa-arrow-down-wide-short.  This is the "edit order" button.
When this button is clicked, editing-order mode is activated.  The "edit order" button should change to the same arrow icon with a bold tick to its left (a custom icon, `faFinishOrdering` in `client/src/icons.ts`, wider than tall), white on the dark green accent background.  Clicking the button again deactivates editing-order mode.
Whilst the notes-list page is in editing-order mode, each note should have an icon on its left: fa-grip-vertical.
Whilst in editing-order mode, the edit / set-waiting / set-archived buttons on each note are hidden. In their place are two buttons: fa-angles-up and fa-angles-down. Clicking angles-up moves the note to the top of the list; clicking angles-down moves it to the bottom.
Clicking and holding on one of the fa-grip-vertical icons causes that note to start dragging.  It can be dragged up or down.  When the note-being-dragged is hovered over the gap between two other notes, then a gap opens up between those notes ready to accept the note-being-dragged.  If the mouse/finger/stylus is then released, the note is dropped into this new location.  This updated ordering is then sent to the server and should be reflected in all other browsers that have this tab open.
There is one shared order of all notes, rather than one per Tab. Every Tab, including "All", lists its notes in that shared order, so notes that show on several tabs are always in the same order relative to each other, whichever tab is showing. Moving a note within a tab moves it relative to the notes that tab shows, and notes the tab doesn't show keep their places. Notes not yet in the shared order (such as newly added ones) appear below the ordered ones, oldest first.
The "All" tab can be ordered too, and supports adding a note at the top.

### Adding a note at the top
When adding a new regular note, adding it with Ctrl+Enter puts it at the top of the list in the current tab, instead of at the bottom as usual.
A long press on the Add button (instead of a normal short click) does the same. Once the press has lasted long enough, the button changes so it's clear that the long press has been detected. This must be easy to see while a finger covers the button: an animation spreads out beyond it.
The long press must work with a finger on an Android phone too, with the keyboard open: letting go adds the note at the top, and the keyboard is ready for the next note.

## Editing Notes

On the Notes page, in the notes-list area: each note should have an "edit" icon.  The icon should be shown on the right-hand side of the screen.  The icon should be 16px wide by 16px high, inside a 24px-square tap area.  This is small, I am making a trade-off between ease of tapping versus retaining maximum area for note content.
When the edit icon is clicked for a note, the Add-Note section changes into edit-mode.  For text-notes, the text control is shown with the current title of the note.  For image-notes, the canvas needs to be shown and the image needs to be loaded into the canvas.  Text-editing or image-editing becomes enabled according to the type of the note being edited and disregards whether stylus-mode is enabled or not.
In edit-mode, the "Add" button becomes an "Update" button (with icon fa-circle-check, size remains the same, no text), and a new "Cancel" button also appears.  The Cancel button uses icon fa-x and has no text.  It is the same size as the Add button.
Pressing Update causes any changes to the note to be saved to the server and the notes list updated to reflect the changes.  The Add-Note section reverts to its normal "Add" behaviour.
Pressing Cancel causes any changes to be discarded and the Add-Note section reverts to its normal "Add" behaviour.
If the browser tab is closed or reloaded while in edit mode and the note's title (or writing), tags, due date or parent differ from what's saved, or while its Update is on its way to the server, the browser's own "Leave site?" question is shown (`client/src/unsavedWork.ts`). An edit that's open but unchanged doesn't ask. A new note being typed in the Add-Note section doesn't ask either.
Whilst in edit mode it should not be possible to switch to a different Tab.
Tag selections for a note can be updated in edit mode to have any new tag values.  Updating a note with new Tag selections can therefore cause the note to disappear from the current Tab - this is correct and wanted.

## Agreed technical decisions

### Lines between notes
- Each note row has a 1px line under it in black at 20% strength (`rgb(0 0 0 / 0.2)`), rather than the app's pale border colour. Being see-through, it shows as a darker shade of whatever colour the row has, so it's clear on every tag colour, mid grey on plain rows, and subtle on dark (archived) rows. The app's other borders keep the pale colour.

### New-note area
- The area is a fixed 150px high (including its padding and border) at the bottom of the page and never scrolls with the note list; the list fills the rest of the page below the header. Padding is reduced so the canvas, buttons and one row of dropdowns fit. If more appears than fits (an error message, or dropdowns wrapping onto a second row), the area scrolls inside itself; it never grows.
- A single-line text box and an "Add" button. Pressing Enter also adds the note. There is no "New note" heading; the text box keeps its placeholder text and an accessible label.
- **Side padding** is very small (about 4px), to give note content as much width as possible.
- **Width:** the area's contents are at most 768px (48rem) wide. On a wider screen they're centred in the area, rather than at its left.
- **Icon buttons:** Add (`fa-circle-plus`), Update (`fa-circle-check`), Cancel (`fa-x`) and Clear (`fa-delete-left`) show only an icon, with a tooltip and screen-reader label giving the action. All four are the same size as the Settings cog (40px square). Add and Update are filled in the accent colour; Cancel and Clear are outlined.
- After a successful save the text box clears and keeps focus, and the list scrolls to the bottom so the new note is visible. (The box is made read-only, not disabled, while saving, since disabling it would take the focus away.)
- **Focus when the text box appears** (the page opens, or bulk tag editing or editing a handwritten note ends): on a device whose main pointer is a mouse or trackpad (the `(pointer: fine)` media query, e.g. a laptop, with or without a touchscreen), the text box gets the focus. On a phone or tablet it doesn't, so the on-screen keyboard doesn't pop up over the list until the box is tapped. A browser can't tell whether a keyboard is attached, so a tablet with a keyboard counts as a tablet. Switching tabs never moves the focus. The other times the box is focused (after a save, starting to edit a typed note, an invalid title) are the same on every device.
- When the page loads, the list starts scrolled to the bottom.
- **Keeping the scroll position:** the list only jumps to the bottom when the page opens, when a note is added (here or on another device), or when the tab, the filter row or the search changes. When a note leaves the list (archived, waiting or moved to the bin where the tab hides it, or changed on another device), the list stays where it was. The browser's scroll anchoring keeps the notes in view from moving.
- In stylus mode the text box is replaced by the writing canvas (see Stylus mode in [stylus.md](stylus.md)).

### Columns
- **Setting:** "Columns" sits beside the Stylus mode switch at the top of the settings page, as four small buttons: "Single", "Wide", "Medium" and "Narrow" (default "Medium"). It's remembered on this device in local storage, as `single`, `wide`, `medium` or `narrow`. A device that saved a number from before keeps its choice in order: 1 is Single, 2 Wide, 3 Medium, and 4 (or 5, allowed earlier) Narrow.
- **How many columns:** Single is always one. Otherwise the count is `floor(width / minimum)`, at least 1 and with no upper limit, where the minimum is 500px (Wide), 400px (Medium) or 300px (Narrow) and the width is the note list's own width (so Left tabs, when showing, leave less). It's worked out exactly in script, not with CSS `column-width` (whose gaps would need slightly more than 1000px for two Wide columns), and again whenever the list's width changes (a `ResizeObserver`: resizing the window, turning the tablet, Left tabs appearing). For example, Medium gives 1 column on a phone and on the tablet upright (768px), and 2 when it's turned (1024px). The app itself stays at most 1280px wide on any screen, as now, so the list is never wider than that: at most 2 Wide, 3 Medium or 4 Narrow columns, however large the monitor.
- **Layout:** the note list is split into that many columns (CSS multi-column). Notes flow top to bottom down the first column, then the second, and so on from left to right, so the newest note is at the bottom of the last column. A note is never split across two columns.
- **The line between columns** looks like the lines between notes: 1px of see-through black (`rgb(0 0 0 / 0.2)`), so it shows on every tag colour. It sits in a 1px gap between the columns, so the rows' colours never cover it.
- **Filling the columns:** the first column is filled down to the bottom of the list's visible area before any notes go into the second, and so on (`column-fill: auto` with the list's height). So a few notes all sit in the first column, rather than one or two in each. This is worked out again after every change to the list, when the list's size changes, and when a handwritten note's picture loads.
- **Paging sideways:** once there are more notes than every column holds at that height, the rest go on to further pages of columns off to the right, filled the same way, and the list moves sideways a page at a time instead of scrolling up and down. So the notes on screen are always read in order: down each column, left to right, then on to the next page.
  - It stops only at whole pages (scroll snapping on each page's first note). The last page has room for all its columns, even with notes in only the first.
  - **Moving between pages:** swiping sideways (touch or a trackpad); turning the mouse wheel (one page for each turn, down for the next page; the list slides all the way to that page, never snapping back part way, and a further turn while it slides goes on from the page it's going to); or the pager. The pager is a slim strip under the list, only while it pages, with Previous page and Next page buttons (`fa-chevron-left`, `fa-chevron-right`) either side of the page showing (e.g. "2 / 3"), and First page and Last page buttons (`fa-angles-left`, `fa-angles-right`) outside those, to jump straight to either end. Each button is greyed out when it would go nowhere, at its right-hand end so it's clear of the add area's collapse button. It takes its own room rather than covering any notes. The list has no scrollbar while it pages.
  - **Where it opens:** the list opens on the last page, with the newest notes, as it jumps to the newest notes now; a note added at the top shows the first page. When the notes or the list's size change, it stays on the page with the note that started the page it was on (or at the end, if it was there). Showing or hiding a note's children shows that note's page. The keyboard focus moving to a note on another page shows that page.
  - **Dragging (edit-order mode):** holding the dragged note near the list's left or right edge for a moment (0.6s) moves a page that way, and again after another moment.
  - **A note taller than the list** can't fit in a column on a page, so while there is one, the columns are balanced instead and the list scrolls up and down (as before paging). This is rare: long notes show only their title, and handwriting is at most the add area's height; it happens mainly when the list itself is short (a phone on its side, a big zoom). It pages again once the note fits.
  - A single column (Single, or a narrow screen) never pages: it scrolls up and down as always.
- A handwritten note wider than its column is shrunk to fit.

### Zoom
- **Setting:** "Zoom" sits with the other device settings at the top of the settings page: − and + buttons either side of the size (e.g. "120%"), then Reset. 80% to 160% in steps of 10%, default 100%. Remembered on this device in local storage (`nwsnotes.zoom`, the percentage).
- **What it changes:** the size of the app's text, on every page: the root font size (16px at 100%), which everything sized in rem follows. It's applied before the app first draws, so it never shows at the wrong size. This is used rather than CSS `zoom` on the page, which would put the drag, drawing and pop-up positions (worked out from the pointer) out of step with the page. Things sized in pixels (the icon buttons, the canvases) stay the same size.
- **Columns:** each choice's smallest column width grows with the zoom (Narrow is 300px at 100%, 480px at 160%), so bigger text gets fewer, wider columns.
- **The add/edit area:** its two standard heights (150px and 250px) and the height from which it's expanded (180px) grow with the zoom, so the bigger text still fits. A height it was dragged to stays as it was.
- **Pinching (the notes page only):** pinching the notes page changes the setting, instead of the browser's pinch-zoom, which magnifies the page so its header and add area go off the screen. The browser's pinch-zoom is turned off while the notes page shows (`touch-action: pan-x pan-y` on the app; scrolling still works); other pages pinch-zoom as usual. While the fingers move, the whole app is scaled about the point between them as a preview, with the zoom it will give (e.g. "130%") in the middle of the screen. When they're lifted, the zoom is rounded to the nearest 10% (within 80% to 160%) and saved, the page is laid out again at that size, and the list is scrolled so that the note that was between the fingers is still there (all of it in view, if the taller add area now covers that point).
- **Pinches left alone:** a pinch isn't followed while a long note is open (one tab or side by side, or a pinned note's tab), so its editor isn't laid out again under the pen; nor where either finger is on something that handles its own touches (`touch-action: none`: drag grips, canvases, the whiteboard), on a whiteboard tab's board (which pinches its own zoom; see Specs/whiteboard.md), or in a pop-up. A stylus resting on the screen isn't one of the fingers; a third finger ends the pinch with no change. A long press or tap from a pinch's fingers is ignored.

### Note ordering
- **One shared order:** a single `noteOrder`, an array of note ids, for all notes and every tab ("All" included). It's kept as a small setting on the server, in the database's `meta` table (like the All tab's placement), and in the save-file as a top-level `"noteOrder": [...]` (still version 2; a file without it has none, or gets one made from its tabs' orders, below).
  - `GET /api/notes` includes it as `noteOrder`. It's set with `PUT /api/notes/order` and `{ noteOrder: number[] }`; the server keeps only ids of existing notes, drops duplicates, saves, and tells other pages to reload. If two browsers reorder at the same time, the last save wins.
  - Changing it is one change in the History ("Changed the order of the notes"), with a "before" copy (a `setting` item, id 2), so going back undoes it.
- **List order:** every tab, "All" included, lists notes in `noteOrder` first, in that order. Notes that aren't in it (such as new ones) follow in creation order, so a normal add still appears at the bottom. Notes in `noteOrder` that a tab or its filters don't show are simply not listed there.
- **Deleted notes:** when notes are deleted (Empty Bin, or cancelling a new long note), the server removes their ids from `noteOrder` in the same save.
- **Switching from per-tab orders (once):** tabs used to keep their own `noteOrder`. When the server loads data with no shared order (the database the first time, or an older save-file), it makes one from the tabs' orders, then drops the tabs' own:
  - Tabs are taken in their Settings order. Each tab's notes are placed in its order wherever that doesn't conflict with a tab above it; where two tabs disagree, the higher tab wins. In practice: each of the tab's notes not yet placed goes straight after the nearest note before it in that tab's order that is already placed (or before the first placed one, if none is).
  - Notes in no tab's order aren't in the shared order, so they follow, oldest first.
  - This isn't a change in the History. The tab editor never changes the order, and a tab's `noteOrder` sent to the server is ignored.
- **"All" can be ordered:** it has the edit-order button like any tab, and adding at the top works there.
- **Edit-order button:** in the filter row, at the far right, the same 24px size as the note buttons. It shows `fa-arrow-down-wide-short` ("Edit order and select notes") when ordering is off and the arrow with a bold tick to its left, white on the accent green (a custom icon, `faFinishOrdering` in `client/src/icons.ts`; "Finish ordering"), when it's on. If a tab already filters on every category, the row has no dropdowns. The row (and its reset button) is then still shown, just to hold the edit-order button. On "All", the row only shows its dropdowns and reset button.
- **Edit-order mode:**
  - It isn't remembered: it's off when the app opens.
  - It stays on when switching tabs, "All" included.
  - It can't be turned on while a note or long note is being edited. The button is greyed out, with the hint "Finish or cancel the edit first".
  - **Selecting notes:** on one tab (not side by side), notes can also be selected in edit-order mode, by tapping their rows, to change their tags together. See "Selecting notes (bulk tag editing)" in [tags.md](tags.md). Once tag changes are waiting to be accepted, "Finish ordering" is greyed out ("Accept or cancel the tag changes first").
  - The note buttons (edit, Waiting or Reinstate, Archive or Move to bin) are hidden while it's on. In their place each note has two buttons of the same size: `fa-angles-up` ("Move to top") and `fa-angles-down` ("Move to bottom"), which move the note to the top or bottom of the list as shown (the same as dragging it there, so the rules under "Under extra filters" apply) and save the order. "Move to top" is greyed out on the first note and "Move to bottom" on the last, and both are while a note is being dragged.
  - **Lifetime buttons:** while it's on, the filter row's dropdowns, reset and search buttons are hidden (the filters and any search still apply). In their place, after "All" and "None" (which select notes), small text buttons change the Lifetime of the notes listed on this tab (only those, with the tab, the hidden filters and the search as they are; with notes selected, only the selected ones among them, see [tags.md](tags.md)):
    - "Waiting → Archive (N)", shown only if any listed notes are Waiting (N of them): they all become Archived.
    - "Archived → Bin (N)", shown only if any listed notes are Archived: they all move to the Bin.
    - Each is one save with one History entry, with no confirmation (each note can be reinstated). The list then reloads, so the counts update. They're greyed out while a note is being dragged or one of them is being handled. If it fails, the error shows as a notice over the list.
    - Server: `POST /api/notes/waiting-to-archived` and `POST /api/notes/archived-to-bin` with `{ noteIds }`. Listed notes that are missing or no longer have that Lifetime are skipped. Without `noteIds`, `archived-to-bin` still changes every Archived note (the Settings button).
- **Grips:** in edit-order mode each note shows an `fa-grip-vertical` icon at its left, in a 24px-wide handle (on one tab, after its selection circle).
- **Dragging:**
  - Pressing on a grip starts the drag straight away, with no hold delay. Mouse, stylus and finger all work, in stylus mode too, as the grips only appear in this mode.
  - The note follows the pointer up or down, and a gap the note's height opens between the two notes it's over. Releasing drops it there.
  - Escape, or releasing it where it started, changes nothing.
  - The list scrolls by itself when the pointer is near its top or bottom edge.
  - The grip has `touch-action: none`, so a finger drag doesn't scroll the page.
- **Columns:** with several columns, the order runs down the first column and then on down the next, and a note can be dropped into any column, on any page (see "Paging sideways" above). The drop point is worked out from where the notes were when the drag started, so the columns re-balancing as the gap opens doesn't make it jump.
- **Moving within the shared order:** the moved note goes straight after the visible note it was dropped below, or straight before the first visible note if dropped at the top. "Move to top" and "Move to bottom" put it straight before the first visible note or straight after the last. Notes the tab or its filters don't show keep their places, so a move changes the note's place in every tab that shows it, but only among the notes it was near. Each move saves the whole order of every note (unordered ones are added at the end, oldest first), so after the first move nothing is unordered.
- **Live updates:** the list shows the new order as soon as the note is dropped, and the save is sent in the background. If it fails, the list returns to the saved order and a notice shows the error. If another page changes something mid-drag, the reload waits until the drag ends.

### Dragging a note onto another tab
In edit-order mode, a note can be dragged onto another tab's header and let go there to move it into that tab.
- **Which tabs:** any tab in the top strip or the left strip, except "All" and the tab showing. Tabs in the "…" menu aren't drop targets. While the note is over one, that tab is highlighted (accent background, dashed outline), the gap in the list goes back to where the note started, and the list doesn't scroll by itself. Letting go anywhere else reorders as usual; Escape cancels.
- **The new tags** (`tagsForTabMove` in `shared/`, used by the page for the dialog and by the server to save):
  - For each of the new tab's filters: if the note already has one of its tags, it stays. Otherwise the note gets the filter's first tag (in the category's tag order). In a single-select category this replaces the note's tag there.
  - Lifetime works the same way, so dropping onto e.g. an "On hold" tab makes the note Waiting. It never becomes New (New is skipped as a choice); a tab that only shows New notes can't take a drop ("Notes can't be made New…").
  - Then the old tab's filter tags are taken off, in categories the new tab doesn't filter on (never Lifetime), so the note leaves the tab it came from. From "All", nothing is taken off.
  - Only the tabs' own filters count, not the filter row's selections. So the moved note may still be hidden on the new tab by that tab's filter row on this device.
- **Not allowed:** a note shared with you ("You can't change the tags of Pat's notes."), and a tab that filters on "Shared with me" tags (your notes can't go into someone else's notebook). The reason shows as a notice. If nothing would change, a notice says "Already in that tab." and there's no dialog.
- **Dialog:** "Move the note to "Home"? Its tags will change:" with one line per category that changes, e.g. "Area: Work → Home", "Lifetime: Archived → Waiting", "(none)" for no tag. Buttons "OK (3)" (counting down) and "Cancel". After 3 seconds it closes as if OK had been clicked; hovering or touching it doesn't stop the countdown. Escape or clicking outside it is Cancel.
  - **Auto-accept:** a tickbox in small text, "Auto-accept note-to-tab drags in this window for the next 5 minutes?". Ticked when the dialog closes with OK (or by itself), later drops in this browser tab skip the dialog for 5 minutes, and a notice says what changed instead, e.g. 'Moved to "Home": Area: Work → Home'. Kept in `sessionStorage` (`nwsnotes.autoAcceptTabMovesUntil`), so other browser tabs still ask.
- **After the move:** the page stays on the same tab, in edit-order mode; the note leaves the list if it no longer matches. Its place in the shared order doesn't change. Only the dragged note moves (a long note's children keep their tags).
- **Server:** `PUT /api/notes/:id/tab-move` with `{ toTabId, fromTabId?, baseModifiedDateTime }`. It works the tags out again from the note as it is (refused with 412 if it changed since the drop, 400 with the reason if the move isn't allowed or changes nothing), and saves them, Lifetime included, as one History change: 'Moved "Old invoice" to tab "Home"'.
- **Tests:** `tab-move.spec.ts`.

### Side-by-side tabs: ordering and dragging between columns
In side-by-side mode (see [tabs.md](tabs.md)), notes can be dragged from one column into another, which changes both their place in the order and their tags, in one go.
- **Edit order:** "Reorder notes" in the rightmost column's "…" menu (there's no filter row or header strip; see [tabs.md](tabs.md)). It turns edit-order mode on and off for every column at once, ticked while on, with the same hints and blocking as the edit-order button. The Lifetime buttons ("Waiting → Archive", "Archived → Bin") aren't available side by side.
- **In edit-order mode** every note in every column has its grip, and its "Move to top" and "Move to bottom" buttons, which work within its own column.
- **Within a column:** dragging works as in one-tab mode, by that column's tab.
- **Into another column:** while the pointer is over another column, the gap in the column it came from closes and a gap opens in that column, under the pointer; the column is highlighted (accent outline, dashed). The column under the pointer scrolls by itself near its top and bottom edges.
  - The dragged note follows the pointer across the columns. Its copies in other columns (e.g. in "All", when dragging from "Work") are hidden during the drag, so the gap is the only place it shows. (Between two columns showing the same tab, the column it came from still shows it among its old neighbours, following the pointer, while the other column has the gap: they disagree until the drop.)
  - **Columns that can't take it** (a note shared with you, a tab filtering on "Shared with me" tags, a tab that only shows New notes: the same rules as dropping onto a tab) are outlined in grey, dashed, open no gap, and show the reason as a hint. Letting go there changes nothing, and the reason shows as a notice.
  - Letting go anywhere else (outside the columns, or on a column header) cancels the drag, as does Escape. Column headers aren't drop targets.
- **On drop into another column:**
  - **Tags:** worked out by `tagsForTabMove(note, column's tab, the tab it came from)`, as for a drop onto a tab: the note gets what the new tab needs and loses the old tab's tags in categories the new tab doesn't filter on. From "All", nothing is taken off. Into "All", and into a tab that already shows the note, the tags don't change, only the order. That includes another column showing the same tab as the one it came from: it's then a move within that tab's order, and both columns show the note at its new place.
  - **Order:** the note goes straight after the note it was dropped below in that column (or straight before that column's first note, if dropped at the top), as for a drop within a tab, by that column's notes.
  - **No dialog:** every drop between columns is accepted straight away (the auto-accept tickbox isn't involved), and a notice says what changed, e.g. 'Moved to "Home": Area: Work → Home'.
  - It's shown at once. It then leaves the column it came from if that tab no longer shows it; if that tab still does (e.g. "All"), it moves there to its new place in the shared order. It always shows in the column it was dropped in (with no filter row, nothing can hide it).
- **Saving:** one request, one History entry and one undo step. `PUT /api/notes/:id/tab-move` takes an optional `noteOrder` (the whole new order, as `PUT /api/notes/order` takes it), saved in the same change as the tags; the History entry is as before ('Moved "Old invoice" to tab "Home"'). When only the order changes, it's saved as for a drop within a tab. If the save fails, the tags and the order go back as they were, and the error shows as a notice.
- **Long notes:** only the dragged note moves; its children keep their tags, as for a drop onto a tab.
- **Columns with Show in hierarchy:** dragging sideways sets the note's parent as well (see [tabs.md](tabs.md), Show in hierarchy, "Edit-order mode"), saved in the same change as the tags and the order.
- **Live updates** from another device mid-drag wait until the drop, as now.
- **Tests:** `side-by-side.spec.ts`.

### Adding a note at the top
- **How:** the note is added as usual, then the shared order is saved with the new note straight before the first note listed in the tab (as filtered), or at the very front if the tab lists none. It's then at the top of this tab, and in the same place relative to those notes on every other tab.
- **Ctrl+Enter:** in the new-note title box (Cmd+Enter on a Mac). In stylus mode there's no text box, so only the long press applies.
- **Long press:** holding the Add button for 1 second (mouse, finger or stylus).
  - From then on, while it's still held, the button's icon changes from `fa-circle-plus` to `fa-circle-up`, and it gets a darker background and a ring. Letting go then adds the note at the top.
  - **While holding:** a thin ring in the accent colour fills round the button, clockwise from the top, over the second, so it's clear how long is left.
  - **At 1 second:** rings burst out from the button to about 3½ times its size, fading as they grow, two every second, until it's let go. They're drawn over the note list, outside the add area, so they show well beyond the finger.
  - **And a short buzz** (40 ms) where the device can vibrate (Android; iPhones can't).
  - **Reduced motion:** on devices set to reduce motion, there's no filling ring, and a steady ring round the button replaces the bursts.
  - Sliding off the button or letting go removes the rings straight away.
  - Letting go sooner is a normal add. Sliding off the button before letting go adds nothing, as with any button.
  - The browser's own long-press menu and text selection are suppressed on the button.
  - **Added on letting go, not on the click:** Chrome on Android sends no click when a finger is lifted after a long hold, so the long press acts when the finger (or mouse or stylus) is let go on the button. If a click follows anyway (mouse, stylus, some tablets), it's ignored, so the note is never added twice. Quick taps, clicks and Enter still add through the click as before.
  - **The keyboard comes back:** after a typed note is added, by a tap or a long press, the title box gets focus again, ready for the next note. Chrome closes the keyboard during a long hold and the app can't stop that, so it may close and then reopen.
- **Where it applies:** only when adding a new note, while online, on any tab, "All" included. Otherwise Ctrl+Enter and a long press do a normal add, and a long press shows no change on the button:
  - Offline, note ordering isn't available. The note is added at the bottom, with the notice "Added at the bottom: adding at the top isn't available offline."
  - While a note is being edited, the button is "Update", and Ctrl+Enter or a long press just saves.
  - While a long note is open, its new child notes can be added at the top too.
- **Shown at once:** the note appears at the top straight away, and the list scrolls to the top so it can be seen. If saving the order fails, the note stays added, moves to the bottom, and a notice says "The note was added at the bottom: <error>".

### Editing notes
- **Edit icon:** each note in the list has an `fa-pen` icon at the right-hand side, which responds to touch as normal (it's in the list, not the new-note controls). The icon is 16px inside a 24px-square tap area, a deliberate trade-off to leave more room for note content. The note being edited is highlighted in the list.
- **Lifetime while editing:** there's no Lifetime dropdown; editing keeps the note's Lifetime tag.
- **Edit mode:** clicking the icon turns the bottom area into edit mode for that note. A typed note shows the text box with its title, focused with the cursor at the end (put there in the same update that shows the title, not a frame later, so it can't land in the middle of text already being typed or pasted); a handwritten note shows the canvas with its image, whatever stylus mode is set to. "Add" becomes "Update" and a "Cancel" button appears (for handwritten notes, "Clear" stays too). Enter updates a typed note; Escape cancels.
- **Loading an image:** the note's image is drawn at its original size at the top-left of the canvas. If it's wider than the canvas (e.g. written in landscape, edited in portrait), it's shrunk to fit, so nothing is lost on Update. Editing a handwritten note means writing more on it or using "Clear" to start again; there's no eraser.
- **Draft:** pressing edit while part-way through a new note discards that draft (typed text or writing). The new-note tag choices are kept and come back after Update or Cancel.
- **Tags while editing:** the dropdowns show the note's own tags and can be changed to anything; the selected tab's locked and required rules don't apply. If the new tags no longer match the selected tab, the note disappears from it after Update, as intended.
- **Update:** saves with `PUT /api/notes/:id` and updates the list in place, without scrolling it. An empty title is refused ("The note title can't be empty" / "Nothing has been written yet"), since notes can't be deleted yet. If saving fails, the error is shown and the edits are kept for a retry.
- **Cancel** discards the changes. After Update or Cancel the area returns to adding notes, empty, with the earlier tag choices.
- **What's blocked while editing:** changing tab, the additional tab filters, every note's edit, archive, reinstate and bin buttons, and Settings in the account menu, so nothing is left half-edited.
