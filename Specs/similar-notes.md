# Similar notes while typing

## Similar notes while typing

Whilst I am typing a new regular note, the system checks for any similar notes and shows those to me, so that I can edit a note I already have instead of adding the same thing again.

This checking can be turned on for the tabs I choose. It is off by default.

It looks for matches across my whole notebook. Usually the match I'm interested in is one that isn't in the current tab, so matches from other tabs are shown before matches within the current tab.

A note is similar when it has at least 2 words in common with what I'm typing. Checking starts once the whole second word has been typed. At most 3 matches are shown, in a panel just above the box I'm typing in.

For each match there are two choices:
1. Discard what I've typed and edit this found note instead.
2. Discard what I've typed and edit this found note instead, with its tags already changed so that if or when I save it (without making any further tag changes) the note moves into the current tab.

The panel also has:
1. An "All tabs" tickbox, ticked by default: when unticked, only notes in the current tab are checked.
2. An "Include archived" tickbox, ticked by default: when unticked, Waiting, Archived and Bin notes are left out.
3. A button to hide the panel until the next note.

Handwritten notes are left out.

## Agreed technical decisions

### The tab setting
- Each tab has an on/off switch, **Similar notes while typing** ("Off" / "On"), on its edit page under Show in hierarchy, with a hint saying what it does. Off by default.
- Stored on the tab as `similarNotes: true` (`Tab.similarNotes`, `TabRequest.similarNotes`, checked by `validateTab`); off isn't stored. Saved with the notes, so it's the same on every device.
- Only the user's own tabs have it: not "All" (every note is on "All", so there are no other tabs to put first, and no tab to move a note into), not pinned-note or menu tabs, and not temporary tabs.

### When it checks
- Only while adding a typed regular note on a tab with the setting on: not while editing a note, selecting notes, writing with the stylus, or showing a long note's tags.
- It starts once two whole words have been typed: words followed by a space or punctuation, so it doesn't change while a word is still being typed (`wholeWordsTyped`). Every word counts towards the two, common ones too.
- Only those whole words are compared. Words are letters and digits, compared in lower case, with a plural "s" taken off (not from words of 3 letters or fewer, or ending "ss"), so "taps" matches "tap". Very common words ("the", "and", "to", ...) and single letters never count as a word in common (`similarWordsOf`).

### Which notes, in what order
- The notes checked are the user's own typed regular notes: not long notes, handwritten notes, or notes shared with them by someone else. With **All tabs** unticked, only the notes the current tab shows (going by the tab's own definition, not the filter row). With **Include archived** unticked, only New and Active notes.
- A note is similar with at least 2 words in common (`findSimilarNotes`). They're shown best first: notes the current tab doesn't show first, then those with more words in common, then the newest. At most 3.
- "On the current tab" means the tab's definition shows it (its tags, properties and parent notes); a Bin note only if the tab ticks Bin.

### The panel
- It sits just above the add area, over the bottom of the list, as wide as the add area's form (at most 768px) and centred like it. It isn't part of the add area, so it doesn't change the add area's height. It's a region labelled "Similar notes".
- Its header: a magnifying glass and "3 similar notes" (or "1 similar note"), the **All tabs** and **Include archived** tickboxes, and an X button, "Hide similar notes until the next note".
- The two tickboxes start ticked and are remembered on the device (local storage, `nwsnotes.similarNotes`), the same for every tab.
- Each match is a row in the note's own colour (its tag's tint, or the Waiting, Archived or Bin colour). Archived and Bin rows have white text here, unlike the list, as the panel is there to be read. The row shows the title with the words in common highlighted, its Lifetime if Waiting, Archived or Bin, where it is ("On Home", "On this tab", "On Home, Shopping +1"), and its creation date ("Cr. 02/12").
- At the bottom: "Press Enter to add yours as a new note anyway." Enter and + add the note as usual.
- Using the X or either tickbox puts the cursor back at the end of the title box, so typing carries on.
- **Hide** hides it until the next note: until the title box is empty again (the note was added or the box cleared).

### The two buttons on each match
- **Edit this note instead** (`fa-pen`): drops what was typed and edits the note in the add area, exactly as its own Edit button does. Either button leaves the title box focused with the cursor at the end of the note's title, ready to type.
- **Edit this note instead, moving it into [tab]** (`fa-file-import`): the same, but the tag choices (and parent) are already changed so that the note is on the current tab once updated. Nothing is saved until Update; Cancel leaves the note as it was.
  - The tags are the ones dragging it onto the tab would give (`tagsForTabMove`, from "All", so no tags are taken off for leaving another tab): for each of the tab's categories it keeps a tag it has, or gets the tab's first tag (replacing its tag in a single-select category); the tab's crossed tags come off. If the tab has parent notes and the note isn't under one, its parent becomes the first (`parentForTabMove`).
  - The button is greyed out, with the reason as its label, when that can't be done by editing: the note is on the tab already; it's in the Bin; the tab needs a different Lifetime (editing never changes a note's Lifetime); the tab can't take the note (as for dragging, e.g. its tags are shared with the user); or the note still wouldn't match the tab (e.g. its Properties).

### Tests
- `shared/test/similarNotes.test.ts`: when checking starts, the words compared, two words in common, the order (other tabs first), at most 3, handwritten notes left out, and the highlighted parts of a title. `validation.test.ts`: the tab setting.
- `e2e/tests/similar-notes.spec.ts` (desktop): the switch (off by default, saved), no panel on a tab without it, starting after the second whole word, other tabs first, the tickboxes (ticked by default, remembered), both edit buttons (each leaving the cursor at the end of the title; the second moving the note into the tab on Update), the second greyed out for a note on the tab, and Hide until the next note.
