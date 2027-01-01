# Tabs, filters and search

## Tabs

A Tab is a definition of a filter; when viewing a Tab you only see the notes that match the filter.

A Tab has the following attributes:
Name: unique string, max length 20 characters.
Categories: an array of structures, each containing a category id and one or more tag ids.

The Settings page will have a new section "Tabs".  This allows Tab definitions to be added, edited and deleted.  WIthin the section will be a list of existing tabs, and a button to create a new tab.
Existing tabs should show their name and the associated tag ids (rendered as pills the same as for notes in the Notes page).
When a tab has a filter that includes more than one possible tag for a particular category, any tags in that category should still show as pills under each note title in the list.
When creating or editing a tab, dropdowns for all the Categories are shown, the same as the dropdowns shown when adding a new Note.
After the user begins to add or edit a tab, there should be "Save" and "Cancel" buttons.

When the browser window is too narrow, the rightmost tabs are replaced with an ellipsis button (fa-ellipsis).  Tabs that don't fit well in the limited width are hidden; clicking the ellipsis opens a dropdown listing all of the hidden tabs.  The user can click on one of those tabs: it becomes selected and appears in the visible list of tabs, bumping the previous rightmost visible tab so that it is no longer visible but instead appears in the ellipsis dropdown list.

### Note counts on tabs
A new on/off setting shows each tab's note count alongside its name, e.g. "All (153)". When it's on, the minimum tab width goes up to 95 pixels.
No tab should be narrower than 75 pixels; tabs that would be narrower than that go into the ellipsis dropdown.

The first Tab should be called "All" and should have no filters.  This Tab cannot be edited or deleted.

Tab definitions should be stored in the same json file as notes and Category definitions.
Tab updates should cause other instances of the website to reload their data.

On the Notes page, towards the left of the header strip, the tabs should render.  They should be styled similarly to the tabs at the top of a typical web browser.  One tab is always selected - the All tab is selected when the page first opens.

Clicking on one of the Tabs causes that tab to become selected and appear to be in the foreground.
The only notes that are shown on the page are the notes that match the filter for the currently-selected Tab.  For each Category specified in the Tab definition, a note matches the filter if the note is tagged with at least one of the Tags in that filter definition Category object.
Notes that are "filtered out" remain in the system, they are just hidden.  They will be shown again when one of the other Tabs is selected.  The All tab will always show all notes.

When the currently-selected Tab has a Category filter containing a single Tag: the new-note area should have that one Tag automatically selected in the corresponding dropdown.  It should not be possible to change this selection.
Changing tab should cause all new-note dropdowns to reset, either to "unselected", or to the single value from the corresponding Tab Category filter.

### Tabs on the left

Tabs can appear down the left-hand side of the main screen as well as along the top.
Each Tab has a new setting, "Top" or "Left". When editing a Tab, there is a toggle-switch to switch between these 2 settings. The All tab can also be set to Left.
Tabs set to "Left" appear down the left-hand side of the notes list screen, ordered from top to bottom.
Layout: the top tab strip stays at the top. The left tab strip runs down the side, from under the top tab strip all the way to the top of the new-note section. The dynamic tab filter dropdowns (the second header row) stay where they are, but the row is no longer full-width: it loses a bit on the left for the left tab strip.
The left tab strip is narrow: 40 pixels wide, the same as the height of the top tabs bar. While the left strip is visible, the first tab in the top bar starts further right, so that a selected top tab's white background lines up with the note list beside the strip.
The names of tabs on the left strip are in vertical text, reading from bottom to top: the same as regular text rotated 90 degrees to the left. Long tab names are truncated (on one line) rather than wrapping to a second line.

### "Not" tags in tabs

When defining a tab, a tag can be crossed as well as ticked, as in the Properties dropdown: a second click on a tag turns its tick into a cross, and a third clears it. The tab then leaves out notes with a crossed tag.

### Tabs limited to parent notes

A tab can be limited to the children, grandchildren (and so on) of one or more chosen parent notes. When editing a tab, the existing Parent pop-up is used to choose them: any long note, the user's own or one shared with them. The parent notes themselves are shown in the tab too. With several, a note under any of them is shown. The tab's tags and properties still apply on top. New notes added on the tab go inside its first parent note.

### Additional Tab filters

Underneath the main "Tabs" header, a second header area is shown within the tab but above the list of notes.  This second header area should not scroll with the notes.
The second header area should show a set of dropdowns, one for each Category that is not specified in the Tab definition. These dropdowns behave the same way as when defining a Tab.
At the top of each of these dropdowns, in small text, there should be a "select all" link. Clicking it ticks all of the tickboxes in that dropdown.
When any of these dropdowns has selections in it, or a search is active, the background of the second header area should become bright yellow, to make it clear that this tab now has some dynamic filters applied.
When a selection is made in any of these dropdowns, the notes shown in the list should be filtered using these selections in addition to any filtering from the Tab definition, using the same filtering logic as in the Tab definition.
The selections within the dropdowns should be saved into Browser Local Storage.  The selections should be linked to the Tab in which they were made. The next time this tab is opened on this device, the same selections that were there the last time should be preselected.
In each of these dropdowns, the list of options should contain each Tag name in this category.  After each tag name, in brackets, there should be a number showing how many notes would be visible after updating the filters if this tag were to be selected.  At the bottom of the list of options should be one unselectable option, with text "TOTAL: n", where n gives the number of notes currently shown.
Just to the right of these dropdowns (i.e. not all the way to the right of the screen), there should be a "reset filters" button (same size as edit/archive/reinstate) (using icon fa-reply-all).  Clicking this button should clear the selections from all the dropdowns so that the Tab then shows notes filtered just by the Tab definition, and close the search (clearing its words), as the Conversation page's "Clear filters" does.  This reset filters button should only appear / be visible when any of the dropdowns have had any tags selected, or words are typed in the search box.

### Search

To the right of the "reset filters" button (in the second header area showing the additional tab filters) there should be another icon button for search.
Clicking the search button causes it to become selected / active, clicking again causes it to become deselected / inactive.
Whilst the search button is active, the second header area is extended vertically downwards to make space for a new single-line textbox - the search box.
If any text is typed into the search box, the list of notes shown in the main area is additionally filtered just to show notes where the title contains the text typed (case insensitive).  This also causes all notes with a title image (i.e. no title text) to become hidden.

## Agreed technical decisions

### Tabs
- Shared type: `Tab { id, name, categories: { categoryId, tagIds, notTagIds? }[], properties?, parents? }`, checked by a shared function used by both the website and the server, like categories.
- **Similar notes while typing:** each tab can also have `similarNotes: true`; see [similar-notes.md](similar-notes.md).
- **"All" is built in:** it isn't stored, always comes first, has no filters, and can't be edited or deleted. No other tab can be called "All".
- **Ids:** a new tab gets the highest existing tab id + 1, starting at 1, like categories. Ids are only for the app's own use.
- **Names:** trimmed, can't be empty, at most 20 characters, and unique ignoring upper/lower case.
- **Spoken names:** each tab can also have an optional `spokenName`, an easier name to say when adding notes by text message. Its rules, and the extra check it adds to names, are in "Spoken names" in [text-messages.md](text-messages.md).
- **Filters:** each entry names an existing category and one or more of that category's tags, and no category can appear twice. A tab needs at least one tag, property or parent note in total; otherwise it would just repeat "All".
- **Properties:** a tab can also use the filter row's Properties rules (Long, Has a parent note, Has any child notes, Due date set, Due today, Overdue), stored as `properties`: a ticked rule's id, or a crossed one's negative, in the dropdown's order. Missing when none are used. Unknown rules, or a rule given twice, are refused.
- **Matching:** a note is shown when, for every category the tab lists, it has at least one of that entry's tags. So categories combine with "and", and tags within one category combine with "or". If the tab uses Properties, the note must also match them as the filter row's dropdown does: one of the ticked rules (if any), and none of the crossed ones. The filter row's own Properties then narrow the tab's notes further. Tab counts, side-by-side columns, child-note counts and the tab summary email all follow the tab's properties.
- **Order:** "All" first, then tabs in the order they were created. No reordering for now.
- Deleting a tab never changes any notes.

### Tab editing
- The settings page has a Tabs section listing "All" (not clickable, marked "Always shows every note") and then each tab's name with its tags as pills, plus an "Add tab" button.
- Adding and editing use the same page, at `/settings/tabs/new` and `/settings/tabs/<id>`, so the back button works. It has a name text box and one dropdown per category, like the new-note dropdowns, except that every one is a check-list (even for single-select categories), as a tab can match any of several tags from one category. After them is a Properties dropdown, which works like the filter row's: each box ticks, then crosses, then clears. The settings list shows a tab's properties as amber pills after its tags ("Due date set", "not Long").
- "Save" and "Cancel" work as for categories. Editing an existing tab also has a "Delete" button, which first asks "Delete the tab "<name>"?".
- If another page saves the same tab while it is being edited, the last Save wins. An open edit form isn't changed by live updates.
- **"Create Tab for this Tag":** when editing a category with Multi-select not ticked, each tag with a name that no tab's filters include (a new tag too) has a small link (0.8rem, the accent colour, underlined) under its name box. Clicking it first saves the category as it is on the page, exactly as Save does (the same checks, and the same "Delete the tag…" or "Change to single-select?" question first, where Save would ask; cancelling that saves nothing and makes no tab). Then it makes a tab (`POST /api/tabs`), named the same as the tag, whose only filter is that tag. The page stays open, showing the tags as saved, and the link gives way to 'Saved the category and made the tab "<name>".'. It isn't offered for "Shared with me", Lifetime, or a new category. The tab's name is checked before anything is saved: if the tab can't be made (a tab already has that name, the name is over 20 characters, or there are already 40 tabs), nothing is saved and it says why under the link, e.g. 'The tab wasn't made: There is already a tab called "Work".', until the name is changed. If the category is saved but the tab then fails, it says "The category was saved, but the tab wasn't made: <reason>".

### Tabs on the notes page
- The tabs sit at the left of the header, styled like browser tabs: the selected tab looks to be in front, joined to the note list below; the others look behind it. Each tab has 0.3rem of padding at its left and right.
- **Size:** the header is 40px tall (on the settings pages too). The tabs are 36px tall, with a 4px gap above them, and their names are 0.9rem. The stylus icon stays a 40px square, and the account button 40px tall (and at least as wide), filling the header's height. The header has no padding on its right, so the account button reaches the right-hand edge of the screen (on the notes page; see [users.md](users.md)).
- **Too many to fit:** all tabs shrink equally so they fit in the header, and names that no longer fit are cut short with "…". Hovering a tab shows its full name. The icons on the right of the header keep their space.
- **Note counts on tabs:**
  - **Setting:** a "Tab counts" on/off switch at the top of Settings, with Stylus mode and Columns. Off by default. Remembered on this device in local storage, like them.
  - **What shows:** while it's on, every tab's name is followed by its count in brackets, e.g. "All (153)", "Work (12)", "Home (0)": in the top strip, the left strip (in the same vertical text) and the "…" menu.
  - **What's counted:** the notes the tab's own filters show, as when it's opened with nothing ticked in the filter row and no search. Bin notes count only if the tab's own filters include Bin. The filter row and search never change the counts, so they stay steady while filtering. They update straight away when notes change, here or (by live update) elsewhere.
  - **Long names:** only the name is cut short ("…"); the count always shows, e.g. "Very long na… (12)".
- **Show in hierarchy:**
  - **Setting:** each tab's own, "All" included: a "Show in hierarchy" switch on the tab's page in Settings (Settings -> Tabs -> the tab), below "Where the tab shows", with the hint "Lists each child note under its parent, indented. While you're editing the order, drag a note sideways to put it inside another note or take it out." Off by default. Saved with the tab, so every device shows it the same: a stored tab's `hierarchy` field (only `true` is stored; sent with the rest of the tab to `POST` and `PUT /api/tabs`), and for "All" the `allTabHierarchy` setting in the database's `meta` table (in `GET /api/notes`; set with `PUT /api/tabs/all`, `{ "placement": ..., "hierarchy": true }`). Changing it for "All" is a change in the History ("Turned Show in hierarchy on for the All tab"), so going back undoes it. There's no button for it in the filter row. (It used to be a filter-row button remembered on each device; those device settings are no longer read.)
  - **Side by side:** each column follows its own tab's setting.
  - **Order:** while it's on for a tab, its notes list lists each note's child notes straight under it, among themselves in the usual order, each followed by its own children, and so on. Notes with no parent in the list stay where they usually are.
  - **Gaps:** a note whose parent the list doesn't show goes under its nearest ancestor the list does show (its parent's parent, and so on); with none shown, it's at the top level.
  - **Indent:** a child note's title and pills are indented 1.5rem for each level (a grandchild 3rem, and so on). Its buttons and date stay where they are.
  - **Edit-order mode (reordering a tree):** the list stays a tree (collapsed notes stay collapsed), and dragging a note sets its parent as well as its place. The same in the one-tab list and in each side-by-side column whose tab has Show in hierarchy on (a column without it stays flat). To move a note anywhere regardless of the tree, turn Show in hierarchy off for the tab.
    - **What moves:** the note and every note inside it, which aren't listed while it's dragged and stay inside it.
    - **Up and down** chooses the gap, as in a flat list. **Sideways** chooses the level within the gap: every 40px the dragged note is moved right of where it was picked up (its row's left edge against the list's) is one level deeper, left one shallower, from the level it had when picked up. It snaps to the nearest level the gap offers.
    - **The levels a gap offers:** from the level of the note below the gap (nothing shallower, which would split the tree) to one level inside the note above it if that's a long note (only long notes hold notes), or that note's own level if not. So a gap below a note two levels in, above a top-level note, offers three: the top level, inside the first note's parent, and inside the note above's parent, or inside the note above itself if it's long. At each level the note goes inside the nearest note above the gap at the level above.
    - **The gap:** a faint dashed line at the indent of each level it offers; the chosen level is a solid box (accent outline) from its indent, joined by an elbow to the note it will be inside, with a label on the gap's top edge, over the dragged note: 'Inside "Holiday plans"', or "Top level".
    - **Who can go where:** your notes can't go inside someone else's; a note shared with you can only go at a level where it stays inside the same note (moving it among its siblings). A gap with no level allowed says "Can't go here" in red, and letting go there shows why as a notice.
    - **Parent:** the note shown above it at the level above, or none at the top level. A note shown inside the same note as before keeps its own parent, even one the list doesn't show (see Gaps).
    - **Order:** straight after the note before it at its level inside the same note, or failing that straight before the note after it; with neither listed, after the notes already inside its new parent (a collapsed note's hidden ones too: a note dropped inside a collapsed note becomes its last), or straight after the parent if it has none.
    - **Sorted tabs:** each parent's notes still go by the sort, so a note dropped among another group's notes goes to its own group's place.
    - **Move to top / Move to bottom:** among the notes inside the same note (greyed out when it's already first or last of those).
    - **Saving:** one change, one History entry and one undo step: `PUT /api/notes/order` with `parent: { noteId, parentId }` (null for the top level) saves the new parent with the order ('Moved "Garden ideas" under "Hotels"', or 'Took … out of …'), replying with the note as well as the order; only your own notes, inside your own. Dropped into another side-by-side column, `PUT /api/notes/:id/tab-move` takes `parentId` the same way, saved with the tags and the order ('Moved "Old invoice" to tab "Home", and moved it under "Holiday plans"'). When the parent doesn't change, only the order is saved, as for a flat list; when nothing changes, nothing is saved.
    - **Tests:** `hierarchy.spec.ts`, `side-by-side.spec.ts`; the levels and the order are worked out in `shared/src/treeDrop.ts` (`shared/test/treeDrop.test.ts`).
  - **Collapsing:** each note with notes under it in the list has a caret button (`fa-caret-down`) left of its title; the other notes keep that space, so titles at the same level line up (only while some note has one). Clicking it turns it to `fa-caret-right` and hides every note under it, all the way down; clicking again shows them. Either way the note stays where it was in the list's view (the list doesn't jump to the bottom, as it does when notes are added). It's greyed out while a note is being edited or in multi-select.
    - **In the Long filter:** a collapsed note shows a grey tick (whatever its own tick), and its options there start folded each time the list opens. Clicking the grey tick shows its notes again, like the caret (the note staying where it is in view); the box then shows its own tick (normally none). "clear selection" and "reset filters" clear collapsed notes too, and they count as the row filtering (the reset button shows). A grey tick also gives the Long dropdown its thick black border, as a ticked option does.
    - **Remembered** with the row's other choices for the tab, on this device (`nwsnotes.extraFilters.<tab>`, under the made-up id -1002), so it comes back after switching tabs or reloading. It only applies while Show in hierarchy is on.
    - A note added inside a collapsed note gets the notice "Note added, but it's inside a note whose notes are hidden."
    - **Side by side:** each column whose tab has Show in hierarchy on has the carets too, working the same way (the note stays where it was in its column's view, and the column doesn't jump to the bottom). Which notes are collapsed is kept for each tab, and it's the same as the one-tab list's (stored with the tab's filter-row choices, below): a note collapsed in either view is collapsed in the other, and in every column showing that tab. Collapsing a note side by side therefore leaves the tab's filter row filtering (its reset button shows) when it's shown on its own.
  - **Tests:** `hierarchy.spec.ts` (side by side: `side-by-side.spec.ts`).
  - **The tree** is worked out by `hierarchyTree` in `shared/src/hierarchy.ts`, for the notes page and the Conversation's voice commands, which move through it a level at a time (see [conversation.md](conversation.md), "Show in hierarchy").
  - **Width:** while it's on, no top tab is narrower than 95px (instead of 75px), so fewer may fit before the "…" menu.
- **Tabs menu:** no tab is narrower than 75px (95px with tab counts on; both were 20px less before tabs could show the sharing icons, see [sharing.md](sharing.md)). When the tabs can't all fit at that width, the app shows as many as fit, sharing the space, and puts the rest in a menu.
  - How many fit is worked out from the tab strip's actual width (measured whenever it changes), with no breakpoints.
  - The menu opens from a narrow "…" button (`fa-ellipsis`) in the last place on the right. It's a list like the tag dropdowns, with each hidden tab's full name, in the tabs' usual order.
  - Choosing a tab there selects it and closes the menu.
  - A menu tab that doesn't fit has its tabs listed here in its place, and no item of its own (see "Menu tabs").
  - **The selected tab is always shown:** if it's one that wouldn't fit, it takes the last shown place, and the tab normally there moves into the menu. After a resize the tabs are worked out again from their usual order, with this same rule.
  - "All" comes first, so it stays visible, unless only one tab fits at all.
  - While a note is being edited (or in multi-select), the "…" button is greyed out like the tabs.
  - The menu closes on a click elsewhere, Escape, or a resize.
- **Selected tab:** "All" is selected when the page opens or is reloaded. The selection is kept while moving around the app (e.g. to Settings and back). If another page deletes the selected tab, "All" is selected; if it edits it, the filter updates straight away.
- Only notes matching the selected tab are listed; an empty result shows "No notes in this tab yet." Changing tab scrolls the list to the bottom.
- Tabs respond to touch in stylus mode too; the touch-ignoring rule only covers the new-note controls.
- While a note is being edited, the tabs can't be changed: they look greyed out, and hovering explains "Finish or cancel the edit first".
- **New-note dropdowns under a tab,** for each category the selected tab lists, so that new notes always match the tab and stay visible:
  - *One tag in the filter:* that tag is chosen and locked. For a single-select category the whole dropdown is locked. For a multi-select category the tag is ticked and locked, and other tags can still be ticked.
  - *Several tags in the filter:* one of them must be chosen. A single-select dropdown offers only those tags, with no "no tag" option. A multi-select dropdown offers all the category's tags (extra tags don't stop the note matching), but at least one of the tab's tags must be ticked.
  - "Add" with a required tag missing shows "Choose a <category> tag: this tab only shows notes with one."
  - Categories the tab doesn't list work as before.
- Changing tab resets every dropdown: to no tag, or to the locked tag for one-tag filters.

### Crossed ("not") tags
- **Stored** in each category's entry as `notTagIds` (missing when none), next to the ticked `tagIds`, which can then be empty. (Properties store a cross as a negative id, but Lifetime's tags are already negative.) `validateTab` puts both in tag order, refuses a tag given twice (ticked and crossed included) or from another category, and an entry with neither.
- **Matching** (`noteMatchesFilters`): in each category, a note must have one of the ticked tags, if any are ticked, and none of the crossed ones. So a category with only crosses also passes notes with none of its tags. Any category can be crossed, single-select, Lifetime and "Shared with me" included. Bin notes stay hidden unless the tab ticks Bin: crossing other Lifetime tags never shows them.
- **Tab editor:** the category dropdowns are tri-state check-lists like Properties (empty, ticked, crossed, empty). A crossed tag shows as "not <tag>" on the dropdown's button. Lifetime's crossed tags are held as their (positive) negations in the editor; within one category that's never ambiguous.
- **Settings list:** crossed tags are pills among the ticked ones, in tag order, struck through (read as "not <tag>").
- **Filter row:** a category the tab ticks tags in is left out, as before. A category the tab only crosses keeps its dropdown, without the crossed tags; its ticks then narrow the list as usual, as well as the tab's crosses.
- **New notes (add area):** crossed tags are greyed out in the dropdowns and pills (hint: 'the "<tab>" tab hides notes with this tag'), and never chosen, even if left over from another tab. A category with only crosses doesn't require a tag. While a long note is open, its child notes aren't limited (as with the tab's other rules).
- **Text messages and Alexa:** a note gets the tab's first ticked tag in each category, as before; crossed tags are ignored. "That tab doesn't show New notes" also covers a tab crossing New (`filtersShowNew`).
- **Dragging onto a tab:** `tagsForTabMove` also takes off the tags the tab crosses. A crossed Lifetime (with none ticked) becomes Active, or Waiting, or Archived, the first not crossed.
- **Deleting a tag or category, or a shared tag no longer shared,** takes it out of crossed tags too (`filtersWithoutTags`); an entry left with neither is dropped.
- **Tests:** `tab-not-tags.spec.ts`; `noteMatchesFilters` and `validateTab` in `shared/test/validation.test.ts`, `tagsForTabMove` in `shared/test/notes.test.ts`.

### Parent notes on tabs
- **Stored** as `parents`: long notes' ids, in the order they were added (the first is new notes' parent). Missing when none. `validateTab` refuses an id that isn't a long note the user can see (their own, Bin included, or one shared with them that isn't in the Bin), or one given twice; one the tab already has stays allowed. Parent notes count as a rule, so a tab can have only parent notes.
- **Matching:** `noteUnderParents` in `shared/src/properties.ts`: a note is shown if it's one of the parent notes or under one at any depth (followed through notes the tab doesn't show too). This is part of `noteMatchesTab`, so tab counts, side-by-side columns, child-note counts, the Long filter's options and the tab summary email all follow it. A parent note in the Bin still limits the tab (it isn't shown itself, as Bin notes aren't).
- **A parent note that's gone:** ids of notes that no longer exist (or are no longer shared) are ignored; with none left, that rule is gone, and a tab with no other rule shows every note. Deleting a note (or emptying the Bin) also takes it out of the user's tabs' `parents`, in the same change. Editing such a tab drops them from the form.
- **Tab editor:** after the tag and Properties dropdowns, a "Parent notes" line: each parent note as a purple parent pill (titles cut to 30 characters; another person's note says whose) with an `fa-xmark` remove button, then an "Add parent note" button. It opens the Parent pop-up titled "Add a parent note", with "Add" (greyed until one is ticked) in place of "Set Parent". Every long note not in the Bin can be chosen, whoever's it is, except those already added ("Already one of this tab's parent notes"). The hint: "Limits the tab to these long notes and everything inside them (their child notes, their children's, and so on). New notes added on the tab go inside the first one."
- **Settings list:** a tab's parent notes are purple parent pills after its tags and properties.
- **New notes (add area):** the parent starts as the one note ticked in the Long filter, or else the tab's first parent note (the first in the notebook the new note's tags put it in, as a parent must be in the same notebook). The Parent pop-up then only allows the tab's parent notes and the long notes under them ("Not inside this tab's parent notes: a new note here must go inside one of them"), and "Set Parent" is greyed until one is ticked, so a new note can't be left with no parent. Tapping the red "Long" pill of the current parent goes back to the default rather than to none. A note that still doesn't end up under the tab's parent notes is added with the notice "Note added, but it isn't inside this tab's parent notes, so it isn't shown here." Editing an existing note's parent isn't restricted.
- **Text messages and Alexa:** "Add <tab> …" gives the note the first of the tab's parent notes that's a long note in the notebook the note goes into (the user's own, or a shared tag's owner's), as well as the tab's tags. With none, it gets only the tags.
- **Dragging onto a tab (edit-order mode, or into a side-by-side column):** `parentForTabMove` in `shared` gives the note the tab's first parent note in its notebook, unless it's already under one of them (with Show in hierarchy, under the parent the drop gives it). The server works it out again in `PUT /api/notes/:id/tab-move`, saved with the tags in the same change, and a move that changes only the parent is allowed. The dialog (and the auto-accept notice) adds a line such as "Parent: (none) → Holiday plans".
- **Tests:** `tab-parents.spec.ts`; `noteUnderParents` in `shared/test/properties.test.ts`, `parentForTabMove` in `shared/test/notes.test.ts`, `validateTab` in `shared/test/validation.test.ts`.

### Additional tab filters
- **Filter row:** below the header, inside the selected tab and above the note list, a row that doesn't scroll with the notes. It has one dropdown per category the tab doesn't already filter on (for "All", every category), including Lifetime when the tab doesn't set it. Like the tab editor, every dropdown is a check-list, even for single-select categories. Just right of the dropdowns (not at the far right) is a "reset filters" button (`fa-reply-all`, the same 24px size as the note buttons), which clears every dropdown in the row.
- **Filter row layout when it wraps:** the row has two parts.
  - On the left, one group that wraps like words: the dropdowns, then "reset filters" (when shown), then the search button. When the dropdowns need more than one line, the reset and search buttons follow straight after the last dropdown, on the same line as it, rather than on a line of their own.
  - On the right, fixed: the edit-order button, always at the top-right of the row, level with the first line of dropdowns. The group on the left wraps before reaching it.
  - The search box, when open, still takes a full line of its own under the group. When everything fits on one line, the row looks as before. In multi-select, "All" and "None" take the dropdowns' place in the same group.
- **"select all":** each of the row's dropdown lists starts with a small "select all" link (0.85rem, the accent colour, underlined), above the tags. It ticks every tag in that dropdown and leaves the list open. Once every tag is ticked, it's greyed out. Only the filter row has it, not the new-note dropdowns or the tab editor. Ticking every tag still filters: notes with none of the category's tags are hidden, and for Lifetime it includes Bin, so Bin notes show.
- **Yellow while filtering:** while any of the row's dropdowns has a tag ticked, or a search is typed in the search box, the row's background is bright yellow (`#ffe94d`, the `--filtered` colour), so it's clear the tab's list is narrowed. It goes back to white once nothing is ticked and the search is empty or closed (e.g. after "reset filters" and closing the search). An open but empty search box doesn't turn it yellow, as it doesn't narrow the list.
- **Matching:** the row's choices combine with the tab's own filter using the same rules: every category must match, and any ticked tag within a category will do.
- **Remembered per tab, per device:** the choices are saved in the browser's local storage under the tab's id (or "all"), and are put back the next time that tab is opened on this device. Saved choices for a category the tab now filters on itself are ignored. Local storage is wrapped so the app still works when it isn't available.
- **New notes:** the row's choices set the new-note dropdowns exactly like a tab's own filter (one ticked tag is locked in; several mean one is required), so new notes stay visible.
- **Lifetime and new notes:** new notes are always New, and there's no Lifetime dropdown to change that. If the tab or the row hides New notes, the note is still added, and a short notice says "Note added, but this tab doesn't show New notes." for a few seconds.
- **While editing,** the row is blocked like the tabs, so the note being edited can't be filtered out mid-edit.
- **"(None)":** each tag dropdown in the row except Lifetime's ends with a "(None)" box, for notes with none of the category's tags. It can be ticked with tags: the list then shows notes with one of the ticked tags or with none of the category's tags (for example, to leave out one tag of a single-select category, tick its other tags and "(None)"). Ticking or unticking a tag, and "select all", leave it as it is; "clear selection" and "reset filters" clear it. The dropdown's button names the ticked tags, then "(None)". Its count is of the notes listed if it were ticked on its own. Matching: `passesNoneChoices` in `shared/src/filterRow.ts`.
- **Note counts in the dropdowns:** in the filter row's dropdowns only (not the new-note area or the tab editor), each tag is followed by a count in brackets, e.g. "High (4)".
  - **What it counts:** the notes that have that tag and pass every other filter: the tab's own filter, the other dropdowns in the row, and the search. The tag's own dropdown is left out, so a ticked tag is counted the same way.
  - So with nothing ticked in a category, a tag's count is exactly how many notes ticking it would show. The counts in a dropdown don't change as tags in that same dropdown are ticked.
  - Bin notes count only under a Lifetime "Bin" tag, or when the filters show Bin, as in the list.
  - A tag with no notes shows "(0)" in grey text, and can still be ticked.
  - The counts update with the list, e.g. after notes are added or changed, or the search changes.
- **TOTAL line:** the last line of each of these dropdowns, under a thin divider, is "TOTAL: n", the number of notes the list shows now (search included), in grey. It can't be clicked or chosen.
- **Reset filters only when needed:** the "reset filters" button is shown only while at least one tag is ticked in the row, or words are typed in the search box. It clears the search too. When it's hidden, it takes no space, so the search button moves left into its place.

### Properties filter
- **Dropdown:** after the category dropdowns in the filter row (before "reset filters" and search) is a "Properties" check-list dropdown. It's on every tab, "All" included. Its options are rules about the note itself rather than its tags:
  - **Long:** long notes.
  - **Has a parent note:** child notes, i.e. notes added inside a long note.
  - **Has any child notes:** notes that at least one other note has as its parent (whatever that note's tags, so it counts even if the child isn't listed).
  - **Due date set:** notes with a due date.
  - **Due today:** notes due before the next local midnight (so overdue ones too).
  - **Overdue:** notes whose due date has passed.
- **Matching:** like a tag dropdown: with nothing ticked it doesn't filter; otherwise a note must pass any one of the ticked rules, as well as the tab, the other dropdowns and the search. The due-date rules follow the clock (checked each minute), so e.g. a note joins "Due today" after midnight without a reload.
- **Counts and TOTAL:** each rule shows how many notes it would list if it were the only rule ticked, with every other filter as it is; the TOTAL line is the same as the other dropdowns'. The tag dropdowns' counts take the ticked rules into account.
- **Like the other filters:** ticking a rule turns the row yellow and shows "reset filters", which clears it too. The ticks are remembered per tab, per device, with the row's tag choices. There's no "select all".
- **New notes:** the rules don't change the new-note dropdowns. A new note that doesn't pass them is still added, with the notice "Note added, but it doesn't match the Properties filter." An empty list says "No notes match the Properties filter."

### Long filter
- Just before Properties, a "Long" check-list of the tab's long notes as a tree, shown only when the tab has any. Ticking one lists it and every note under it. See [long-form.md](long-form.md#parent-notes).

### Search
- **Button:** `fa-magnifying-glass`, the same 24px size, just right of the "reset filters" button. While search is on it's filled in green, like the list-check button. It's on every tab, "All" included.
- **Search box:** a single-line text box on its own line at the bottom of the filter row, shown while search is on. It gets the focus when search is turned on. While a note is being edited it's blocked, like the rest of the row.
- **Matching:**
  - The text is split into words, and a note matches if every word appears in it, in any order, ignoring case. So "tulip bulbs" finds "Buy bulbs for the tulips".
  - The title is searched, and for long notes, the typed details too.
  - Handwritten titles and drawn details can't be searched, so while there's text in the box, notes with a handwritten title are hidden.
  - Empty or blank text doesn't filter at all.
- **On top of the other filters:** search only narrows what the tab and the filter row already show, so Bin notes stay hidden unless the filters show them. When nothing matches, the list says "No notes match the search." A new note that doesn't match is still added, with the notice "Note added, but it doesn't match the search."
- **Turning it off:** clicking the button again, or Escape while in the search box, clears the text and closes the box.
- **Not remembered:** while it's on, the search and its text stay as they are when switching tabs. It also stays on when moving to another page of the app and back: it's kept by the app, which the Conversation page shares, so a search by voice shows here. It isn't saved on the device, so it's off when the app opens.
- **Offline:** it works offline, since all the notes are already on the device.

### Tabs on the left
- **Stored on the tab:** a new `placement` field, `"top"` or `"left"`, sent and checked with the tab's name and filters (`POST` and `PUT /api/tabs`). Tabs without it are Top, so existing tabs stay where they are. It's called `placement` because the database already has a `position` column for the tabs' order.
- **The "All" tab:** it isn't a stored tab, so its placement is kept as a small setting on the server, `allTabPlacement` (`"top"` or `"left"`, default `"top"`), in the database's `meta` table. `GET /api/notes` includes it as `allTabPlacement`, and `PUT /api/tabs/all` with `{ "placement": "left" }` changes it and tells other pages to reload. Changing it is a change in the History ("Moved the All tab to the left"), so going back undoes it too: the history keeps a "before" copy of it, as for notes, categories and tabs.
- **The switch in the tab editor:** below the name, a toggle switch labelled "Top" on its left and "Left" on its right, off (Top) by default, saved with the tab. In Settings, the "All" row becomes a link too, to a short page with only that switch (its name and filters still can't be changed, and it can't be deleted).
- **Order:** the one tab order set with the arrows in Settings. Top tabs appear along the top in that order, and Left tabs down the side in that order. "All" is always first in whichever strip it's in. In Settings the list stays as one list, with a small "left" label on Left tabs.
- **Layout of the notes page:**
  - The top tab strip, full width, at the top, as now.
  - Below it, the left tab strip on the left, running down to the top of the new-note area.
  - To its right, the filter row and then the note list: the filter row now starts at the left strip's edge rather than the screen's.
  - The new-note area at the bottom stays full width.
  - With no Left tabs there's no left strip, and no space is kept: everything is full width, as now. With every tab set to Left (All included), the top strip is empty but keeps its height, as it holds the account button.
- **The left strip's tabs:**
  - 40px wide, the same as the header's height. The tabs are 36px wide with a 4px gap on their left, matching the gap above the top tabs, and stacked from the top with a small gap between them. Names are 0.9rem, as at the top.
  - **Top tabs line up with it:** while the strip is showing, the top tabs start at its right-hand edge rather than 40px in, so a selected top tab's left border sits on the strip's dividing line, making one continuous line, and its white area joins the note list. Tabs that then don't fit go into the "…" menu as usual. With no Left tabs, the top tabs start 40px in, after the top-left corner where the Undo button goes (see undo.md).
  - Each name is vertical text reading from bottom to top: the same as normal text rotated 90 degrees to the left (anticlockwise), on one line. The letters are the usual ones, just turned, not stacked one above another. A tab is as tall as its name, from 48px up to at most 160px; a longer name is cut short with "…" at its top end. The full name shows on hover (its title).
  - It's drawn with `writing-mode: vertical-rl` turned half a turn (`transform: rotate(180deg)`), which every current browser supports.
  - The selected tab looks joined to the note list on its right-hand edge, the way the top tabs join the list below them. Only one tab is selected at a time, whichever strip it's in.
  - If there are more than fit, the strip scrolls by itself (it has no "…" menu; that stays for the top strip only).
- **Hiding the left strip:** a square button (32px, outlined, rounded corners) sits at the bottom of the strip, below its tabs (which scroll above it), with `fa-chevron-left` ("Hide left tabs"). Tapping it hides the strip, so the filter row and list use the full width, and the top tabs start 40px in, as with no Left tabs. The button stays, in the same place, floating over the notes in the bottom-left corner of the list (with a light shadow), now with `fa-chevron-right` ("Show left tabs"); tapping it shows the strip again. The list keeps no space for it, so it can cover the start of a note, which can be scrolled clear. Whether the strip is hidden is remembered on the device (`nwsnotes.leftTabsHidden`), for every tab. With no Left tabs there's no button.
- **Everything else is the same** whichever strip a tab is in: its filters, the filter row and its counts, search, edit order, multi-select, and adding notes to it.
- **While a note is being edited,** Left tabs are greyed out and can't be switched to, like Top tabs.
- **The long editor** covers the left strip too, as it covers the filter row and the note list.
- **Tests:** a new `left-tabs.spec.ts`: setting a tab (and "All") to Left moves it into the left strip, in order; switching tabs from the left strip; long names are cut short on one line; the filter row starts beside the strip; with no Left tabs there's no strip; the chevron button hides and shows the strip; going back in the History undoes a placement change.

### Sorting a tab by a category
A tab can have its notes sorted by a category: they're grouped by their tag in that category, in the category's tag order (e.g. High, then Medium, then Low).
- **Stored on the tab:** an optional `sortCategoryId`, sent and checked with the tab's name and filters (`POST` and `PUT /api/tabs`). Tabs without it are in the usual order.
- **Which categories:** any category, Lifetime and "Shared with me" included, and including those the tab is filtered on (even to a single tag: in a multi-select category its notes can have other tags of it too).
- **"All" can't be sorted:** its page keeps only the placement switch.
- **The editor:** below the filters, a "Sort by" dropdown: "Nothing (the usual order)" (the default), then every category in the usual order. None is greyed out. Hint: "Groups the tab's notes by their tag in this category, in the category's tag order, with notes that have none last. Within each group, notes keep your order."
- **Groups:** a note is in the group of its tag in the category; in a multi-select category with several, the first of them in the category's tag order. Lifetime uses the note's Lifetime (Active if it has none). Notes with no tag in the category come last, in one group. There are no headings between groups.
- **Within a group:** notes keep the usual shared order.
- **Show in hierarchy:** the groups are worked out first, then child notes are listed under their parents as usual, even when a child is in a different group from its parent.
- **Side by side:** each column is sorted by its own tab's category, if it has one.
- **Edit-order mode:** the list stays sorted. A note can only be dragged among the notes of its own group: the gap stays at the nearest place within the group. "Move to top" and "Move to bottom" move it to the top or bottom of its group, and are greyed out when it's already there. Dragging onto another tab works as usual. Dragging into another side-by-side column whose tab is sorted places the note within the group of the tags it will have there.
- **Adding a note:** it goes at the bottom of its group (at the top of its group when added at the top).
- **If the category goes:** deleting it clears the sort from every tab sorted by it. A tab sorted by "Shared with me" is in the usual order while nothing is shared with the user, and its editor then opens with "Nothing".
- **Tests:** `tab-sort.spec.ts`.

## Pinned notes (pseudo-tabs)

A long note can be pinned to a tab bar (top or left) as a **pseudo-tab**. Choosing the tab opens that note's editor straight away, in the space the list of notes would have, instead of listing notes.

- **Stored as a tab:** `Tab.noteId` is the pinned note's id; `categories` is empty, and a pseudo-tab has no spoken name, sort, properties or hierarchy. It has a name (at most 20 characters, unique among all tabs, as for other tabs) and a `placement` (`"top"` or `"left"`). It sits in the same ordered list as other tabs, so the arrows and drag in Settings, the tab bars, side-by-side's dropdown and the history all treat it like any tab. It counts towards the limit of 40 tabs.
- **What can be pinned:** a long note not in the Bin, the user's own or one shared with them (`validateNoteTab` in `shared`; the server checks the same with the notes it can see). A note can be pinned once, and the note of an existing pseudo-tab can't be changed (remove the tab and pin the other note). `POST /api/tabs` with `{ "name": "...", "categories": [], "noteId": 7, "placement": "left" }` pins; `PUT /api/tabs/:id` renames or moves it (and must still send its `noteId`); a tag tab can't become a pseudo-tab or the other way round.
- **Settings:** the Tabs list has a second button, **"Pin a long note"** (`/settings/tabs/new-note`), beside "Add tab". Its page has a searchable list of the long notes (newest first; ones already pinned are greyed out and marked "pinned"), a Tab name box (starting as the chosen note's title, cut to 20 characters, until it's typed in) and the Top / Left switch. A pseudo-tab's row in the Tabs list has a "note" label and, in place of tag pills, "Long note: <title>". Clicking it opens the same page to rename it, move it or **Remove** it (the note isn't deleted). There is no "pin to tab bar" shortcut in the editor.
- **On the notes page:** the editor has **no Finish button** (Ctrl+Enter does nothing either), and it doesn't cover the tab bars (or the left strip, or the filter row's place): it fills the area where the filter row and list would be. The add area stays below it. The note stays open until a different tab is chosen or Settings is opened, which close the editor, saving what hasn't been saved yet (the editor also saves every 30 seconds, and when the app is hidden). Undo is greyed out, and the "new version" notice is held back, while it's open, as for any open editor. If the note changed on another device, the usual "keep mine / keep theirs" choice appears; keeping theirs reloads the editor on the saved note.
- **Side by side:** a column whose tab is a pseudo-tab shows the same editor under the column's header, so the tab dropdown stays uncovered. Pressing in it makes the column Active.
- **A note that's gone** (deleted, in the Bin, or no longer shared) leaves its tab in place, showing "This note is no longer available. Remove its tab in Settings."; the Settings row says "Note no longer available (remove this tab)".
- **Not like other tabs:** no note count; notes can't be dragged onto it in edit-order mode (the server refuses `tab-move` too); text messages, Alexa and "email tab" never match it (it has no tags to give a note, so it isn't offered as a spoken tab either); there are no tag filters or rows to list.
- **Tests:** `pinned-notes.spec.ts`; `validateNoteTab` in `shared/test/validation.test.ts`.

## Menu tabs

A **menu tab** holds other tabs. A tab put in a menu shows only there, not in the tab bars: clicking the menu tab opens a dropdown of its tabs, and choosing one selects that tab. A menu tab can be in the top bar or the left strip.

- **What it is:** a menu tab is never selected itself; it only leads to its tabs. It has a name and a Top / Left placement, and nothing else: no filters, properties, parent notes, sort, layout, hierarchy, spoken name or count. It looks like any other tab: nothing marks it as a menu.
- **What can go in one:** ordinary tabs (list or whiteboard) and pinned notes. Not "All", another menu tab (menus are one level only) or a temporary tab.
- **One home each:** a tab is either directly in a tab bar or in exactly one menu, never in two menus.
- **An empty menu** (no tabs in it) isn't shown in either tab bar. It's still in Settings, so tabs can be put in it.
- **The menu's dropdown:** it lists the menu's tabs in the main tab order, like the tag dropdowns, with each tab's count when Tab counts is on, but no sharing icons (as in the tabs' "…" menu). Choosing a tab selects it and closes the dropdown, which also closes on a click elsewhere, Escape or a resize. It looks the same whether it opens from the top bar or the left strip: horizontal text, one item above another. From the left strip it opens to the right of the menu tab. While a note is being edited (or in multi-select), the menu tab is greyed out like the other tabs and doesn't open.
- **While one of its tabs is selected:** the menu tab looks selected and its name is the first letter of the menu's name, an arrow, then the selected tab's name: **"P → Garden"** for the tab Garden in the menu Projects. If that's too long, the tab's name is cut short with "…". Hovering shows the full "Projects → Garden". If the selected tab filters on a tag the user has shared, the sharing icon follows the name, as it would on that tab by itself. Clicking the menu tab again opens its dropdown. When the selection moves to a tab outside the menu, it goes back to showing just its name.
- **Sharing icons:** a menu tab shows none of its own, whatever its tabs filter on. The only icon it shows is the selected tab's, as described above.
- **Too many tabs to fit (top bar):** a menu tab takes one place in the bar, with the same minimum width as any tab. When it doesn't fit, the "…" menu lists its tabs where it would have been in the tab order, one after another, with no heading or divider, and has no item for the menu tab itself. It's all or nothing: either the menu tab shows, or all its tabs are in "…". Choosing one of them there selects it, and the menu tab then takes the last shown place (as any selected tab does), showing "P → Garden". The left strip is unchanged: it scrolls, with no "…" menu.
- **Order:** a menu tab has a place in the one tab order, like any tab, and that's where it shows. Its tabs show in the dropdown in their own places in the same order. There's no separate order within a menu. Moving a menu tab in Settings doesn't move its tabs, and moving a tab in a menu changes only its place in the dropdown.
- **Side by side:** each column's tab dropdown lists every tab flat, including the tabs in menus, and doesn't list menu tabs. A menu tab can't be a column. Menu tabs don't count towards the two tabs besides "All" needed to offer "Side by side".
- **Edit-order mode:** notes can't be dropped onto a menu tab, and its dropdown doesn't open during a drag. The server refuses `tab-move` to a menu tab.
- **The address:** a tab in a menu has its own address (`/?tab=7`) as usual, and Back and Forward work as for any tab. A menu tab's id in the address means nothing: the page shows "All".
- **Text messages, Alexa, the Conversation and "email tab":** tabs in a menu are found and used exactly as before. A menu tab never matches, and it isn't offered as a spoken tab.
- **Sharing:** tabs belong to one user, and sharing works on tags. So which tabs are in which menu is the user's own choice, and is never seen by the people they share with. A tab in a menu that loses a shared tag's filter (the share ended) stays in its menu. A pinned note in a menu that's no longer available stays there too, with its usual message.

### Agreed technical decisions
- **Stored as a tab:** a menu tab has `Tab.menu: true`, `categories: []`, a name (the usual rules: at most 20 characters, unique among all tabs) and a `placement`. It has no other fields. A tab in a menu has `Tab.menuId`, the menu tab's id. It's missing for a tab directly in a tab bar. Menu tabs sit in the same ordered list as other tabs and count towards the limit of 40 tabs.
- **Checks** (a shared function used by the website and the server, like `validateNoteTab`): `menuId` must name an existing menu tab, and a menu tab can't have a `menuId`. A tab can't become a menu tab or the other way round. A tab in a menu keeps its own `placement`, which isn't used while it's in the menu. It applies again if the tab leaves the menu.
- **API:** `POST /api/tabs` with `{ "name": "Projects", "categories": [], "menu": true, "placement": "top" }` makes a menu tab. `PUT /api/tabs/:id` renames or moves it (and must still send `menu: true`). The other tabs' `POST` and `PUT` take `menuId` (or leave it out for none).
- **Deleting a menu tab** puts its tabs back in the tab bars: the server clears their `menuId` in the same transaction, so they go back to their own placement and their own places in the order. It's one change in the History, and going back restores the menu with the same tabs in it. The confirmation reads 'Delete the menu "<name>"? Its tabs go back to the tab bars.'
- **Settings:**
  - **Adding a menu:** the Tabs list has a third button, **"Add menu"** (`/settings/tabs/new-menu`), beside "Add tab" and "Pin a long note". Its page has only the name box and the Top / Left switch.
  - **In the Tabs list,** a menu tab's row has a "menu" label and, in place of tag pills, its tabs' names ("Garden, Holiday, Work"), or "No tabs yet". Clicking the row opens the same page to rename it, move it or **Delete** it. A tab in a menu has an "in <menu name>" label on its row.
  - **"In menu":** the page for a tab and the page for a pinned note both have an **"In menu:"** dropdown, below the Top / Left switch, offering "None" and each menu tab by name. It's only shown when at least one menu tab exists. While a menu is chosen, the Top / Left switch is hidden, as it doesn't apply. "All"'s page and a menu tab's page don't have the dropdown.
- **History and live updates:** making, changing and deleting a menu, and putting a tab in a menu or taking it out, are tab changes like any other: in the History, undone by going back, and sent to the user's other pages.
- **Backups:** `menu` and `menuId` are optional fields on the tabs in the save-file, so older backups load unchanged.
- **The selected menu tab's name** is built as the menu name's first character, " → ", then the tab's name. Only the tab's name is cut short with "…". The first letter and arrow always show. The `title` (hover text) is "<menu name> → <tab name>". In the left strip it's vertical text, like any left tab's name.
- **Fitting the top bar:** while working out what fits, a shown (non-empty) menu tab counts as one tab. When it doesn't fit, its tabs go into "…" in its place. The selected tab's "always shown" rule applies to the menu tab when the selected tab is in it. "All" is never in a menu, so it stays first.
- **Tests:** a new `menu-tabs.spec.ts`: making a menu and putting tabs in it takes them out of the bar; opening the menu and choosing a tab shows "P → Garden"; an empty menu isn't shown; a menu in the left strip opens with horizontal text; the menu's tabs (and not the menu) are listed in "…" when it doesn't fit; choosing one from "…" brings the menu tab back into the bar; deleting the menu returns its tabs; going back in the History undoes it. The checks go in `shared/test/validation.test.ts`.

## Temporary tabs

A long note's **"View complete hierarchy"** (in its editor's "…" menu: see [long-form.md](long-form.md)) opens a **temporary tab**: the note and everything under it, in hierarchy, without changing the filters or search of "All" or any other tab. "View complete hierarchy alongside" (one tab) and "View complete hierarchy in adjacent column" (side by side) open one in a column next to the editor, which stays open.

- **What it lists:** what "All" lists (it has no filters of its own), always with Show in hierarchy on, whatever "All"'s setting. Its filter row starts with nothing chosen except the Long filter, where just that note has a (black) tick, so the note and every note under it are listed. Its filter row and search work as on any tab, but its choices are kept in memory only (not on the device), and the add area's category dropdowns are "All"'s. With exactly one note ticked in the Long filter, new notes go inside it, as on any tab.
- **In the tab strip:** after the top tabs, named "Hierarchy: " and the note's title (cut to 30 characters, following the title if it changes), in italics with a dashed outline. It's never in the left strip. With Tab counts on, its count is "All"'s. Notes can't be dragged onto it in edit-order mode; dragging a note into a side-by-side column showing it is like dragging it into "All" (only its place, and its parent in a tree, change).
- **Not stored:** it isn't in Settings, and it goes as soon as it isn't shown: when another tab is chosen (by a tab, a column's dropdown, Back or Forward), and on a reload. Using "View complete hierarchy" again (e.g. from a long note opened on a temporary tab) opens another temporary tab, so the first one goes.
- **The address and history:** a temporary tab has a negative id (`/?tab=-412`), never used again in that browser tab (counted in its session storage, from a random start). It's a new history entry after the note's editor, so Back opens the note again. An entry whose temporary tab has gone (Forward to it, after Back, or after a reload) shows "All".
- **Side by side:** it opens in the column the note's editor was in, in place of that column's tab, and is in every column's dropdown while it exists. Columns have no filter row, so there it's limited to the note as a parent note (as a tab limited to parent notes is: see "Parent notes on tabs"), listing the same notes; new notes added in its column go inside the note. Shown on its own again (Expand), it's back to its Long filter. It goes once no column shows it. The Conversation page reads it as "All".
- **Tests:** `temporary-tabs.spec.ts`.

## Side-by-side tabs

On a wide window, several tabs can be shown at once, side by side, each in its own column.

Once there are at least two tabs besides "All", the tabs "…" menu has an item "Side by side", which turns the mode on. With fewer tabs the mode isn't offered. (The "…" button is always shown, as it also holds "Conversation", unless the Conversation setting moves that to a tab of its own: see [conversation.md](conversation.md).)

In side-by-side mode the tabs are not shown along the top or down the left. Instead the note list is split into columns, sized like the "Narrow" Columns setting. It always starts with two columns; if there's room for a third, the "…" menu at the top right has "Show a third tab". Each column has a header at its top with a dropdown listing the tabs; the column shows the notes of the tab chosen there. The same tab can be shown in several columns, e.g. to keep its newest notes in view in one and older ones in another.

One column is the Active column: the one whose header was clicked last. Its header is highlighted. New notes are added to the Active column's tab, with that tab's locked and required tags, as when it's the selected tab.

Each column header has an expand icon, except the rightmost column's, which has a "…" menu instead. Clicking the expand icon leaves side-by-side mode, showing that column's tab on its own as usual. The "…" menu has "Expand this tab" (the same, for the rightmost column), "Reorder notes" (edit-order mode, on or off) and "Settings". With the menu, there's no header strip in side-by-side mode: the column headers are at the very top of the page.

In side-by-side mode there's no filter row and no search, and multi-select isn't available. The mode, and which tab is in each column, is remembered on this device.

### Agreed technical decisions
- **When it's available:** when at least two columns of 300px fit across the app: the app is at most 1280px wide, so on a window at least 600px wide. The count is worked out from the window's width (the app's own width, at most 1280px) whenever it changes.
- **Only with at least two tabs besides "All":** with fewer, side-by-side mode isn't offered at all: there's no "Side by side" in the "…" menu. If tabs are deleted while the mode is on, the page goes back to one tab (and comes back to the columns if tabs are added again).
- **The "…" button** is always shown at the end of the top tab strip (while it holds "Side by side" or "Conversation"), even when every tab fits (so a little less room is left for the tabs). With tabs that don't fit, it's labelled as before ("3 more tabs"); otherwise "More tab options". Its menu lists the tabs that don't fit, as before, then a line (only when there were some), then "Side by side" (when offered), then "Conversation" (with the Conversation setting on Menu, the default: see [conversation.md](conversation.md)).
  - "Side by side" is greyed out on a window too narrow for two columns, with the hint "Needs a wider window", and while a note is being edited (the whole "…" button is then greyed out, as before).
- **Turning it on:** "Side by side" turns the mode on. The selected tab stays selected, and is in the Active column (see "The Active column" below). A long editor open in one tab can also turn it on, with a chosen tab beside it: see "Opening a tab alongside" in [long-form.md](long-form.md).
- **How many columns:** two to start with, every time the mode is turned on or the page is opened in it. With two columns, where three 300px columns fit (`floor(width / 300)` at least 3), the rightmost column's "…" menu has "Show a third tab" (after "Expand this tab"), which adds a third column, given the next tab as below. Three is the most. Showing three isn't remembered: turning the mode on again, expanding a tab or reloading goes back to two. If the window gets too narrow for three, two show (and the menu item comes back only once three fit); if it widens again, the third comes back. Never more columns than there are tabs ("All" included). They share the width equally, with the same 1px line between them as the Columns setting's, and each lists its notes in a single column, whatever the Columns setting.
- **Which tab is in each column:** remembered on this device (`nwsnotes.sideBySide`: whether the mode is on, the tab in each column, and which column is Active). When the mode is turned on for the first time, the columns show "All" and then the tabs in their usual order. Columns whose tab is deleted, and columns beyond those remembered (a third column shown), are given the first tabs not already shown, in the usual order. A tab remembered in several columns stays in each of them.
- **Column header:** 40px tall, the height of the header, joined to its column like a tab to its list.
  - On the left, the tab dropdown: a button with the tab's name (and its count, with Tab counts on, as in the tab strip; long names are cut short with "…") and `fa-chevron-down`. It opens a list like the tag dropdowns, of every tab in the usual order ("All" first), the column's own ticked. Choosing a tab shows it in this column, even if another column already shows it (that column keeps it too: there's no swap). The list closes on a click elsewhere, Escape, or a resize.
  - On the right, the expand button (`fa-up-right-and-down-left-from-center`, "Show only this tab", 24px like the note buttons), except in the rightmost column (see "The … menu" below).
  - **The first column's header** starts with the Undo button (see [undo.md](undo.md)), in a 2.5rem space kept even when it's empty, so the dropdown doesn't move.
  - **The rightmost column's header** ends with the header strip's icons (offline, accounts waiting, stylus mode), then the "…" button, then the account button with the person's initials (see [users.md](users.md)), reaching the column's right-hand edge. Its menu has Settings, which finishes every open long editor first.
  - **Active column:** its header looks like the selected tab: white, joined to the notes below, the name in bold, with a 3px accent-coloured bar across its top. The other columns' headers have the header strip's background.
  - Clicking anywhere on a header (its dropdown or expand button included) makes that column the Active one.
  - While a note is being edited, the headers can't be used: they're greyed out with the hint "Finish or cancel the edit first", like the tabs. As with the tabs, using one first saves an edit that has a title.
- **The Active column** shows the selected tab, as the address has it (`/?tab=3`), so everything that follows the selected tab follows it: new notes' locked and required tags, the tags a new long note starts with, and adding a note at the top. Clicking another column's header changes the address in place (it isn't a new History entry). Which column is Active is remembered, so with the same tab in two columns, clicking either one's header makes that one Active (the address doesn't change).
  - When the selected tab changes by other means (Back or Forward, or the selected tab being deleted so "All" is selected): if the Active column shows the new tab, it stays Active; otherwise, if a column shows it, that column (the first, if several do) becomes Active; otherwise the new tab is put in the Active column.
  - **When the page opens** in side-by-side mode: if the address names a tab (`/?tab=3`) that's in a column, that column is Active (the remembered Active column, if it's one of several showing it; otherwise the first). Otherwise (no tab in the address, or one not in a column) the remembered Active column's tab is selected, and the address is updated to match, in place.
- **Expand ("Show only this tab"):** turns the mode off and selects that column's tab. The columns are still remembered for the next time.
- **The … menu** (`fa-ellipsis`, "More options", 24px like the note buttons), in place of the rightmost column's expand button. It opens a list like the tab dropdowns', lined up with the button's right edge, which closes on a choice, a click elsewhere, Escape or a resize:
  - **Expand this tab:** as the expand button, for the rightmost column.
  - **Show a third tab:** only with two columns and room for three (see "How many columns" above).
  - **Reorder notes:** turns edit-order mode on or off for every column at once, as the filter row's edit-order button (`fa-arrow-down-wide-short`) does in one-tab mode, with a tick while it's on. Greyed out, with the same hints, where that button would be (offline, or while a note is being edited, or "Finish the long notes first" while a long editor is open); it can always be turned off. Where the new-note area has the Reorder notes button (below), this does the same.
  - **The Reorder notes button:** in the new-note area (see "How the buttons stack" in [tags.md](tags.md)), the last of its extra buttons (there's no multi-select button side by side). It's there wherever there's room for it (the buttons always have two columns; at the shortest heights it can be dropped, and "Reorder notes" is in the "…" menu too). It turns edit-order mode on or off for every column at once, as the menu item does, with the same greyed-out states and hints. Off, it shows `fa-arrow-down-wide-short` (outlined button, "Reorder notes"); on, the same icon with a bold tick to its left, white on the accent green (the icon the one-tab edit-order button shows, in the same 40px square; "Finish reordering notes"). Not shown in one-tab mode (the filter row has the edit-order button) or in multi-select.
  - While a note is being edited, the "…" button is greyed out like the rest of the header (unless edit-order mode is on, so it can be turned off). Choosing an item doesn't make the column Active; opening the menu does, like any click on a header.
- **No header strip:** the header strip isn't shown at all, so the column headers are at the very top of the page. The top tab strip (and its "…" button) and the left strip, with its hide button, aren't shown either. The Undo button is in the first column's header and the icons in the rightmost one's (see "Column header" above); edit order is in the "…" menu, and Settings in the account button's menu. The notices that show under the header strip (a failed reload, a new version, Undo's) show above the columns.
- **No filter row or search:** each column lists every note its tab's own filters match. The filter row's remembered choices (and Properties and Long ticks) are kept, and apply again in one-tab mode. A search open when the mode is turned on is closed.
- **Multi-select** isn't available: the new-note area has no list-check button (so no slot is taken by one that could only be greyed out).
- **Scrolling:** each column scrolls on its own. Each jumps to its bottom (the newest notes) when the page opens and when its tab changes. The Active column also jumps when a note is added to it (to its bottom, or its top for a note added at the top); the other columns stay where they are when a note is added to them (so a second column showing the same tab can be kept on older notes). Every column stays where it is when a note leaves it.
- **The same note in several columns:** each shows it. Everything done to it (editing, Lifetime buttons, due date) changes every copy. While it's being edited, every copy has the edit highlight.
- **A narrow window:** if the window becomes too narrow for two columns, the page shows one tab as usual, the Active column's (the mode isn't turned off, so the "…" menu's "Side by side" is greyed out until the window is wide enough again, and the columns then come back). Everything works as in one-tab mode meanwhile, multi-select included. If the window widens while multi-select is on, the columns wait until it ends.
- **Tab counts and sharing icons** show in the column dropdowns and their lists as in the tab strip.
- **The long editor:** a long note opens in one column and fills only that column (covering its header), and every column can have its own open at once: see [long-form.md](long-form.md#long-form-notes-side-by-side).
- **Tests:** a new `side-by-side.spec.ts`.
