# Whiteboard tabs

Status: **built** (stages 1 to 7). Snap-to-grid is for later.

## Requirements

By default, a tab shows its notes in a list, in columns. A tab can instead be a **Whiteboard tab**, which shows its notes at any position on a board that you can pan and zoom.

### The whiteboard area
- On a whiteboard tab, the board takes the place of the notes list. The filter row and the new-note area stay as they are.
- The board's scrollbars are always visible. They're sized so you can scroll from where you are now to the furthest note in any direction.
- Left-click and drag on any empty part of the board to pan it.
- Zoom in and out, and zoom to fit all (see "Zooming" below). Snap-to-grid will come later.

### Notes on the board
- Each note is a rectangle with a border, at most 200px wide. It's tall enough to show the whole title, plus the same tags the note would show if this tab were a list.
- Each note has one ellipsis button in its top-right corner. The title's first line wraps around the button, so the second and later lines can run underneath it.
- The ellipsis button opens a menu with these options, in this order:
  - **Hide:** puts the note back on the bench.
  - The actions the note would have as buttons in a list (edit, waiting, archive, reinstate, move to Bin, due date and so on, following its Lifetime and the user's permission).
  - **Send to back**
  - **Bring to front**
- Left-click and drag on a note's title to move the note around the board. Dragging a note to the edge of the viewport scrolls the board that way.
- Notes remember their z-order. Dropping a note after dragging it brings it to the top.

### The bench
- A whiteboard tab has a **bench**: the notes that match the tab's filter but haven't been placed on the board.
- A floating button bar sits in the bottom-left corner of the tab area, over the board. It has a toggle button (`faLayerGroup`) that shows or hides the bench. More buttons will be added to this bar later.
- While the bench is shown, it floats above the board, just above the button bar. It lists the benched notes, one per row: a drag handle, then the start of the title, cut to 20 characters with an ellipsis. Rows have no tags or action buttons, so each is about half the height of a note in the list, or less. Each row has the note's background colour, as in the list and on the board: its tag's colour shaded by its Lifetime, or the Waiting, Archived or Bin colour.
- With many notes, the bench scrolls vertically.
- Drag a note from the bench onto the board to place it there.

### Zooming
- The board can be zoomed from 25% to 200%. Zoom scales the notes, the gaps between them and their text together, as if looking at the board from nearer or further away. Notes keep their places: zooming never moves a note on the board.
- The bench, the button bar, the note menus and the new-note area are not zoomed.
- **Buttons:** the floating button bar gets four more buttons after the bench toggle: **Zoom out** (`faMagnifyingGlassMinus`), the **current zoom** as a percentage (such as "75%"), **Zoom in** (`faMagnifyingGlassPlus`) and **Zoom to fit all** (`faExpand`). Zoom out and Zoom in step through 25%, 33%, 50%, 67%, 75%, 90%, 100%, 110%, 125%, 150%, 175% and 200%, keeping the middle of the view where it is. From a level between two steps, they go to the next step in that direction. Clicking the percentage goes back to 100%. Zoom out is greyed out at 25%, Zoom in at 200%, and the percentage at 100%.
- **Zoom to fit all** zooms and scrolls so every note on the board (that the filter row and search let through) is in view, centred, with a small margin round them. It never zooms in past 100%, so a few notes close together are shown at their usual size, and not out past 25%, where notes very far apart may still not all fit. It's greyed out when the board has no notes.
- **Mouse wheel:** Ctrl+wheel (Cmd+wheel on a Mac) zooms in and out smoothly, keeping the point under the pointer where it is. A plain wheel still scrolls the board.
- **Trackpad:** pinching zooms smoothly around the point between the fingers. Two-finger scrolling still scrolls the board.
- **Touch screen:** pinching with two fingers zooms the board smoothly around the point between them, instead of zooming the whole page. One finger still scrolls the board.
- **No keyboard shortcuts:** Ctrl+plus, Ctrl+minus and Ctrl+0 stay the browser's own page zoom, and plain keys would clash with typing in the new-note area.
- Dragging a note works the same at any zoom: the dragged note is drawn at the board's zoom, so a note taken off the bench is shown at the size it will have on the board.

### New notes
- A note added in the new-note area appears on the board straight away, in the middle of the current view.

### Text labels
- A whiteboard can also hold **text labels**: short pieces of plain text that belong to the board, not to any note, such as a heading over a group of notes ("Ideas", "Done") or a remark beside them.
- Labels aren't notes. They have no tags, Lifetime, due date or history, they're never on the bench or in any list, and the filter row and search don't hide them.
- **Always under the notes.** Labels are drawn on their own layer beneath every note, so a note dragged over a label covers it and a label never hides a note.
- **Look:** plain text with no border or background, in a muted text colour. Each label has one of four sizes: **Title** (largest and bold), **Heading** (larger and bold), **Normal** (the list's text size) or **Small**. Long text wraps at 400px. There's no other formatting: no bold or italic within the text, no links and no line breaks.
- **Zoom:** labels zoom and pan with the notes, keeping their places.
- **Adding:** an **Add text** button (`faFont`) in the floating button bar, after the bench toggle, puts a new Normal label in the middle of the view, open for typing.
- **Editing:** double-click a label (double-tap on a touch screen), or choose Edit in its menu, to edit its text where it is. Enter or clicking elsewhere saves; Escape cancels. Saving a label with no text deletes it.
- **Moving:** drag a label by its text, as a note by its title. Empty board around and between the words still pans the board.
- **The label's menu:** an ellipsis button shows at the label's top-right while the pointer is over it, or after the label is tapped. It touches the label's edge, stays for a moment after the pointer leaves, and is the same size on screen at every zoom, so it's easy to reach. Its menu has **Edit**, the four sizes (the current one ticked) and **Delete**.
- **Deleting** (by Delete, or by saving no text) shows a notice "Label deleted" with an **Undo** button, which puts the label back as it was.

### Rectangles
- A whiteboard can also hold **rectangles**: plain outlines drawn on the board, such as a box round a group of notes. Like labels, they belong to the board, not to any note: no tags, Lifetime, due date or history, never on the bench or in any list, and not hidden by the filter row or search.
- **Always under the labels and the notes.** Rectangles are drawn on their own layer beneath the labels, which are beneath every note. Where rectangles overlap, the newer one is drawn on top.
- **Look:** a 2px outline in the same muted colour as labels, with square corners and no fill, so whatever is behind still shows. They zoom and pan with the notes, keeping their places and sizes.
- **Adding:** an **Add rectangle** button (an outline square, `faSquare` from the regular icons) in the floating button bar, after Add text, turns on drawing: the button shows as pressed and the pointer becomes a crosshair. Pressing on the board and dragging draws the rectangle from where the press started to the pointer; letting go adds it. A finger draws the same way (it doesn't pan the board while drawing is on). Drawing then turns off, after each rectangle. A rectangle smaller than 60 × 40 (board pixels), such as from a click without dragging, isn't added. **Escape**, or pressing the button again, turns drawing off without adding anything.
- **Inside a rectangle** the board works as it does without one: pressing there pans the board. Only the outline, the corners and the ellipsis button respond to a press.
- **Moving:** drag a rectangle by its outline. The part that can be grabbed is about 10px wide on screen, centred on the line, at every zoom, with a move cursor.
- **Resizing:** drag one of its corners; the opposite corner stays where it is. Its four corner handles (small squares, the same size on screen at every zoom) show while the pointer is over the rectangle's outline or near a corner, or after its outline is tapped on a touch screen. It can't be made smaller than 60 × 40.
- **The rectangle's menu:** an ellipsis button shows in whichever corner the pointer is near (within about 40px on screen, inside the rectangle or on its outline), just inside that corner and clear of its handle; only that corner's button shows. It stays for a moment after the pointer leaves, and is the same size on screen at every zoom. On a touch screen, tapping the outline shows the button in the corner nearest the tap, until a tap elsewhere. Its menu has **Delete**.
- **Deleting** shows a notice "Rectangle deleted" with an **Undo** button, which puts the rectangle back as it was.

### Where you are on the board
- Each device remembers its position and zoom on each whiteboard, as they're often different on a phone and a large screen. If several browser tabs on one device show the same whiteboard, the last one to move wins: that's the position a new browser tab of this whiteboard opens at.

## Agreed technical decisions

### Turning it on
- **Tab editor:** on the tab's page in Settings, a "Layout" switch, **List** or **Whiteboard**, below "Where the tab shows". It's saved with the tab as `layout: "whiteboard"` and is missing for list tabs, so older tabs stay unchanged. It's checked by `validateTab`.
- **While Whiteboard is chosen,** the editor hides the options that only apply to lists: "Show in hierarchy" and "Sort by". Their stored values are kept and come back if the tab is switched back to List.
- **Switching back to List** keeps the layout. Switching to Whiteboard again restores it as it was.
- **Not for "All" or pinned notes:** the "All" tab and pinned-note pseudo-tabs can't be whiteboards (for now).

### Stored layout (on the server, synced)
- **On the server, per tab,** so every device sees the same arrangement. A new table `whiteboard_notes (user_id, tab_id, note_id, x, y, z)`, with one row for each note placed on the board. A note with no row is on the bench.
- **Coordinates** are whole CSS pixels in the board's own space, measured to the note's top-left corner. The origin is arbitrary, and coordinates can be negative.
- **z** is a whole number. Bring to front sets it to the tab's highest z + 1; Send to back sets it to the lowest − 1. Notes are drawn in z order.
- **API:**
  - `PUT /api/tabs/:id/whiteboard/:noteId` with `{ x, y, z }` places or moves a note.
  - `DELETE /api/tabs/:id/whiteboard/:noteId` benches it.
  - The layout comes with the tabs in `GET /api/notes`.
  - Each change goes out to other open pages as a live update. If two devices move the same note, the last save wins.
  - Changes go through the offline outbox like other changes. A note added offline is placed using its temporary id, which is replaced when the add is sent.
- **Sharing:** a note shared with you can be placed on your own whiteboard tabs. The position is stored in your notebook and doesn't change the note, so read-only permission is enough.
- **Not in History or Undo,** like device settings, because moves are frequent and small. Deleting a tab deletes its layout. Emptying the Bin deletes the deleted notes' rows. Going back in the History doesn't move notes on the board.
- **Backups:** the layout is included in "Download backup" and restore (save-file version 3, with a `whiteboards` field that older files don't have).

### Which notes are on the board and the bench
- **Matching:** both the board and the bench show only notes that pass the tab's filter, the filter row and the search, as the list would. A placed note that's filtered out disappears from the board but keeps its position, so it comes back in the same place.
- **Notes that start matching the tab** (tagged elsewhere, added by text message, Alexa or another device) go **on the bench**. The exception is a note added in this tab's new-note area on this page, which is placed in the middle of the view.
- **Turning a tab into a whiteboard:** every note starts on the bench.
- **Bench order:** the tab's usual order (the shared note order), newest at the bottom, like the list.
- **Benching:** only by Hide, for now. Dragging a board note onto the bench doesn't bench it.
- **Bench count:** the toggle button shows the number of benched notes as a small badge (hidden at 0).

### The board
- **Built from DOM elements, not a canvas.** The board is a scrolling element (`overflow: scroll`, so scrollbars always show where the platform allows; macOS and mobile may still overlay them). Inside it is a content element sized to the scroll extent, and each note is absolutely positioned within it. Wheel, trackpad and touch scrolling then work natively.
- **Scroll extent:** the bounding box of every placed note that's shown, together with the current view, plus a margin of half a viewport on each side. It's worked out again after each pan or move. Panning by dragging empty space can go past the extent, which then grows to include the new view.
- **Starting position:** the device's saved position (below). With none, the view is centred on the notes, or on the origin when there are none.
- **Panning:** a left-button (or one-finger) drag that starts on empty board scrolls it. A press that starts on a note doesn't pan.
- **Note look:** the note's Lifetime and tag colours, as in the list, with a 1px border and the list's text size. Width fits the content up to 200px, with a minimum of about 80px. A handwritten title is scaled down to fit 200px. The creation date isn't shown.
- **Dragging a note:** a press on the title (not the ellipsis button or the pills) drags it, using Pointer Events and pointer capture. During the drag only the note's `transform` changes. On drop, the position and the new top z are saved. Within 40px of the board's edge, the board auto-scrolls at 10px per frame (the same values as list dragging). Touch: dragging starts straight away on the title, so a touch on the title can't be used to scroll the board.
- **Placing a new note:** its centre goes to the centre of the current view, nudged down and right by 16px for each note already at exactly that spot.
- **Dragging from the bench:** a press on a row's handle (or anywhere else on the row) picks the note up. While dragged, it's drawn as it will look on the board. Dropped on the board, it's placed where it was let go, on top. Dropped anywhere else, it goes back to the bench.

### The ellipsis menu
- A list like the tag dropdowns, opened under the button. It closes on choosing an option, a click elsewhere, or Escape.
- The list actions use the same labels as the buttons' tooltips, each with its icon. Options the user's permission doesn't allow aren't shown.
- **Edit** opens the new-note area in edit mode, as in the list. **Long notes** also get the option that opens the long editor, as in the list.
- **Send to back** and **Bring to front** are greyed out when the note is already there.

### Device position
- Saved in local storage as `nwsnotes.whiteboard.<tabId>`: the board coordinate at the top-left of the view (until stage 5, which changes it to the middle of the view and the zoom; see "Zoom" below). It's written as the board scrolls, at most a few times a second. Each browser tab writes its own position, so the last to move wins. A browser tab that's already open doesn't follow other browser tabs.

### Zoom (stage 5)
- **Drawing:** the content element stays sized to the scroll extent, multiplied by the zoom. Inside it, one layer holds the notes at their board coordinates, scaled with `transform: scale(zoom)` from its top-left corner. Board coordinates, the stored layout and the API don't change. No `will-change` on the layer, so text is redrawn sharply once zooming stops.
- **The button bar** is drawn by the board (`Whiteboard.tsx`), as the zoom is the board's own: the page passes its bench toggle (`BenchToggle` in `WhiteboardBench.tsx`) to go first, and the zoom buttons (`ZoomControls`) follow. So zooming doesn't draw the page again, and the notes are only drawn again when they change. The buttons' names are "Zoom out", "Zoom in", "Zoom to fit all" and, for the percentage, "Zoom 75%: back to 100%".
- **Zoom levels** are kept as a number (1 is 100%), clamped to 0.25 to 2. The steps for the buttons, and stepping from a level between two steps, are in `shared/src/whiteboard.ts` (`zoomStep(zoom, direction)`), as is the maths that keeps a point still while zooming (`zoomAround(view, point, newZoom)`).
- **Zoom to fit all** is `fitView(notes, size)` in `shared/src/whiteboard.ts`: the notes' bounding box (measured sizes), with 24 screen pixels round it, at the largest zoom that fits it across and down, no more than 1 and no less than 0.25, centred on the box's middle.
- **Conversions:** every place that turns a screen point into a board point, or back, divides or multiplies by the zoom: `boardPoint` on the board's handle (drops), the middle of the view (new notes), panning, and the extent. The scroll extent's margin of half a viewport is measured in screen pixels, so it's half a viewport divided by the zoom in board pixels. A new note's 16px nudge stays 16 board pixels.
- **Ctrl+wheel and trackpad pinch:** Chrome, Edge and Firefox send a trackpad pinch as a wheel event with `ctrlKey` set, so one handler covers both. The board listens to `wheel` with `{ passive: false }`, and with Ctrl or Cmd held it calls `preventDefault()` (so the browser doesn't zoom the page) and multiplies the zoom by `Math.exp(-deltaY * 0.01)`, with `deltaY` converted to pixels when `deltaMode` is lines (×16) or pages (× the view's height). Each event counts for at most 25 pixels either way, so a mouse wheel's notch (about 100 pixels) zooms by about 28% rather than nearly three times, while a trackpad pinch's many small events are unaffected. Safari on a Mac sends a trackpad pinch as `gesturestart`, `gesturechange` and `gestureend` instead, with a `scale`: the board takes those too, calling `preventDefault()`, and sets the zoom to the zoom at `gesturestart` times `scale`.
- **Touch pinch:** the board has `touch-action: pan-x pan-y`, so one finger scrolls it natively but the browser never zooms the page from it. The pinch uses Touch Events, because the browser takes over Pointer Events for its own scrolling (it sends `pointercancel`). The board listens to `touchstart` and `touchmove` with `{ passive: false }`. While two fingers are down on the board, it calls `preventDefault()` on `touchmove` (so the browser neither scrolls nor zooms the page) and sets the zoom to the zoom at the start times the change in the distance between the fingers. The point between them also pans the board as it moves. A third finger is ignored. One finger is left to native scrolling, as now. The notes page's own pinch (which changes the Zoom setting, Specs/notes.md) leaves the board alone: the board has `data-own-pinch`, which `pinchZoom.ts` skips. A pinch that starts while a note is being dragged is ignored; a finger pressed on a note's title that hasn't picked it up yet is let go, so the pinch doesn't move the note.
- **Smooth zooming** is applied at most once a frame (`requestAnimationFrame`), using the latest event.
- **Dragging at a zoom:** `WhiteboardDrag.tsx` draws the copy scaled by the zoom from the point where it's held, so it stays under the pointer as it was picked up. A bench note is still held 16px in and 12px down, in screen pixels. Edge scroll speeds and distances stay in screen pixels.
- **Handwritten titles** keep their current fitting to 200 board pixels and are scaled with the rest.
- **Device position, from stage 5:** `nwsnotes.whiteboard.<tabId>` holds `{ cx, cy, zoom }`: the board coordinate at the middle of the view, and the zoom. Saving the middle, rather than the top-left, means the same notes stay in view when the window is a different size or the zoom changes. An older saved `{ x, y }` is read as that top-left corner at 100%. It's written as now: at most every 300ms while the board moves or zooms, and once more on leaving the tab.
- **Starting zoom:** the saved zoom, or 100% with none. Opening a board with no saved position still centres it on its notes, at 100%.

### Features that don't apply on a whiteboard tab
- **Edit-order mode:** the edit-order button is hidden.
- **Multi-select:** greyed out ("Not available on a whiteboard") for now.
- **Adding at the top** (Ctrl+Enter, long press): adds normally, in the middle of the view.
- **Side by side:** a whiteboard tab in a side-by-side column shows as a normal list there. The board appears only when the tab is shown on its own.
- **The long editor** covers the board, as it covers the list.
- **Dragging onto another tab** (edit-order mode only) isn't available from the board.

### Built in stage 1
- **Pruning:** the store keeps the rows with the rest of its data, so a save that removes a tab (deleting it, or going back in the History to before it), or deletes this notebook's notes (Empty Bin, cancelling a new long note, going back to before a note was added), removes their rows in the same transaction. Tab ids can be given again, so a new tab never inherits an old tab's rows. Rows of notes shared with the user are kept until GET /api/notes no longer sends them (the note is no longer shared, or its owner deleted it).
- **Order:** rows are kept and sent sorted by tab, then z, then note id.
- **A placement doesn't need the tab to be a whiteboard at that moment** (one sent from offline after the tab went back to a list is kept), only that the tab exists and isn't a pinned note's. Benching a note that isn't on the board succeeds and changes nothing.
- **The tab editor** keeps a stored `layout` when the tab is saved, until stage 2 adds its switch.
- **Live updates:** placing and benching tell the user's other pages, but not the people the user's tags are shared with (the rows are only the user's own). A long note's autosave still joins its change after a placement meanwhile.
- **Older copies:** the app's offline copy of GET /api/notes from before stage 1 has no `whiteboards`; the app should read a missing list as empty.

### Tests
- A new `whiteboard.spec.ts`: turning the layout on and off; the bench listing benched notes, hiding and showing; dragging from the bench to the board; moving a note; z-order menu options; Hide; a new note placed in the middle of the view; panning by dragging empty space; edge auto-scroll; position remembered after a reload; layout shared with a second page via live update; filter row hiding board notes.
- Unit tests in `shared/test/` for the scroll extent and placement maths (a new `shared/src/whiteboard.ts`), and for `validateTab` with `layout`.

### Built in stage 2
- **The board** (`client/src/Whiteboard.tsx`, with the note in `BoardNote.tsx`) replaces the list on a whiteboard tab shown on its own. It draws the tab's placed notes that pass the filter row and the search, in z order (then note id). Notes with no place are the bench (stage 3) and aren't drawn.
- **No hierarchy or sort:** the listing is worked out with the tab's Show in hierarchy and Sort by taken off, so a board is never a tree or sorted; the tab keeps their stored values.
- **Scroll extent and start:** worked out by `scrollExtent` and `startingView` in `shared/src/whiteboard.ts`. The extent is worked out again after every scroll, pan, move or resize; when it grows to the left or top, the scroll position moves with it so the view doesn't jump.
- **Panning:** a left-button mouse drag on empty board (not over the scrollbars). Touch pans by native scrolling. Dragging past the extent grows it.
- **Device position:** `nwsnotes.whiteboard.<tabId>` holds `{ x, y }`, written at most every 300ms while the board moves, and once more on leaving the tab. It's only written once the board has moved on this page, so a board never opened at the middle of its notes doesn't pin that middle.
- **The ellipsis button** is drawn, greyed out, until stage 4 gives it its menu.
- **The Layout switch** is built in the tab editor behind `LAYOUT_SWITCH_SHOWN` (`TabEditPage.tsx`), which stage 4 turns on. While Whiteboard is chosen, "Show in hierarchy" and "Sort by" are hidden.
- **Older copies:** `App.tsx` passes a missing `whiteboards` as an empty list.

### Built in stage 3
- **Bar and bench** (`client/src/WhiteboardBench.tsx`): the button bar floats over the board's bottom-left corner, clear of the horizontal scrollbar; its toggle (`faLayerGroup`) shows or hides the bench and carries a badge with the number of benched notes (not drawn at 0, and kept while the bench is hidden). The bench floats just above the bar and is shown at first, for each time a whiteboard tab is opened. Its rows are `li[data-bench-note-id]`: a drag handle (not yet draggable) and the title cut to 20 characters including its ellipsis; a handwritten note shows "Handwritten note". The list scrolls vertically.
- **Bench contents:** the notes the tab shows (tab filter, filter row, search) that have no row, in the tab's usual order.
- **A new note** from the add area is placed once the add has been saved, so only online: `newNotePlace` and `topZ` (`shared/src/whiteboard.ts`) put its centre at the centre of the view (asked of the board through its handle), nudged 16px down and right for each note already at exactly the spot it would take (repeating, so notes added one after another fan out), with the z above the tab's highest. A note's size isn't known before it is drawn, so its centre uses `estimateNoteSize`, which can be some pixels out. The place is saved before the note and its row are added to the page, so the note never shows on the bench first. If saving the place fails the note stays on the bench, with a notice. Offline, the note keeps its temporary id and stays on the bench until stage 4.
- **Adding at the top** (Ctrl+Enter, long press) adds as usual on a whiteboard: no order change, and no "adding at the top isn't available offline" notice.
- **Edit-order** is hidden on a whiteboard tab (and ends if the tab becomes one). **Multi-select** is greyed out, with the tooltip "Not available on a whiteboard".

### Built in stage 4
- **Dragging** (`client/src/WhiteboardDrag.tsx`): a press on a placed note's title, or on a bench row, starts a drag once the pointer has moved 5px. A copy of the note follows the pointer, fixed to the screen above everything; the note itself is hidden where it was until the drop. A bench note is held 16px in and 12px down from its top-left corner. Escape, or a cancelled pointer, ends the drag with nothing changed. The click that ends a drag is swallowed, so a drag that ends on a link in the title doesn't follow it; a plain click still does.
- **Touch on the bench:** a mouse can drag a bench row from anywhere on it, but a finger or pen only from its handle, so a finger can still scroll the bench. A placed note's title drags straight away for a finger too (`touch-action: none` on titles and handles).
- **The drop** places the note where its copy is, in board coordinates (`boardPoint` on the board's handle), on top: `frontZ` in `shared/src/whiteboard.ts` gives one more than the highest other note, or keeps the note's own z if it's already strictly on top. Let go off the board, or over the bench or the button bar, and nothing changes: a placed note goes back where it was and a bench note stays on the bench (benching is only through Hide).
- **Edge scroll:** while a note is held within 40px of the board's inside edge, the board scrolls that way (up to 10px a frame, faster nearer the edge), and the note keeps its place under the pointer. It only starts once the pointer has been more than 40px inside the board during this drag, so a note picked up off the bench at the bottom-left corner doesn't scroll the board straight away.
- **The ellipsis menu** (`BoardNote.tsx`) has three groups: Hide; the actions the list's buttons give for the note (Edit note, Waiting or Reinstate, Archive or Move to bin, Set or Change due date; only the owner's, as in the list); Send to back (`backZ`) and Bring to front, each greyed out when the note is already there. The list actions save an open edit first, as the list's buttons do.
- **Saving a place** is shown straight away and sent through the offline outbox (`placeOnWhiteboard` and `benchFromWhiteboard` in `client/src/offline.ts`). Offline, a `whiteboard` entry waits in the outbox; a later change to the same note on the same tab replaces it. The waiting places are kept in the outbox's pending changes (`places`) and laid over the server's rows, so a reload while offline still shows them. A note added offline is placed with its temporary id, which is swapped for the real one when the note is saved, before its place is sent. If the server refuses a place (not offline), the change is undone, with a notice. A 404 on sending (the tab or note has gone meanwhile) is dropped.
- **The Layout switch** is shown in the tab editor.

### Text labels (stages 6 and 7)
- **Stored on the server, per tab,** in a new table `whiteboard_labels (user_id, tab_id, label_id, x, y, text, size)`, so every device sees the same labels. They're the user's own, like note positions: on a tab whose notes are shared with others, only the user sees their labels.
- **Ids** are made by the app (a UUID), not the server, so a label added offline needs no temporary id. `label_id` is unique per user.
- **Coordinates** are whole board pixels to the label's top-left corner, with the same limits as notes (`WHITEBOARD_COORDINATE_MAX`).
- **Text:** plain text, 1 to 500 characters once trimmed. Line breaks (from pasting) become spaces when saved. **Size:** `"title"`, `"heading"`, `"normal"` or `"small"`. Both checked by `validateWhiteboardLabel` in `shared/src/index.ts`.
- **API:**
  - `PUT /api/tabs/:id/whiteboard-labels/:labelId` with `{ x, y, text, size }` adds or changes a label (whole label each time).
  - `DELETE /api/tabs/:id/whiteboard-labels/:labelId` deletes it. Deleting a label that isn't there succeeds and changes nothing.
  - The labels come with the tabs in `GET /api/notes`, as `whiteboardLabels`, sorted by tab, then label id. An older offline copy without them reads as none.
  - Each change goes out to the user's other open pages as a live update. If two devices change the same label, the last save wins.
  - Changes go through the offline outbox (`label` entries, keyed by label id; a later change to the same label, a delete included, replaces the waiting one, and deleting a label the server never had succeeds). Waiting labels are laid over the server's (`labels` in the outbox's pending changes), like waiting places, so a reload while offline still shows them. A 404 on sending (the tab has gone) is dropped.
- **Like note positions,** labels aren't in History or Undo. Deleting a tab deletes its labels, in the same transaction; going back in the History to before a tab existed does too. Turning a tab back into a list keeps its labels, which come back if it becomes a whiteboard again.
- **Backups:** save-file version 4 adds `whiteboardLabels`. Version 3 and older files are read with none. `Specs/data.md` is updated to match.
- **Drawing:** a labels layer inside the scaled board layer, before the notes layer, so labels are under every note. Labels are drawn in label id order. Each is a `div[data-label-id]` with `max-width: 400px`, sized to its text. Sizes: Title 2.25× the list's text size and bold; Heading 1.5× the list's text size and bold; Normal the list's size; Small 0.85×. The colour is the theme's secondary text colour, so it suits light and dark themes.
- **Where labels count:** the scroll extent (`scrollExtent`), the starting view of a board with no saved position (`startingView`) and Zoom to fit all (`fitView`) are given labels' measured boxes along with the notes' (the functions themselves are unchanged: they take any boxes). Zoom to fit all is greyed out only when the board shows no notes and has no labels.
- **Panning and moving:** a press on a label's text starts a drag once it has moved 5px, through `WhiteboardDrag.tsx` as for notes (the copy drawn at the board's zoom; edge scroll; Escape cancels). On drop, the label's new place is saved. A press on the board outside the text, even inside the label's box, pans. Touch: dragging starts straight away on the text, as on a note's title (`touch-action: none` on the text only).
- **Adding:** Add text places the new label with `newNotePlace` (using an estimated size for an empty Normal label, and the other labels' places as `taken`), then opens it for editing. It's saved when editing ends; one left empty is dropped without ever being saved.
- **Editing in place:** the label's text is swapped for a single-line text box (`textarea` with Enter caught, so the text can wrap while typing), in the same place, at the board's zoom, holding the label's text selected. It opens at the text's width (at least 160px) and, where the browser has `field-sizing: content`, grows with the text up to 400px. A press on it doesn't pan the board. Enter saves, Escape cancels (only the label's edit, not a note's), and a press anywhere else, or losing focus, saves. Two clicks or taps within 300ms on the same label open it (worked out from `click`, so it's the same for a mouse and a finger, and the click that ends a drag doesn't count).
- **Menu:** the same list as a note's ellipsis menu, opened under the label's button, with Edit, then Title, Heading, Normal and Small (the current size ticked), then Delete. On touch, a tap on a label shows its button until a tap elsewhere. The button (28px, its icon 16px) sits against the label's right edge, so the pointer never leaves the label on its way there, and hides 300ms after the pointer leaves (a CSS `visibility` transition delay). It's scaled by the inverse of the zoom (`--board-zoom`, set on the scaled layer) from the label's corner, so it's 28px on screen at every zoom; being absolutely placed, it isn't part of the label's measured size.
- **Undo after deleting:** the page's notice gets an optional action button. "Label deleted" stays for 8 seconds; Undo puts the label back with the same id, place, text and size.
- **On a list tab, or side by side,** labels aren't shown.

### Rectangles (stages 8 and 9)
- **Stored on the server, per tab,** in a new table `whiteboard_rects (user_id, rect_id, tab_id, x, y, width, height)`, like labels: the user's own, not in History or Undo, deleted with their tab (or when going back in the History to before the tab existed), kept while the tab is a list. A change to rectangles alone, like one to labels, doesn't tell the people the notebook is shared with.
- **API:** `PUT /api/tabs/:id/whiteboard-rects/:rectId` (the whole rectangle) and `DELETE` the same, as for labels; a rectangle that isn't there is fine to delete. The rectangles are in `GET /api/notes` as `whiteboardRects`, sorted by tab, then id. Each change goes out to the user's other open pages as a live update; if two devices change the same rectangle, the last save wins.
- **Ids** are made by the app: a UUID, version 7 (`newWhiteboardItemId` in `shared/src/index.ts`), which starts with the time it was made, so sorting by id puts newer rectangles last. They're drawn in id order, so the newer is on top. Ids are kept in lower case; any UUID is accepted.
- **Coordinates and size:** whole board pixels, `x` and `y` to the top-left corner of the outline's outside edge, with the same limits as notes (`WHITEBOARD_COORDINATE_MAX`); `width` from 60 and `height` from 40 (`WHITEBOARD_RECT_MIN_WIDTH`, `WHITEBOARD_RECT_MIN_HEIGHT`), each at most `WHITEBOARD_COORDINATE_MAX`. Checked by `validateWhiteboardRect`.
- **Offline:** changes go through the outbox (`rect` entries, keyed by rectangle id, a later change replacing a waiting one), and waiting rectangles are laid over the server's (`rects` in the pending changes), as for labels. A 404 on sending (the tab has gone) is dropped.
- **Backups:** save-file version 6 adds `whiteboardRects`. Version 5 and older files are read with none. `Specs/data.md` is updated to match.
- **Drawing:** a rectangles layer inside the scaled board layer, before the labels layer. Each is a `div[data-rect-id]` placed and sized from its data (no measuring), `box-sizing: border-box` with a 2px border in the theme's secondary text colour. The rectangle's own box takes no presses (`pointer-events: none`); its parts that do are:
  - **Four edge strips** (`.board-rect-edge`), 10px wide on screen (`calc(10px / var(--board-zoom))`), centred on the outline, with `cursor: move` and `touch-action: none`.
  - **Four corner handles** (`.board-rect-handle`), 10px squares on screen centred on the corners, with resize cursors, shown (with a 300ms delay before hiding, like the label's button) while the rectangle is hovered, selected or has its menu open. A 16px-square invisible area round each takes the press, so it's easy to catch.
  - **Four corner areas** (`.board-rect-corner`), each a square inside a corner, 40px on screen but at most half the rectangle's width and height. They have no press handlers, so a press on one pans the board, but the pointer over one counts as over the rectangle (for its handles and button).
  - **Four ellipsis buttons** (`.board-rect-menu`), one per corner, 28px on screen (scaled by the inverse of the zoom from the corner), 8px in from each side of their corner. The rectangle works out which corner the pointer is nearest as it moves over any of these parts, and shows that corner's button only if the pointer is within 40px (on screen) of the corner. A click or tap on an edge strip (let go within 5px of where it was pressed, worked out from the pointer rather than `click`, which a browser doesn't always send for a tap) selects the rectangle and picks the corner nearest it. The edges and handles are drawn over the buttons, so on a rectangle that's small on screen a button never covers its outline.
- **Where rectangles count:** in the scroll extent, the starting view, and Zoom to fit all, with their boxes from their data. Zoom to fit all is greyed out only when there are no notes, labels or rectangles.
- **Drawing mode:** while it's on, the board takes every press itself, in the capture phase, before notes, labels or rectangles see it, and has `touch-action: none` and a crosshair cursor. The press captures the pointer; a dashed outline (`.board-rect-draft`) shows the rectangle as it's drawn, in board coordinates from `boardPoint`, so it's right at any zoom. The board doesn't scroll at its edges while drawing.
- **Moving** goes through `WhiteboardDrag.tsx` as for labels (`pressRect`, `renderRect`, `onDropRect`): picked up after 5px, the copy drawn at the board's zoom, edge scroll, Escape cancels; let go off the board, or where it was, nothing is saved.
- **Resizing** is done in `BoardRect.tsx`: the handle captures the pointer, and the rectangle is drawn at its new size as the pointer moves (the opposite corner fixed, the size held at the minimum rather than flipping over); it's saved on letting go, if it changed. Escape cancels. The board doesn't scroll at its edges while resizing.
- **On a list tab, or side by side,** rectangles aren't shown.

### Built in stages 6 and 7
- **Data:** `WhiteboardLabel`, `validateWhiteboardLabel`, `labelText` and `isWhiteboardLabelId` in `shared/src/index.ts`; `saveWhiteboardLabel` and `deleteWhiteboardLabel` in the store, with labels of deleted tabs (or pinned notes' tabs) dropped in the same save (`keptLabels`). A change to labels alone, like one to places alone, doesn't tell the people the notebook is shared with, and doesn't stop a long note's next autosave joining its change. Ids are kept in lower case. A PUT with a label id already on another tab moves it to this one.
- **The board:** `client/src/BoardLabel.tsx` draws a label, its menu and its editor. `Whiteboard.tsx` takes `labels` and `renderLabel` and measures `[data-label-id]` with the notes. Presses on `.board-label-text`, `.board-label-menu` and `.board-label-editor` don't pan. The label's text is an inline block, as `touch-action: none` is ignored on inline boxes. `WhiteboardDrag.tsx` drags a note or a label (`pressLabel`, `renderLabel`, `onDropLabel`); a label let go where it was isn't saved.
- **Add text** is `AddTextButton` in `WhiteboardBench.tsx`, after the bench toggle, greyed out while a new label is being typed. The new label is the notes page's `draftLabel` until it has text.
- **Notices** can carry one button (`action`); a notice with one stays 8 seconds rather than 4.

## Build stages

Built in nine stages, each its own pull request with its own tests, merged before the next starts (apart from stages 6 and 7, and stages 8 and 9, each pair built together in one). Each stage must leave the app working. Every note starts on the bench and can only be dragged onto the board from stage 4, so the Layout switch stays hidden in Settings until stage 4 is merged. Until then, tests turn whiteboards on through the API.

1. **Data (built):** the `layout` field on tabs and its check in `validateTab`; the `whiteboard_notes` table; `PUT` and `DELETE /api/tabs/:id/whiteboard/:noteId`; the layout in `GET /api/notes`; live updates; removing rows when a tab is deleted or the Bin is emptied; read-only shared notes allowed; backup and restore (save-file version 3). Tests: unit tests for `validateTab`, and API tests. *Riskier stage: review it closely, or build it with Opus.*
2. **Board display (built):** the Layout switch in Settings, built but hidden (hiding "Show in hierarchy" and "Sort by" while Whiteboard is chosen); the board replacing the list, with placed notes drawn at their positions in z order (look, width, wrapping around the ellipsis button, pills); the scroll extent and always-visible scrollbars; panning by dragging empty board; the remembered view position; side-by-side columns showing a whiteboard tab as a list. Tests: `shared/src/whiteboard.ts` extent maths, and the display, panning and position parts of `whiteboard.spec.ts`.
3. **Bench and new notes (built):** the floating button bar and bench toggle (with count badge); the bench list and scrolling (rows with their drag handles, not yet draggable); new notes from the add area placed in the middle of the view while online (placement maths in `shared/src/whiteboard.ts`; offline, the new note stays on the bench until stage 4); edit-order hidden, multi-select greyed out, adding at the top adding normally. Tests: the bench and new-note parts of `whiteboard.spec.ts`.
4. **Moving notes (built):** dragging from the bench to the board, and dragging a placed note by its title, both with mouse and touch; edge auto-scroll; bring to top on drop; the ellipsis menu with Hide, the list actions, Send to back and Bring to front; layout changes and new-note placement through the offline outbox (temporary ids). The Layout switch is shown from this stage. Tests: the dragging, z-order, menu and offline parts of `whiteboard.spec.ts`. *Riskier stage: review it closely, or build it with Opus. Try it by hand on a touchscreen as well as with a mouse.*
5. **Zoom (built):** the zoom buttons and percentage in the button bar, and Zoom to fit all; Ctrl/Cmd+wheel and trackpad pinch (including Safari's gesture events); two-finger touch pinch; the scaled board layer and every screen-to-board conversion; dragging at a zoom; the device position as `{ cx, cy, zoom }`, reading the older `{ x, y }`. Tests: unit tests in `shared/test/` for `clampZoom`, `zoomStep`, `zoomAround` and `fitView`; in `whiteboard.spec.ts`, the buttons stepping, greying out at the limits and going back to 100%; Zoom to fit all showing every note, not past 100%, and greyed out with no notes; Ctrl+wheel keeping the note under the pointer in place; a two-finger pinch on the tablet project (two touch points sent through Chromium's `Input.dispatchTouchEvent`, so skipped on other browsers); a note dragged from the bench, and one moved, landing where they're let go at 50% and 150%; a new note at the middle of the view at a zoom; the zoom and position remembered after a reload; an older `{ x, y }` position still opening at its place. *Riskier stage: every coordinate conversion changes. Review it closely, or build it with Opus. Try it by hand with a mouse wheel, a Mac trackpad in Safari and Chrome, and a touchscreen.*
6. **Label data (built, with stage 7):** `validateWhiteboardLabel` and the `WhiteboardLabel` type in `shared/src/index.ts`; the `whiteboard_labels` table; `PUT` and `DELETE /api/tabs/:id/whiteboard-labels/:labelId`; the labels in `GET /api/notes`; live updates; removing a deleted tab's labels; backup and restore (save-file version 4, still reading version 3); `Specs/data.md`. Tests: unit tests for `validateWhiteboardLabel` (text length and trimming, line breaks, sizes, coordinate limits), and API tests.
7. **Labels on the board (built):** the labels layer and its look; Add text in the button bar; editing in place (double-click, double-tap, the menu); dragging labels; the label menu with sizes and Delete; the notice's Undo button; labels in the scroll extent, starting view and Zoom to fit all; the offline outbox for labels. Tests: in `whiteboard.spec.ts`, adding a label in the middle of the view and typing in it; an empty new label not saved; editing by double-click and Escape cancelling; changing size; a label dragged landing where it's let go, at 100% and 50%; a note dragged over a label drawn above it; panning from empty space beside a label; the filter row leaving labels shown; Delete and Undo; labels kept after a reload and shown on a second page by live update; a label added offline saved once back online; Zoom to fit all including a label far from the notes. *Try it by hand on a touchscreen (double-tap, tap for the menu, dragging) as well as with a mouse.*
8. **Rectangle data (with stage 9):** `validateWhiteboardRect`, `newWhiteboardItemId` and the `WhiteboardRect` type in `shared/src/index.ts`; the `whiteboard_rects` table; `PUT` and `DELETE /api/tabs/:id/whiteboard-rects/:rectId`; the rectangles in `GET /api/notes`; live updates; removing a deleted tab's rectangles; backup and restore (save-file version 6, still reading version 5); `Specs/data.md`. Tests: unit tests for `validateWhiteboardRect` (sizes, minimums and coordinate limits) and `newWhiteboardItemId` (a version 7 UUID, in time order), and API tests.
9. **Rectangles on the board:** the rectangles layer and its look; Add rectangle and drawing mode; moving by the outline; resizing by the corners; the corner ellipsis buttons and the menu with Delete and Undo; rectangles in the scroll extent, starting view and Zoom to fit all; the offline outbox for rectangles. Tests: in `whiteboard.spec.ts`, drawing a rectangle (and one too small not being added, and Escape turning drawing off); drawing at 50%; a press inside a rectangle panning; moving by the outline; resizing from a corner, held at the minimum; the button showing at the corner the pointer is near, and Delete and Undo; the newer rectangle drawn on top; rectangles kept after a reload and shown on a second page by live update; a rectangle added offline saved once back online; Zoom to fit all including a far rectangle; on the tablet, drawing with a finger and tapping the outline for the handles and button. *Try it by hand on a touchscreen as well as with a mouse.*
