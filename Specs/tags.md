# Tags and categories

## Tags

Tags will be arranged into Categories.  Each Category will have the following attributes:
id - a unique integer id.  Should be auto-created, starting at 1, each new category takes the next id value.
name - required, trimmed, at most 40 characters, unique
multiSelect - a boolean.  If true then a note can be tagged with multiple tags from this category.  If false then a note can be tagged with at most one tag from this category.
tags - a list of all the available tags within this category.  Each tag has a unique integer id (auto-generated) and a string giving the tag name.  Tag names can be at most 40 characters long.  Tag names must be unique within their category.  Tag ids should be unique across all categories, so the note only needs to store the tag id, not the category id.

All the categories (including all the tags within them) will also be saved into the same one json file (which also contains the note data) on the vm local disk.  Every time any category is added or changed, a new copy of the json file should be saved.

The settings page will have a Categories section showing a list of Categories.  There will also be a button to add a new Category.
Clicking on one of the Categories in the list will allow that Category to be edited.
Adding or editing a Category should share the same user-interface.
When adding or editing a Category, the user should be shown a list of all the tags available in that category.  The user can add new tags and rename existing tags.
Have a "Save" button to save all changes to a category in one go.  And a "Cancel" button to cancel any category edits and return to the last saved state.
If/when a category is saved, that should cause other tabs viewing the website to be sent the latest data (including the latest categories and tags).
Categories must contain at least one tag to be able to be saved.
It should not be allowed to have a tag with the same text as the category name.
When editing a category, there should be bin icons alongside each Tag allowing Tags to be deleted.  If, when a category is saved, any Tags have been deleted, then that tag-id should be removed from any notes that currently have it.
A whole category can be deleted from its page. Its tags are removed from every note (the notes themselves are kept), and it's dropped from every tab's filter. The confirmation pop-up says what will change, and particularly highlights any tab left with no filter. If any of its tags are shared, it warns who will stop seeing them (it doesn't stop you). The last category can be deleted too.
Categories and tabs can both be reordered.  On the settings page, in both the Categories and Tabs sections, there are up and down buttons to the right of each row; clicking them moves that item up or down.  The updated order is sent to the server on each click.
A category can be changed from multi-select to single-select.  If/when making this change, then any notes that have more than one tag from this category should auto-pick just the first/highest-ordered tag from the category and lose any other tags from this category.

### When a note's tags last changed
For each note, store the date and time when its tags were last set or changed. It isn't shown in the app for now.

### Tag sort order
The tags within each category have a sort order.
When editing a category, there should be up and down arrows alongside each tag, which can be clicked to move that tag up or down the list and so change the order.
Categories and tabs in Settings, and tags on a category's page, can also be reordered by drag-and-drop, using a drag handle (fa-grip-vertical) at the left of each row. The up and down arrows stay too.
The tag dropdowns (everywhere they appear) and the lists of tags in the expanded new-note section should all show the tags in this order.

### On the main notes page:
Each note should also display its tags.  These should be shown in a list of pills underneath the note title.  If 2 categories have tags with the same name, there is a possibility that a note has 2 tags with the same text.  This is OK.

### Tagging a new note / whilst editing a note:
When adding a note, the user can set tags.
There should be a dropdown for each Category.
Single-select and multi-select categories both use the same kind of dropdown: a button that opens a list.
For single-select categories, the list's first option (which corresponds to "no tag selected within this category") is the category name, and choosing an option replaces any previous choice.
For multi-select categories, the list is a check-list.  In both cases, the button shows the category name when no tag is chosen.
The dropdowns should appear underneath the textbox where the note title is entered.  The dropdowns should not have any titles.
After adding a note, the dropdowns retain their selections so that if the dropdowns aren't changed then a second new note would be given the same tags.

### Full-tag-list mode:
The add/edit-note area should be able to be toggled between standard mode and full-tag-list mode.
Full-tag-list mode will use more vertical space.  Toggling into full-tag-list mode should cause the add/edit note area to "grow" to be 250px high.
The button to toggle between these modes should appear over the divider separating the add/edit note area from the notes-list area.
When in full-tag-list mode, instead of showing dropdowns for each Category:
All of the available tags in each category should be shown as pills.  Each new Category's pills should start on a new horizontal line.
A pill shows a dark background if the new/editing note has that Tag.  A pill shows a light background if the new/editing note does not have this tag.
Clicking/tapping on the pill toggles whether the new/editing note has this Tag or not.  In stylus mode, finger touches on these pills does not cause them to toggle.
For a single-select category, clicking on one of the tag pills in this category automatically deselects/un-tags any other tag pills from this category.
While editing a note, double-clicking a tag pill sets that tag (whatever the double click's two clicks toggled; in a single-select category, in place of the category's other tag) and saves the note, as Update does. It doesn't apply to a new note. In stylus mode, finger double-taps are ignored like single ones.
The Lifetime Category continues to be not-shown in full-tag-list mode.
If the 250px area is too short to show all of the available tags, then the part of this area showing the tags should scroll vertically.  The textbox/canvas for typing the note title should never scroll.

### Multi-select
*Superseded:* notes are now selected in edit-order mode, with no list-check button; see "Selecting notes (bulk tag editing)" below. The original description follows.

When in full-tag-list mode, an extra button should appear on the right of the edit-note area.  This button has icon fa-list-check.
Whilst the new-note title (text or details) is empty, this button can be clicked and toggled on.  Whilst switched on, the button colours are inverted.
The list-check button can also only be clicked whilst drag-mode is off.
Once this button is toggled on, it is no longer possible to enter a new note title - the text-box/canvas controls for entering a new note title should be hidden.
The add-note, clear-canvas, and new-long-form-note buttons should also be hidden whilst list-check is active.
Whilst the list-check button is on: all the notes in the notes-list gain an icon to their left.  This icon can either be unselected (fa-circle) or selected (fa-circle-check).  Clicking the note causes the note selection state to be toggled between unselected and selected.
Whilst the list-check button is on, it is not possible to edit / wait / archive / bin any notes.
Whilst the list-check button is on but no notes have been selected or no tag pills have been clicked, then clicking the list-check button again just toggles it off and the page returns to regular behaviour.
Any note-selections are lost when list-check mode is ended - restarting list-check mode always starts with no notes selected.
The list-check button also accepts a long-click (the same long-click behaviour as the add-note button). A long-click on the list-check button starts list-check mode with all the notes in the tab already selected.

The point of multi-selecting notes is to be able to bulk-edit their tags.
The tag pill statuses (selected or unselected) in the new-note area should be updated to reflect which tags are set on the notes that have been selected.
This means that the tag pills in the new-note area now need to have a third "partially selected" state, to indicate that some of the selected notes have this tag, and others do not.

Once one or more notes have been selected, it is possible to click on any of the tag pills in the new-note area.  Clicking on a tag pill toggles it between selected and unselected (as before).  If a tag pill is partially-selected, clicking it sets it to fully-selected, and further clicks toggle between selected and unselected.
Once any tag pills have been clicked, it is no longer possible to select or deselect any notes in the notes list.
Once any tag pills have been clicked, a new "accept bulk tag updates" icon-button (fa-check) appears above the list-check button.
At this point, clicking "accept bulk tag updates" causes the selected notes' tags to be updated.  Tags should be added and removed only according to which tag pills were clicked on.  Any tag pills that weren't clicked on retain their state - i.e. an untouched tag-pill in partially-selected state means that selected notes retain whether they have that tag or not.
Clicking the list-check button still turns list-check mode off without making any changes, effectively discarding any note selections and tag-update selections.
Whilst selecting multiple notes, the dynamic Tag filter dropdowns (and the reset-all button) are hidden rather than greyed out, and replaced by 2 small buttons with text "All" and "None".  Clicking "All" causes all notes in the tab to become selected; clicking "None" causes all notes in the tab to become unselected.

## Colours
It should be possible for tags to be assigned a Hue value.
I want to use Hue values (in degrees) so that I can show different shades of the same colour by varying the Saturation and Value.
The main settings page should display any assigned Hue values (using Saturation 100% and Value 100%) in a small box alongside each tag name.
The edit category page should show the Hue value in a larger box next to the tag name.  Clicking the box should bring up a modal dialog graphically displaying possible hues.  The user should be able to click to select a Hue.  Updates to selected Hues should be saved when the Category is saved.

In the main notes list, when a note is displayed with a tag that has a Hue assigned, then that hue should be used to set the background colour of the note.
If the note has multiple tags-with-hue, then take the hue from the first such tag.
The hue-specific background colour should override the default colour for notes that are New, Active, Waiting, Archived.  Notes with tag "Bin" should always have the Bin colouring.
New/Active tags should have background using the selected hue and: Value 100%, Saturation: 18%.
Waiting tags should have background using the selected hue and: Value 85%, Saturation: 25%.
Archived tags should have background using the selected hue and: Value 55%, Saturation: 30%.

## Agreed technical decisions

### Tags
- Shared types in `shared/`: `Tag { id, name }`, `Category { id, name, multiSelect, tags: Tag[] }`, and `Note` gains `tagIds: number[]`. The name and tag rules are checked by shared functions used by both the website and the server, like the note title.
- Ids: a new category's id comes from the database's category-id sequence, so it's never a deleted category's id (which would make things kept for the old one, like a device's filter choices or a History copy, apply to the new one). Categories made before this kept their ids, which counted up from 1 in each user's notebook, so two users can have a category with the same id; that's fine, as categories are only ever per user. A new tag's id comes from the database's tag-id sequence, so tag ids are unique across all users and never reused, even after a tag is deleted (see "Global note and tag ids" in [sharing.md](sharing.md)).
- Category and tag names are trimmed, can't be empty and are at most 40 characters. Category names must be unique, and tag names unique within their category; both checks ignore upper/lower case ("Work" and "work" count as the same).
- A tag can't have the same name as its own category (ignoring upper/lower case), as the category name is what an unset dropdown shows. Tags in other categories may share it. Categories saved before this rule still load and work; saving one that breaks it is refused, with a message naming the clashing tag, until the tag or the category is renamed.
- No user category can be called "Lifetime" (ignoring upper/lower case); that name belongs to the built-in category.
- `multiSelect` can be changed either way. A note's `tagIds` must all exist, with at most one from each single-select category.
- **Changing to single-select:** when a category is saved as single-select after being multi-select, each note with more than one of its tags keeps only the first, in the category's tag order as saved, and loses the others, in the same save.
  - Before saving, the category page says how many notes this affects, in the app's own pop-up ("Change to single-select? 3 notes with more than one of these tags will keep only the first one in the list."), with "Change and save" and Cancel. If tags are being deleted too, both messages show together, with "Save".
  - While the checkbox is unticked on a saved multi-select category, a hint under it says so.
  - Like deleting a tag, this is tidying up: the notes' modified and tags-changed times aren't changed.
  - Tab filters with several of its tags still work, since a filter matches any of its tags.
  - A new-note dropdown still holding several of its tags (chosen while it was multi-select) shows and uses only the first.
- Categories and their dropdowns appear in the categories' order, which is set on the settings page (new categories go at the end; see "Ordering categories and tabs"). Tags within a category appear in the category's tag order (see "Tag sort order" below). A note's pills appear in category order, then tag order.
- Renaming a tag changes it on every note that has it, because notes store only the tag id.

### Category editing
- The settings page has a Categories section listing each category's name with its tags, and an "Add category" button. The built-in Lifetime category is listed too, marked "Built-in", and isn't clickable.
- **Ordering categories and tabs:** each user category's row on the settings page, and each tab's row, has an up arrow (`fa-arrow-up`) and a down arrow (`fa-arrow-down`) at its right. They're the same 24px buttons as the note buttons.
  - Clicking one swaps the row with its neighbour. The list shows the new order straight away, and it's sent to the server on each click: `PUT /api/categories/order` or `PUT /api/tabs/order`, with `{ "ids": [...] }` listing every user category's or tab's id once, in the new order.
  - The server checks that every id is listed exactly once, saves, and tells other pages to reload. If a save fails, the error shows under that list and the saved order is reloaded.
  - The first row's up arrow and the last row's down arrow are greyed out. After a move the focus stays on the same arrow, so pressing it again keeps moving that row.
  - The built-in Lifetime category is always last, and "All" is always the first tab. Neither can move, and their rows have no arrows (the space is kept, so the rows line up).
  - The order is used everywhere: the new-note dropdowns and pills, the filter row, the tab editor, the pills on notes, and the tab strip in the header.
  - New categories and tabs are added at the end.
- **Drag-and-drop in Settings:** each user category's row and each tab's row in Settings, and each tag's row on a category's page, has an `fa-grip-vertical` handle at its left, in a 24px-wide area, as on notes in edit-order mode. The grips are always shown (there's no separate mode), and the up and down arrows stay.
  - **Dragging works as for notes:** pressing a grip picks the row up straight away (mouse, finger or stylus, which respond as normal in Settings); the row follows the pointer up or down, a gap opens where it would go, and letting go drops it there. Escape, or dropping it where it started, changes nothing. The page scrolls by itself when the pointer is near the top or bottom of the screen. The grip has `touch-action: none`, so a finger drag doesn't scroll the page.
  - **Saving:** dropping a category or tab is saved straight away, exactly like an arrow click (the same order requests, the same error and reload if it fails). Dropping a tag only rearranges the category page's list; it's saved with the page's Save button, or discarded with Cancel, like the tag arrows.
  - **Rows that can't move:** the "All" tab and the built-in Lifetime category have no grip (the space is kept, so rows line up), and nothing can be dropped above "All" or below Lifetime.
  - **One shared drag:** the notes' drag code (`client/src/noteDrag.ts`) becomes one shared piece used by the note list, the category and tab lists, and the tag list, so they all behave the same. Dragging notes is unchanged.
  - **Tests:** dragging a tab, a category and a tag to a new place; categories and tabs are saved at once (a reload shows it), tags only on Save (Cancel discards it); the arrows still work; "All" has no grip and stays first.
- Adding and editing use the same page, at `/settings/categories/new` and `/settings/categories/<id>`, so the back button works. It has a name text box, a "Multi-select" checkbox (tapping its text toggles it), one text box per tag for renaming with a bin button (`fa-trash-can`) beside it, and an "Add tag" button that adds an empty tag row.
- Empty new tag rows are ignored when saving. Emptying an existing tag's name is an error; its bin button deletes it instead.
- **Deleting tags:** the bin removes the row; nothing changes until Save. A category must keep at least one tag (the last bin is disabled). If deleted tags are on any notes, Save first asks, in the app's own pop-up, "Delete the tag "X"? It will be removed from N notes.". On save the server takes deleted tags off every note and out of every tab's filter; a filter left with no tags is dropped, and a tab left with no filters shows every note (its editor will ask for a tag next time it's saved). Notes' modified times aren't changed by this.
- **Deleting a category:** an existing user category's page has a "Delete category" button (red text, after Save and Cancel). Lifetime and "Shared with me" have none.
  - It first asks, in the app's own pop-up: 'Delete the category "Area"? Its 2 tags will be removed from 9 notes. The notes themselves are kept.' ("Its tag" for one tag; "None of your notes have its tags." if none do). Under that:
    - **Tabs left with no filter**, highlighted (a pale red box with a red bar at its left): "2 tabs will be left with no filter, so they will show every note:" (or 'The tab "Work" will be left with no filter, so it will show every note:'), then their names in bold, one per line.
    - Other tabs that filter on it: 'The tab "Work waiting" will no longer filter on this category.' (or "The tabs …").
    - If any of its tags are shared (or waiting to be accepted): "Pat and Sam will stop seeing your notes through its shared tags." The names come from each shared tag's shares (`GET /api/tags/:id/shares`); if that fails, "The people its tags are shared with" stands in.
    - In grey: "This can be undone from Settings → History."
    - Buttons: "Delete category" (red) and Cancel. Unsaved edits on the page are discarded either way if it's deleted.
  - `DELETE /api/categories/:id` deletes it in one change, recorded in the History as 'Deleted category "Area"', so going back in the History brings back the category, its tags on the notes and the tabs' filters. Shares aren't in the History, so they don't come back.
  - The server takes its tags off every note (notes' modified and tags-changed times aren't changed, as for deleting a tag), and removes its entry from every tab's filter. A tab left with no filters shows every note, as when a tag is deleted. Then the shares of its tags end, and the people they were shared with have their pages reloaded.
  - Lifetime and "Shared with me" (negative ids) are refused: 400 "The built-in categories can't be deleted.". An unknown id is 404 "There is no category with id N. It may have been deleted on another page.", which is also what saving a category deleted meanwhile on another page gets.
  - **With no categories left,** the app works as before, with no category dropdowns or pills, and notes can still be added.
  - **Changes made before the deletion** (waiting offline, say) that give a note one of its tags are saved without that tag, rather than refused and lost. The server drops tag ids that this notebook has had (in its categories or its History's copies of them) but no longer has; any other unknown tag id is still refused. This applies to tags deleted on their own too.
  - Choices kept on a device for the deleted category (a tab's filter-row choices, which categories the add area shows as dropdowns) are ignored, as no category has its id any more.
- "Save" sends the whole category in one call and returns to the settings page. If saving fails, the error is shown on the page and the edits are kept so you can retry.
- "Cancel" discards the edits and returns to the settings page; for a new category nothing is created.
- If another page saves the same category while it is being edited, the last Save wins. An open edit form isn't changed by live updates.

### Tag colours (hues)
- **Stored on the tag:** an optional `hue`, a whole number of degrees from 0 to 359. It's saved with the category: `POST` and `PUT /api/categories` send it for each tag, and the server checks it. A tag without one has no colour. The save-file stays version 2.
- **Only your own categories:** the built-in Lifetime category can't be edited, so its tags never have a hue.
- **Colours from a hue:** worked out as HSV (hue, saturation, value) and drawn with the matching CSS `hsl()`:
  - the settings and category page boxes: saturation 100%, value 100%;
  - New and Active notes: saturation 18%, value 100%;
  - Waiting notes: saturation 25%, value 85%;
  - Archived notes: saturation 30%, value 55%.
- **Settings page:** in the Categories section, each tag with a hue has a small box (0.75rem square) of its colour just before its name.
- **Category page:** each tag row has a larger box (about 2rem square) before its name box. It's empty, with a thin border, when the tag has no hue. Tapping it opens the hue picker.
- **Hue picker:** the app's own pop-up, titled with the tag's name.
  - It shows 36 colour swatches, one every 10°, in a ring.
  - Tapping a swatch selects it, with a ring around it, and shows a preview of the three note shades: New/Active, Waiting and Archived.
  - Buttons: "Set colour" (the green main button), "No colour" (only when the tag has a hue) and "Cancel". Escape counts as Cancel.
  - The chosen hue is only saved when the category is saved, like the other edits on the page.
- **Note rows:** a note takes its colour from the first of its tags that has a hue, going by category order, then tag order within the category.
  - It's shaded by its Lifetime: New/Active, Waiting or Archived, as above. Bin notes always keep the Bin colour.
  - On a coloured row the buttons stay dark, Archived rows included, as the background is light enough.
  - Handwritten notes on coloured rows have transparent "paper", so the colour shows behind the ink.
  - A note being edited still shows the pale green edit highlight instead of its colour. A note selected in edit-order mode keeps its colour, and its selection circle shows it's selected.
- **Not coloured:** tag pills, the tag dropdowns and the tab editor are unchanged.

### When a note's tags last changed
- **Stored on the note:** `tagsChangedDateTime` (ISO 8601, UTC), next to `createdDateTime` and `lastModifiedDateTime`. It's in the API's notes and in the save-files. Nothing in the app shows it yet.
- **When it's set:** when a note is created (its tags are first set then), and whenever its tags really change:
  - saving an edited note, including converting it to a long note;
  - a bulk tag update for selected notes, for each note it changes;
  - Lifetime changes, since Lifetime is stored as a tag: Waiting, Archive, Reinstate and Bin on a note, and the "Reset New" and "Archived to Bin" buttons.
- **Only a real change counts:** the server compares the note's tags before and after, ignoring their order. A save that leaves them the same, such as a title-only edit or a long autosave, keeps the old time. So does a bulk update that doesn't alter a note.
- **Not counted:** deleting a tag on the category page also takes it off notes, but that's tidying up, so their times stay.
- **Existing notes:** a note loaded from a save-file without it gets its `createdDateTime`, stored with the next save. The save-file format stays version 2.
- **Offline changes keep their own time:** a tag change made offline is sent with the time it was made, as `tagsChangedDateTime` in the body of `POST /api/notes`, `PUT /api/notes/:id` or `PUT /api/notes/:id/lifetime`. The server uses it if it's a valid time that isn't in the future; otherwise it uses its own time.
  - Online changes don't send it, so the server's time is used.
  - If several offline edits are merged into one change, the time is that of the latest edit that changed the tags.
  - A note created offline gets its offline creation time, or the time of a later offline tag change made before it was sent.
  - The server still only counts a real change, so tags changed offline and then changed back keep the old time.

### Tag sort order
- **Stored as the list order:** a category's tag order is simply the order of its `tags` list in the save-file. No new field is needed, and the save-file stays version 2. Existing categories are already in creation (id) order, so they keep their current order until someone changes it. Tag ids no longer say anything about order.
- **Server:** saving a category keeps its tags in the order sent; it no longer sorts them by id. New tags get the next ids as before, wherever they sit in the list.
- **Editing page:** each tag row has, after its text box, an up arrow (`fa-arrow-up`) and a down arrow (`fa-arrow-down`), then the bin. They're the same 24px icon buttons as the bin, labelled "Move up"/"Move down" with the tag's name for screen readers.
  - Clicking one swaps the row with the one above or below. The first row's up arrow and the last row's down arrow are greyed out.
  - New, not-yet-saved rows can be moved too. "Add tag" still adds its row at the bottom.
  - Like renaming and deleting, nothing changes until Save, and Cancel discards a new order.
  - After a move, the focus stays on the same arrow (now on the moved row), so pressing it again keeps moving the tag.
- **Where the order is used:** everywhere tags are listed in a category's order:
  - the new-note, editing and long dropdowns, and the filter row and tab editor check-lists;
  - the full-tag-list pills and the selected notes' pills;
  - the pills on notes, and the tag pills on the settings page's category and tab lists.
  - A note's own `tagIds`, and a tab's filter tags, are also saved in this order, though nothing depends on that.
- **Lifetime:** the built-in Lifetime category's order is fixed (New, Active, Waiting, Archived, Bin) and can't be changed.
- **Live updates:** another page sees the new order after Save, as with other category changes. An open new-note selection keeps its chosen tags; only their display order changes.

### Tags on the notes page
- Each note shows its tags as small pills under the title, showing the tag name only.
- Under a tab whose own filter allows just one tag in a category (single-select, multi-select including "Shared with me", or Lifetime), that tag's pill is left off the notes, as it only repeats the tab. Other tags from the same category (in a multi-select one) still show. If the tab's filter allows more than one tag in that category, the pills show, since they say which of those tags each note has. Pills from categories the tab doesn't filter on, and from the additional filters, always show.
- Under the title text box there is one dropdown per category, with no visible title. Every dropdown is the app's own button-and-list control, not the browser's built-in dropdown, so single- and multi-select look and behave alike (and the app controls which inputs they respond to).
- The button shows the chosen tag names, or the category name in grey when no tag is chosen. Hovering shows the category name (useful once a tag is chosen), and screen readers announce it as the button's label.
- Single-select: the list shows the category name first (meaning no tag), then the tags, with the chosen one marked. Choosing an option replaces the previous choice and closes the list.
- Multi-select: the list is a check-list of the tags; it stays open while ticking, and closes when clicking elsewhere or pressing Escape. Scrolling elsewhere only closes a list if it moves the dropdown's button (the list is placed beside it), so the note list jumping to the bottom when a filter is ticked doesn't close it.
- **List size:** an open list (in every dropdown and check-list) shows up to 15 rows before it scrolls.
  - It opens downwards if the whole list fits there. Otherwise it opens towards the side of the button with more room, which is upwards from the new-note area at the bottom.
  - It's never taller than the room on that side, leaving 8px to the window's edge, so in a short window it shows fewer rows and scrolls.
- After a note is added, the dropdowns keep their selections until the page is reloaded. A category added on another page appears as a new dropdown with no tag chosen.
- If there are more dropdowns than fit, the new-note area scrolls inside itself (see New-note area in [notes.md](notes.md)).
- The text in the new-note dropdowns (their buttons and the lists they open) can't be selected, so a drag or long press doesn't highlight it.
- The buttons (Add/Update, Cancel, Clear, long) have their own column at the right of the area. The text box or canvas, any message, and the dropdowns (or the pills in full-tag-list mode) share the column to its left, so the dropdowns and pills start straight under the title rather than below the last button. The title text box is 40px high, the same as the Add button beside it.
- **How the buttons stack:** always at least two columns (the room for two is kept even when fewer buttons show, and while the area shows a long note's tags, when the columns are empty: see [long-form.md](long-form.md)). The core buttons come first: Accept or Add/Update, Cancel while editing, Clear while the canvas shows (with notes selected in edit-order mode: Accept, once a pill has been clicked, and Cancel, with no extras). Then the extra buttons, in order of priority: microphone (see [voice.md](voice.md)), Create long note (or Convert to long note while editing), Clear (typed notes only, see below), due date, and, side by side only, Reorder notes (see [tabs.md](tabs.md)). While a long note is open, Clear comes first, before the microphone, as it's the way back to the long note's tags. Each is only offered where it applies (e.g. no microphone with the canvas).
  - **Clear (typed notes):** adding a typed note (not editing one, where Cancel is, and not with the canvas, where Clear is a core button) has a Clear button (`fa-delete-left`, "Clear", the same as the canvas's) that empties the title box, as the canvas's empties the canvas. It stops any listening (see [voice.md](voice.md)), clears a saving error, and leaves the focus in the box; with a long note open, it goes back to the long note's tags instead. It's always clickable, even with the box empty (only not while saving).
  - **Collapsed area (below 180px):** two columns, each as many high as fit (40px each with 2px gaps, inside the area's border and padding): three at the standard 150px (so six buttons), two from about 102px (four), one below that (two). The core buttons always show; the extras fill the room left, down the first column then the second, highest priority first, so as the area is made shorter the lowest priority goes first. Adding a typed note at 150px: Add · Microphone · Create long note, then Clear · due date (side by side, then Reorder notes). If there are more buttons than room, they're dropped as above (on a wide window, see below).
  - **Collapsed area on a wide window:** when the window is wide enough that the area's form (at most 48rem, centred) no longer fills its width, every extra that applies shows, as in the expanded area. Those that don't fit in the two columns go on into more columns to the right, and the form widens by those columns (42px each) into the spare room at the sides, so the title box or canvas keeps its width. On a narrower window (a phone, a portrait tablet, or a side-by-side column) the extras are dropped as above.
  - **Expanded area (180px or taller):** every extra that applies, up to five high in a column at the tall height (208px of about 230px), wrapping into the next column (there are always at least two). Six is the most there can be: adding a typed note shows Add, microphone, Create long note, Clear and due date (side by side, then Reorder notes); editing a typed note shows Update, Cancel, microphone, Convert to long note and due date (with Reorder notes side by side, greyed out). Stylus mode adds Clear to Add, long and due date, and editing a handwritten note shows Update, Cancel, Clear, Convert to long note and due date. The microphone is never shown with the canvas.
- Changing tab resets every dropdown (see "Tabs on the notes page" in [tabs.md](tabs.md)); adding a note still keeps the selections.

### Pills or a dropdown, per category
Each category in the add/edit-note area can be toggled between pill mode (every tag as a pill, as described below) and dropdown mode. The dropdowns always appear above the pill lists.
- **Collapse:** in pill mode, an outline circle-minus button just after the category's name shows it as a dropdown. Tapping the name does the same: the name and the icon are one button ("Show Area as a dropdown").
- **Expand:** in dropdown mode, an outline circle-plus button just right of the dropdown shows it as pills again ("Show Area as pills").
  - Font Awesome's outline circle-plus and circle-minus are Pro icons, so the app draws its own (`client/src/icons.ts`): the free outline circle with a plus or minus of rounded bars, in the same style.
  - Each icon is 20px in a 24px button, with a visible gap of 3px after the name or the dropdown.
- **Starting state:** every category starts as pills, new categories too. What's stored is the categories shown as dropdowns.
- **Remembered per tab on this device:** in local storage under `nwsnotes.collapsedCategories.<tab id>` ("all" for All), like the filter row's choices.
- **The same for adding and editing a note, in both area heights.** Both modes share the same choices, so switching keeps the chosen tags. The tab's rules apply either way.
- **Not changed:** the selected notes' pills (edit-order mode) still show every category as pills (it needs the "some notes have it" state), and the Parent line stays the last line, at every height. A long note's tags, shown in the add area while it's open, use the same pills or dropdowns (see [long-form.md](long-form.md)). In stylus mode, finger taps on the plus and minus buttons are ignored while the canvas is showing, like the other add/edit controls.

### Full-tag-list mode
The expanded area. It no longer decides between pills and dropdowns (see above): it makes the area taller, shows all its buttons (long, convert, due date; the collapsed area shows only those that fit, see "How the buttons stack"). The Parent line shows at every height.
- **Toggle:** a 24px round button centred on the divider between the note list and the add/edit area, with a chevron pointing up (expand) or down (collapse). It responds to touch as normal. The mode is remembered on this device in local storage, like stylus mode. **Expanded by default:** a device that has never used the toggle shows the expanded area (the tag pills), so new users see their tags straight away; one that chose to collapse it stays collapsed.
- **Size:** in full-tag-list mode the add/edit area is 250px high instead of 150px, and the list shrinks to match.
- **Dragging the height:** the divider can be dragged up or down with a mouse or stylus (not a finger) to make the area any height, from 60px up to leaving the list 120px. Arrow keys on the focused divider change it 10px at a time. Let go within 8px of 150px or 250px, it snaps to that standard height. The height is remembered on this device (`nwsnotes.addAreaHeight`, empty at a standard height, which is still `nwsnotes.fullTagList`). It can't be dragged with a handwritten long note open or while notes are selected, like the toggle.
  - **Expanded from 180px:** at 180px or taller the area is in full-tag-list mode (all its buttons, and only the pills scrolling); below that it's laid out like the collapsed area, whatever its height. At 180px the four buttons fit in one column; if more than fit, they wrap into another column.
  - **The chevrons:** at 150px, one up chevron ("Show all tags") goes to 250px; at 250px, one down chevron ("Show tag dropdowns") goes to 150px. Below 150px, one up chevron goes back to 150px; above 250px, one down chevron goes back to 250px. Between the two, an up and a down chevron side by side go to 250px and 150px.
- **Scrolling:** the area itself never scrolls. The text box or canvas, any message under it, and the buttons stay put. If the pills don't fit, only the pills scroll up and down, in the space under the text box and beside the buttons.
  - The pills' space reaches right down to the bottom of the page, with no padding under it. A little space under the last pills is part of what scrolls, so it's only seen once they're scrolled to the end.
  - The dropdowns scroll with the pills; their lists are placed on the window, so the scrolling strip doesn't cut them off.
  - The collapsed area (below 180px) scrolls the same way: the text box and buttons stay put and only the tags scroll. The one exception is the canvas (stylus mode, or editing a handwritten note) in the collapsed area, which may be too short for it: there the whole area scrolls.
- **Layout:** the text box or canvas stays at the top, with the buttons in their column to its right; under the text box or canvas, the dropdowns' row (if any), then each category in pill mode gets its own line: its name in small grey text, then all its tags as pills. Lifetime isn't shown.
- **Pills:** a chosen tag is dark (accent green, white text); an unchosen tag is light (the usual pill colour). Tapping toggles it. In a single-select category, choosing a tag unchooses the others, and tapping the chosen one clears it.
- **Tab rules:** a tag the tab's filters lock in shows dark with a padlock and can't be turned off. In a single-select category where the filters require one of several tags, the other tags are greyed out and can't be chosen. Add shows the same "Choose a … tag" message if a required tag is missing. While editing a note there are no restrictions, as with the dropdowns.
- It works the same when adding and when editing a note.
- **Stylus mode:** finger taps on the pills are ignored whenever the canvas is showing, like the other add/edit controls.

### Selecting notes (bulk tag editing)
Selecting notes is part of edit-order mode (see "Edit-order mode" in [notes.md](notes.md)), on one tab. There's no separate list-check button any more. ("Multi-select" elsewhere in these specs means this.)
- **Turning it on:** the filter row's edit-order button turns edit-order mode on, and with it notes can be selected. Its tooltip says "Edit order and select notes". It can be turned on only when edit-order mode can (no note or long note being edited, online, not a whiteboard).
- **Side by side:** edit-order mode is only for ordering there; notes can't be selected. Turning side by side on while notes are selected (with no pills clicked) unselects them.
- **Turning it off:** "Finish ordering" ends edit-order mode, discarding any selection. Once a pill has been clicked or a parent chosen, "Finish ordering" is greyed out with the hint "Accept or cancel the tag changes first".
- **Selecting notes:**
  - In edit-order mode every note in the list shows a circle at its left, before its grip: `fa-circle` when unselected, `fa-circle-check` (accent colour) when selected.
  - Tapping a note row, or its circle, toggles it, anywhere but its grip, its caret and its "Move to top" / "Move to bottom" buttons, which work as usual. Any listed note can be selected, long notes included. Links in titles aren't links, and the New pill and long-note pills are plain, so a tap on them selects the note.
  - **Not while a new note is being written:** with text in the title box or ink on the canvas, tapping a row (or "All") selects nothing and a notice says "Add or clear the new note first."
  - Once any pill has been clicked, or a parent chosen, selection is locked: the rows stop responding and the circles are dimmed.
  - Switching tab unselects every note. Escape unselects them too (the same as Cancel, below), unless it's closing the Parent pop-up or cancelling a drag.
- **The add area:** with no note selected, it adds notes as usual. Once a note is selected, the title box or canvas and the usual buttons give way to the selected notes' pills, with Cancel (`fa-x`, "Unselect the notes") as the core button, and Accept above it once a pill has been clicked. Cancel unselects every note and discards the pill clicks, leaving edit-order mode on. The area's height can't be changed meanwhile.
- **While notes are selected, the page is partly held still:** the expand/collapse carets are greyed out, and Undo is greyed out. Once a pill has been clicked or a parent chosen, the tabs and the account menu's Settings are blocked too, as during an edit (and Back and Forward do nothing), so the selected notes can't disappear from the list. Before that, the tabs work, and dragging a note onto a tab works as usual in edit-order mode.
- **The filter row** in edit-order mode keeps its filters as they are, but hides its dropdowns, "reset filters" and search. In their place are two small text buttons, "All" and "None", then the Lifetime buttons ("Waiting → Archive (N)", "Archived → Bin (N)"; see [notes.md](notes.md)).
  - "All" selects every note listed (the notes in the tab, as narrowed by the filters), and "None" unselects them all.
  - Like tapping rows, they only work until a pill has been clicked or a parent chosen. Then they're greyed out, with the hint "Selection is fixed once a tag has been clicked".
  - **The Lifetime buttons with notes selected** count and change only the selected notes among the listed ones (e.g. "Waiting → Archive (2)" for two selected Waiting notes, with the tooltip "Archive the selected Waiting notes"); a button with none of the selected notes to change isn't shown, nor is "No permission to move to bin". They're greyed out once a pill has been clicked. After one is used, the notes are unselected.
- **Pills:**
  - Each pill shows whether all, some or none of the selected notes have that tag: chosen (dark), partly (a pale accent tint with an accent border, announced as "mixed"), or not chosen (light).
  - **Clicking:** a not-chosen or partly pill becomes chosen, and a chosen one becomes not chosen. Each click marks that tag as one to change.
  - **Single-select categories:** choosing a tag also makes the category's other tags not chosen, all counting as clicked. Unchoosing the chosen tag just removes it.
  - **Tab rules:** a tab's locked and required tags don't apply here, as when editing a note. Notes may leave the tab after Accept.
  - **Stylus mode:** the canvas is hidden while notes are selected, so finger taps work normally on the pills, the buttons and the note rows.
- **The Parent line:** after the categories, as when adding a note, but only when there's at least one long note to choose (see [long-form.md](long-form.md)). Its one pill shows the selected notes' parent: its title, or "(none)", when they all share it, and "(mixed)" when they differ.
  - Tapping it opens the Parent pop-up. The selected notes, and every note inside them, are greyed out there, as a note can't go inside itself.
  - Setting a parent (or unticking everything, for none) shows it on the pill, makes Accept appear and locks the selection, as clicking a pill does. Every selected note will go inside that parent, or be taken out of its parent for none.
  - Left untouched (including "(mixed)"), each note keeps its own parent.
- **Accept** (`fa-check`, accent colour, "Accept bulk tag updates") appears above Cancel once any pill has been clicked or a parent chosen.
  - It sends `PUT /api/notes/bulk-tags` with `{ noteIds, addTagIds, removeTagIds, parentId }`: the clicked tags that ended chosen are added, and the clicked tags that ended not chosen are removed. Untouched tags, including partly ones, are left as each note has them. `parentId` is sent only when a parent was chosen: a long note's id, or `null` for none.
  - The server checks the ids, applies everything in one save (one History entry, so one Undo puts tags and parents back), and tells other pages to reload. A parent must be one of the user's own long notes, and not one of the notes or a note inside them: otherwise nothing is changed and the error says why. Adding a single-select tag removes that category's other tags from the note. Lifetime tags can't be sent, and each note's Lifetime isn't touched.
  - **On success:** the notes are unselected (edit-order mode stays on), the list shows the new tags, and a short notice says "3 notes updated."
  - **On failure:** the selections and clicks are kept, and the error shows in the area.
  - **Offline:** Accept is greyed out until the connection is back. Edit-order mode, which otherwise ends when the connection drops, waits until the changes are accepted or cancelled.
