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
  open it (*proposed:* their edit button greyed out with a hint such as "Already open in another
  column").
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
  well as on its header (as now). This doesn't change which editor is selected as the parent.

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

### Leaving the mode or the page
- Settings, "Expand this tab", and turning side by side off (including the narrow-window fallback to one
  tab) first finish every open long-form editor (as their Finish buttons do).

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

## Open questions

These come from the list of problems; they're decided one by one and moved up into "Decided".

1. **Related notes open together** (being worked through: the cases are listed under "Related notes:
   the cases" below).
2. **When Finish can't complete** (a refused save, offline), for a layout change or for leaving the mode,
   with one or several editors: does the column stay (squeezing the layout), or is the edit kept some
   other way? (Leaving the mode and narrowing the window both finish editors.)
3. **A narrow column:** how the title row, tag dropdowns and bottom toolbar fit in a ~300px column (wrap,
   collapse into a menu, fewer buttons); whether the tags band starts shown by the column's shape rather
   than the window's; and whether handwritten details shown scaled down (the "75%" label) is acceptable
   as the usual case.
4. **Active column vs. parent:** with the parent selected in one column and another column made Active
   by a click, new regular notes go inside the selected parent, with the tags set when it was selected.
   Should anything else that follows the Active column (adding at the top, the scroll jump to a new note)
   follow the parent's column instead?

### Related notes: the cases

Today only one long-form note can be open and it covers everything, so none of these can happen. Side by
side, the other columns are live, so each needs an answer. A proposal is given for each.

**A. A note and its parent (or child) both open**
- **A1. Parent loops from unsaved changes.** The Parent pill greys out a note's own descendants, using
  saved data. If editor 1 moves note A inside B while editor 2 moves B inside A, before either is saved
  (the autosave is every 30 seconds), the second save is refused by the server (no loops), with an error
  in that editor. *Proposed:* side by side, a Parent pill change is saved straight away (so the other
  editor's pill already greys it out).
- **A2. Changing the parent of a note open elsewhere.** No problem expected (each editor saves only its own
  note's parent). *Proposed:* nothing special; confirm.

**B. A new note deleted by Cancel** (after its title was accepted)
- **B1. Another open editor has it as parent** (that note's Parent pill was set to the new note). The
  server clears that note's parent when the new one is deleted, but the other editor still holds it, so its
  next save names a deleted parent and is refused. *Proposed:* the other editor's Parent pill clears to
  "none" (as its saved note did), with no notice.
- **B2. It was the selected parent.** *Proposed:* none is selected afterwards, as for any selected editor
  that closes (already decided for finishing).
- **B3. Regular notes added inside it meanwhile** lose their parent pill, as today. *Proposed:* unchanged.

**C. An open note's copies in other columns** (its list copies stay visible elsewhere)
- **C1. The edit button:** can't open it (decided: one column at a time).
- **C2. Lifetime buttons** (New / Active / Waiting / Archive / Bin) on a copy. Moving an open note to the Bin
  from another column would leave an editor open on a note in the Bin. Its editor has no lifetime buttons,
  so this would be the only way to change it while open. *Proposed:* greyed out on copies of open notes,
  with the same hint as the edit button.
- **C3. The due-date button** on a copy, while the editor has its own due-date button: two places change
  the same field, and the editor's next save could put back the old date. *Proposed:* greyed out on copies,
  as C2.
- **C4. "Convert to long-form note"** isn't relevant (it's for regular notes). Other list-copy buttons, if
  any, *proposed:* greyed out the same way.

**D. A regular note edited in place, related to an open long-form note**
- **D1. Giving it an open long-form note as parent** with its Parent pill (including a new note whose title
  has been accepted). *Proposed:* allowed, as for any long-form note.
- **D2. Converting it to long-form** ("Convert to long-form note") while editing it: which column does the
  new editor open in? Editing happens in the full-width add area, not in a column. *Proposed:* the Active
  column, finishing any editor already open there (as "Create long-form note"); it's then selected as the
  parent, as an existing note opening is.

**E. Changes from elsewhere** (another device, another browser tab, or someone a tag is shared with)
- **E1.** Today: an open editor isn't changed by live updates, and the last save wins. *Proposed:*
  unchanged, for each editor separately. This includes a parent deleted elsewhere (Empty Bin on another
  device): the open child's next save would name a deleted parent and be refused. *Proposed:* as B1, its
  Parent pill clears when the list reloads without that parent.

## Tests
- Additions to `side-by-side.spec.ts` (and `longform.spec.ts` where one-tab behaviour is touched).
