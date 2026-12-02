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

### Other behaviour
- **The note leaving its column:** if a note's tags or lifetime change so its column's tab no longer
  matches it, its editor stays open in that column.
- **Keyboard:** Escape and other shortcuts act on the editor that has the focus.

## Open questions

These come from the list of problems; they're decided one by one and moved up into "Decided".

1. **The same note in two columns:** clicking a long-form note that's already open in another column:
   open a second copy (two editors on one note, kept in step), go to the existing one, or not allowed?
2. **Related notes open together:** e.g. a note open in one column while its parent is open in another;
   cancelling a new note (which deletes it) that another column's editor has as parent; a note's parent
   changed while the parent is open elsewhere.
3. **The rest of each column while editors are open:** the "lock everything else" option no longer works,
   since another column must still be able to open its own note. What's still allowed in a column with no
   editor: editing a regular note in place, dragging notes between columns, Reorder notes? And in the
   column headers: are they greyed out only for columns with an editor, or for all?
4. **When Finish can't complete** (a refused save, offline), for a layout change or for leaving the mode,
   with one or several editors: does the column stay (squeezing the layout), or is the edit kept some
   other way? (Leaving the mode and narrowing the window both finish editors.)
5. **Undo:** blocked while any long-form note is open (as now, with one), or only for some actions?
6. **A narrow column:** how the title row, tag dropdowns and bottom toolbar fit in a ~300px column (wrap,
   collapse into a menu, fewer buttons); whether the tags band starts shown by the column's shape rather
   than the window's; and whether handwritten details shown scaled down (the "75%" label) is acceptable
   as the usual case.
7. **Active column vs. parent:** with the parent selected in one column and another column made Active
   by a click, new regular notes go inside the selected parent, with the tags set when it was selected.
   Should anything else that follows the Active column (adding at the top, the scroll jump to a new note)
   follow the parent's column instead?

## Tests
- Additions to `side-by-side.spec.ts` (and `longform.spec.ts` where one-tab behaviour is touched).
