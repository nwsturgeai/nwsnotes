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
- The editor fills its column (header excluded or included: *open*, see below), down to the add-note area.

### The add-note area
- Stays full-width across the bottom of the page, under every column, as it is now.

### When the columns change
- If the window gets too narrow for a column showing a long-form editor (three columns going down to
  two, or two going down to one tab), that column's editor is **finished** (as its Finish button does)
  as part of reducing the number of columns. Each column that goes is finished this way.

### Address and history
- Side by side, an open long-form note isn't put in the address (no `note=` part) and doesn't add History
  entries. Opening, finishing and moving between long-form notes leave the address and History alone.
- One-tab mode is unchanged.

## Open questions

These come from the list of problems; they're decided one by one and moved up into "Decided".

1. **Which editor the add-note area belongs to:** regular notes added while a long-form note is open
   become its children, and the area starts on its tags. With several open, the area needs one target.
   Proposed: the Active column's editor (none if the Active column has no editor), so the Active column
   matters more than before.
2. **The Active column:** does opening a note, or clicking or typing in an open editor, make its column
   Active? (If the add-note area follows the Active column, this decides where child notes go.)
3. **The same note in two columns:** clicking a long-form note that's already open in another column:
   open a second copy (two editors on one note, kept in step), go to the existing one, or not allowed?
4. **Related notes open together:** e.g. a note open in one column while its parent is open in another;
   cancelling a new note (which deletes it) that another column's editor has as parent; a note's parent
   changed while the parent is open elsewhere.
5. **"Create long-form note"** opens in the Active column (decided). Today it finishes the open note and
   opens the new one inside it. With several: only the Active column's editor is finished and the new one
   goes inside it; the others are left alone? And if the Active column has no editor, a new top-level note
   with no finishing?
6. **The rest of each column while editors are open:** the "lock everything else" option no longer works,
   since another column must still be able to open its own note. What's still allowed in a column with no
   editor: editing a regular note in place, dragging notes between columns, Reorder notes? And in the
   column headers: are they greyed out only for columns with an editor, or for all?
7. **The editor's own column header:** covered by the editor, or still shown? If shown, what happens on
   changing its tab, swapping tabs (does the editor move with the tab, or stay in the column?), or
   "Expand this tab"?
8. **Leaving the page or the mode with editors open:** Settings, "Expand this tab", turning side by side
   off (including the narrow-window fallback to one tab): finish every editor? Carry one over (the Active
   column's?) into one-tab mode, where it would go back in the address?
9. **When Finish can't complete** (a refused save, offline), for a layout change or for leaving the mode,
   with one or several editors: does the column stay (squeezing the layout), or is the edit kept some
   other way?
10. **Handwritten and typed side by side:** a handwritten long-form note shrinks the add-note area and
    stops it being expanded. With several editors of mixed kinds: when any is handwritten, or only when
    the Active one is?
11. **Undo:** blocked while any long-form note is open (as now, with one), or only for some actions?
12. **A narrow column:** how the title row, tag dropdowns and bottom toolbar fit in a ~300px column (wrap,
    collapse into a menu, fewer buttons); whether the tags band starts shown by the column's shape rather
    than the window's; and whether handwritten details shown scaled down (the "75%" label) is acceptable
    as the usual case.
13. **Opening the page with a `note=` address** side by side (a link, or a reload from one-tab mode): open
    it (in which column?), or ignore it and drop it from the address?
14. **The note leaving its column:** if the note's tags or lifetime change so its column's tab no longer
    matches it, the editor stays open where it is (assumed; to confirm).
15. **Keyboard:** Escape and other shortcuts act on the editor that has the focus (assumed; to confirm).

## Tests
- Additions to `side-by-side.spec.ts` (and `longform.spec.ts` where one-tab behaviour is touched).
