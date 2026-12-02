# Long-form notes in side-by-side mode (DRAFT)

**Status: draft.** Decisions are recorded here as they're made. Once it's complete, it will be folded
into [tabs.md](tabs.md) (Side by side) and [long-form.md](long-form.md), and this file removed.

At present the long-form editor covers the whole screen above the add-note area, columns included
(see [tabs.md](tabs.md), "The long-form editor covers the columns"). This changes that: side by side,
a long-form note opens in one column and fills only that column.

## Decided

### Which column the editor opens in
- **An existing note** opens in the column whose copy was clicked. When the same note is shown in several
  columns, it's the one clicked, not the note's first or Active column.
- **A new long-form note** ("Create long-form note") opens in the Active column.
- The editor fills its column (header excluded or included: *open*, see below), down to the add-note area.

### The add-note area
- Stays full-width across the bottom of the page, under every column, as it is now.

### When the columns change
- If the window gets too narrow for the column showing the long-form editor (three columns going down to
  two, or two going down to one tab), the editor is **finished** (as its Finish button does) as part of
  reducing the number of columns.

### Address and history
- Side by side, an open long-form note isn't put in the address (no `note=` part) and doesn't add History
  entries. Opening, finishing and moving between long-form notes leave the address and History alone.
- One-tab mode is unchanged.

## Open questions

These come from the list of problems; they're decided one by one and moved up into "Decided".

1. **The Active column:** does opening a note in a column that isn't Active make that column Active? If
   not, which tab's tags do the new-note dropdowns start from while the editor is open (they follow the
   selected tab today)?
2. **The other columns while the editor is open:** live, locked (visible, scrollable, but notes can't be
   opened, edited or dragged), or somewhere between? Including:
   - clicking another long-form note (finish this one and open that one? in which column?);
   - editing or adding a regular note;
   - dragging notes between columns, and Reorder notes;
   - the column headers (tab dropdowns, expand buttons, the "…" menu, Undo).
3. **The editor's own column header:** covered by the editor, or still shown? If shown, what happens on
   changing its tab, swapping tabs, or "Expand this tab"?
4. **Finishing for a layout change when Finish can't complete** (e.g. a refused save, or offline): does
   the column stay (squeezing the layout), or is the edit kept some other way?
5. **A narrow column:** how the title row, tag dropdowns and bottom toolbar fit in a ~300px column (wrap,
   collapse into a menu, fewer buttons); whether the tags band starts shown by the column's shape rather
   than the window's; and whether handwritten details shown scaled down (the "75%" label) is acceptable
   as the usual case.
6. **Address and history, the edges:**
   - Opening the page side by side with a `note=` address (a link, or a reload from one-tab mode): open it
     (in which column?), or ignore it and drop it from the address?
   - Turning side by side on or off while a long-form note is open (including the narrow-window fallback
     to one tab): finish it, or carry it over (and put it in the address in one-tab mode)?
7. **The note leaving its column:** if the note's tags or lifetime change so its column's tab no longer
   matches it, the editor stays open where it is (assumed; to confirm).
8. **Keyboard:** Escape and other shortcuts act on the open editor only (assumed; to confirm).

## Tests
- Additions to `side-by-side.spec.ts` (and `longform.spec.ts` where one-tab behaviour is touched).
