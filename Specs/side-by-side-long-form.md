# Long-form notes in side-by-side mode (DRAFT)

**Status: draft.** Decisions are recorded here as they're made. Once it's complete, it will be folded
into [tabs.md](tabs.md) (Side by side) and [long-form.md](long-form.md), and this file removed.

At present the long-form editor covers the whole screen above the add-note area, columns included
(see [tabs.md](tabs.md), "The long-form editor covers the columns"). This changes that: side by side,
a long-form note opens in one column and fills only that column. Every column can have its own long-form
note open at the same time (two, or three with a third column).

## Decided

### Several editors at once
- Each column can show its own long-form editor, independently of the others: two or three long-form
  notes can be open together, one per column.

### Which column the editor opens in
- **An existing note** opens in the column whose copy was clicked. When the same note is shown in several
  columns, it's the one clicked, not the note's first or Active column.
- **A new long-form note** ("Create long-form note") opens in the Active column.
- **A note can only be open in one column at a time.** While it's open, its copies in other columns can't
  open it (their edit button greyed out with a hint such as "Already open in another column").
- The editor fills its whole column, covering the column's header, down to the add-note area.
- **What the covered header held** is hidden and can't be used until that column's long-form note is
  closed: the tab dropdown and expand button; in the first column, Undo; in the last column, the header
  icons (offline, stylus mode, accounts waiting) and the "…" menu (Expand this tab, Show a third tab,
  Reorder notes, Settings).

### The add-note area
- Stays full-width across the bottom of the page, under every column, as it is now.

### The parent button (which long-form note new regular notes go inside)
- Side by side only: each long-form editor's bottom row has an extra 40px toggle button showing whether
  this note will be the parent of new regular notes added in the add-note area.
  - **Selected:** an icon like Font Awesome's `fa-bullseye-arrow`, white on a dark green background.
    `fa-bullseye-arrow` is a Pro icon and isn't in the free set the app uses, so it's drawn as the app's
    own SVG (as the app already does for other icons), based on the free `fa-bullseye`.
  - **Not selected:** `fa-bullseye` (free, solid).
  - Not shown in one-tab mode, where the one open long-form note is always the parent, as now.
- **Making room in the bottom row:**
  - **Row 300px wide or less:** the page counter ("2/5") isn't shown in the row; it's shown as a line in
    the page-options menu instead.
  - **Wider rows:** the widths at which the row's existing buttons are hidden (Previous / Next, then Export
    and the due date, then the pen-thickness button) move so there's always room for the new button, i.e.
    each one is hidden about one button (44px) sooner than now. Exact widths to be measured when it's built.

### Which note is the parent (the parent button's rules)
- **At most one selected:** selecting one editor's parent button unselects every other. Clicking the
  selected one unselects it, so none can be selected.
- **Opening an existing note** selects its editor automatically, unselecting any other.
- **A new long-form note** leaves the selection as it is until its title is accepted. When it is, the new
  note becomes selected (unselecting any other). Cancelled before then, the selection is unchanged.
- **When the selected editor finishes,** none is selected: no other open editor takes over.
- **With none selected,** new regular notes have no default parent, and the add area's Parent pill comes
  back and can be clicked, as when no long-form note is open.
- **Before a new note's title is accepted,** the add area isn't greyed out (as it is in one-tab mode): it
  keeps working, with the current selection (or none) as the parent.
- **The Active column follows the selection:** whenever an editor becomes selected (clicked, opened, or a
  new note's title accepted), its column becomes the Active one. Unselecting doesn't change the Active
  column.
- **Clicking or typing in a column also makes it Active:** in its long-form editor or on its notes, as
  well as on its header (as now).
- **Another column becoming Active unselects the parent:** when a click makes a different column Active,
  the selected parent (in the column that was Active) is unselected, so none is selected. So the selected
  parent, when there is one, is always in the Active column, and adding at the top and the jump to a new
  note (which follow the Active column) always go with it. With none selected, the add area is back to
  normal (see "The add area's tags").
- **Clicking or typing in an editor whose column isn't Active** makes that column Active and selects that
  editor as the parent (the old one being unselected). Clicking a column's notes or header selects none.

### The add area's height with handwritten notes open
- While **any** open long-form note has handwritten details, the add area is held at the small standard
  height (150px) and its chevron is disabled, as in one-tab mode, without changing the remembered height.
- **Unless it's already smaller** than the small standard height (dragged lower): then it keeps the height
  it has.
- **One-tab mode too:** the same "unless it's already smaller" rule applies to a handwritten long-form note
  in one-tab mode (a change to [long-form.md](long-form.md), which today always sets 150px).

### The add area's tags
- **When an editor becomes selected,** the add area's dropdowns are reset to its column's tab's tags (its
  column being now the Active one) and unlocked, as when a long-form note opens in one-tab mode. This
  happens again each time the selection moves to another column's editor.
- **With none selected,** even with editors still open, the add area is back to normal: the Active tab's
  tags, locked and required as usual.

### "Create long-form note"
- Creates the new note in the Active column. If that column already has an editor open, that editor is
  finished first (as its Finish button does); other columns' editors are left alone.
- The new note becomes the selected parent if and when its title is accepted (see above).
- **Its own parent:** the note whose editor was just finished in the Active column, as in one-tab mode.
  If the Active column had no editor open, the add area's Parent pill choice, as when no long-form note
  is open.

### When the columns change
- If the window gets too narrow for a column showing a long-form editor (three columns going down to
  two, or two going down to one tab), that column's editor is **finished** (as its Finish button does)
  as part of reducing the number of columns. Each column that goes is finished this way.

### Fitting a narrow column
- **The tags band** (the `fa-tags` toggle) starts shown only when both:
  - the editor's column is at least 500px wide (in one-tab mode, the whole window), and
  - the window is taller than it is wide.

  Otherwise it starts hidden. In one-tab mode the 500px condition is new (a change to
  [long-form.md](long-form.md), which today only looks at the window's shape).
- **The bottom row** keeps today's rules for hiding buttons as it gets narrower, with the parent-button
  changes above.
- **Handwritten details** have no minimum width: in a narrow column they're shown scaled down (with the
  "75%"-style label) as needed, as today when the canvas is smaller than the page.

### Turning the tablet
- **Orientation lock:** while any long-form editor is open, side by side or in one-tab mode, the screen is
  locked to whichever orientation it's in when the first one opens (landscape or upright), with
  `screen.orientation.lock`, and unlocked when the last one closes. Turning the tablet then changes
  nothing. (In one-tab mode this is a change to [long-form.md](long-form.md).)
  - This works only where the browser allows it: in Chrome on Android, in the installed app (the PWA) or
    fullscreen, not in an ordinary browser tab. To be checked on the tablet.
- **Fallback, where the lock isn't available: hold the column.** If the screen is turned (its
  orientation changes, as `screen.orientation` reports, not just the window's size) and a column with an
  open editor no longer fits, that editor isn't finished:
  - its column is hidden but kept as it is (the editor stays open, unsaved changes are still autosaved);
  - a notice above the columns says so, e.g. "Column 3 is hidden while the tablet is upright. Turn it
    back to see it.", with a "Finish it" button (which finishes it as its Finish button does);
  - turning the tablet back shows the column again, exactly as it was;
  - meanwhile the other columns work normally;
  - if it was the selected parent, it's unselected (none is selected) when it's hidden;
  - Settings, turning the mode off and "Expand this tab" finish it with the others (as above).
- A window made narrower **without** turning the screen (e.g. on a computer) finishes the editors of the
  columns that go. If one of those can't be finished (e.g. the note was changed elsewhere), its column is
  held hidden in the same way, with the same notice and "Finish it", until it's resolved.

### Leaving the mode or the page
- Settings, "Expand this tab", and turning side by side off (including the narrow-window fallback to one
  tab) first finish every open long-form editor (as their Finish buttons do).
- **A new note whose title was never accepted** is discarded (its details can't have been written yet).
- **If any Finish fails** when turning side by side off (or "Expand this tab"), the page stays side by side.
  Offline never makes Finish fail (changes wait in the outbox). Today Finish fails only when the note was
  changed elsewhere (the "Keep mine / Discard mine" choice) or an edited title couldn't be saved.
- **Settings:** if any Finish fails, the page stays on the notes page.
- **Several editors, some failing:** all of them stay open (none is closed), and the action doesn't happen.
- **Once the failure is resolved** (e.g. "Keep mine"), the interrupted action (turning the mode off,
  Expand, Settings) doesn't carry on by itself: it has to be done again.
- **"Create long-form note" / "Convert to long-form note"** when the Active column's editor can't be
  finished: as today, it stays open and nothing new starts.

### Address and history
- Side by side, an open long-form note isn't put in the address (no `note=` part) and doesn't add History
  entries. Opening, finishing and moving between long-form notes leave the address and History alone.
- **Opening the page** side by side, a `note=` part in the address (a link, or a reload) is ignored: no
  editor opens, and it's dropped from the address (in place).
- One-tab mode is unchanged.

### The rest of the page while editors are open
- **Columns without an editor** work as usual: regular notes can be edited in place, and their headers
  (tab dropdown, expand button, the "…" menu, Undo's place) work as normal, apart from what's below.
- **Reorder notes** (and so dragging notes between columns) is greyed out while any long-form editor is
  open. If it's on when an editor opens, it's turned off.
- **Undo** is blocked while any long-form editor is open, as it is now.

### Other behaviour
- **The note leaving its column:** if a note's tags or lifetime change so its column's tab no longer
  matches it, its editor stays open in that column.
- **Keyboard:** Escape and other shortcuts act on the editor that has the focus.

### Related notes open together
Today only one long-form note can be open and it covers everything, so none of these could happen. Side by
side, the other columns are live.

- **Parent changes are saved straight away** (side by side): a change with an editor's Parent pill is
  saved at once, not with the 30-second autosave, so another editor's Parent pill already greys out a
  choice that would make a loop (e.g. A put inside B in one editor while B is put inside A in another).
- **Changing the parent of a note open elsewhere** needs nothing special: each editor saves only its own
  note's parent.
- **A new note deleted by Cancel** (after its title was accepted):
  - another open editor whose Parent pill names it has the pill cleared to none (as the server clears its
    saved note's parent), with no notice;
  - if it was the selected parent, none is selected afterwards;
  - regular notes added inside it lose their parent pill, as today.
- **Copies of an open note in other columns:** its edit button, Lifetime buttons, due-date button and any
  other buttons are greyed out, with the hint "Already open in another column". (Otherwise it could be
  put in the Bin while open, or its due date changed and then put back by the editor's next save.)
- **A regular note being edited** can be given an open long-form note as parent with its Parent pill
  (including a new one whose title has been accepted), as for any long-form note.
- **"Convert to long-form note"** (editing happens in the full-width add area, not in a column): the note
  opens in the Active column, finishing any editor already open there (as "Create long-form note"), and
  becomes the selected parent, as an existing note opening does.
- **Changes from elsewhere** (another device, another browser tab, someone a tag is shared with): as today,
  an open editor isn't changed by live updates and the last save wins, for each editor separately. If an
  open note's parent is deleted elsewhere (e.g. Empty Bin on another device), its Parent pill clears when
  the list reloads without that parent.

## Open questions

These come from the list of problems; they're decided one by one and moved up into "Decided".

Found when reviewing the whole draft:

1. **An unselected editor in the Active column:** clicking or typing in it (its parent button having been
   turned off) doesn't change the Active column. Does it select it again, or only its parent button does?
2. **The Active column changing other than by a click** (Back or Forward to another tab, or the selected
   tab deleted so "All" is selected): is the parent unselected then too?
3. **A tab dropdown swapping with a column that has an editor:** choosing, in column B's dropdown, the tab
   shown in column A swaps their tabs. If A has an editor open, its tab would change underneath it (and A's
   own header, with its dropdown, is covered). Allow the swap (the editor stays, A shows B's old tab), or
   grey out tabs whose column has an editor open?
4. **Palm and finger touches in stylus mode:** writing in one column, a palm resting on a neighbouring
   column could tap its notes or editor, making it Active and so unselecting (or changing) the parent, or
   opening a note. Should finger touches outside the column being written in be ignored for that (like the
   finger taps the add area already ignores in stylus mode)?
5. **The "Long Form" pill of the selected parent:** in one-tab mode the pill turns red on the long-form note
   new notes go inside. Side by side, should the selected parent's copies in the other columns show it red?
6. **Reloading, or Android closing the app in the background:** with no `note=` in the address, open
   editors don't come back after a reload. Their changes are saved (the editor saves when the app is
   hidden), but the editors are closed. Is that acceptable?

## Tests
- Additions to `side-by-side.spec.ts` (and `longform.spec.ts` where one-tab behaviour is touched).
