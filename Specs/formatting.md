# Text formatting

## Text formatting
Typed note titles and typed long note contents support a simple kind of markdown:
*text* renders as bold, with the asterisks disappearing.
_text_ renders as underline, with the underscores disappearing.
/text/ renders as italic, with the slashes disappearing.
-text- renders as strikethrough, with the dashes disappearing.
#text# renders with a bright yellow background (highlighted), with the hashes disappearing.
In long note details only (not titles), @text@ renders with a red/pink background and $text$ with a green background, with the markers disappearing.
Formatting resets at the start of a new line.
In long note details only (not titles), "[ ] " at the start of a line is a tickbox. "[x] " is a ticked one, and the rest of its line is struck through. Clicking or tapping a tickbox ticks or unticks it. Typing "[]" and then text spaces it out to "[ ] " once the text starts.
In the long editor's text box, the formatting should show while typing (the markers can stay visible there).
In typed note titles in the notes list, and in typed long note details, web addresses are clickable links that open in a new tab.

The whole app should use the font Atkinson Hyperlegible.

## Agreed technical decisions

### Text formatting
- **Stored as typed:** the markers are kept in the text as typed. The server and the save-files don't change. Formatting is only how the app shows the text.
- **No library:** a small parser in the app turns each line into React elements, with no HTML strings, so nothing typed can inject code into the page.
- **When a marker counts** (the rule Org-mode uses), so everyday text like "and/or", "12/11/2026", web addresses, `file_name`, "2*3*4", "well-known", "- a list item" and "C#" stays as typed:
  - An opening marker is at the start of a line, or after a space or one of `( [ { " '`, and is followed by a character that isn't a space.
  - The closing marker is the next same marker on that line that comes straight after a character that isn't a space, and is followed by the end of the line, a space, or punctuation (`. , ; : ! ? ) ] } " '` or another marker).
  - The text between the two markers needs at least one character.
  - A marker without a partner on the same line just shows as typed. Formatting never carries onto the next line.
- **Combining:** markers can be nested, e.g. `*_bold and underlined_*`.
- **Where it shows formatted** (with the markers hidden):
  - typed note titles in the notes list, long notes included.
  - Everywhere else a title is shown as plain text, the markers are removed: the child notes' parent pill, reminder notifications, and notices that name a note.
- **Where the markers show as typed:** the new-note and edit title boxes, and the long editor's title box.
- **The long editor's text box (typed details):** the formatting shows while typing, with the markers dimmed in grey.
  - It uses two exactly overlapping layers: a display layer underneath with the formatted text, and the real text box on top with invisible text, so typing, the cursor, selection, autocorrect, copy and paste and undo all work as before.
  - Every letter must stay the same width in both layers, so nothing can drift. In the display layer, bold is drawn as the upright letters with a thin outline (`-webkit-text-stroke`) instead of a bolder weight, and italic is the slanted upright letters (the font has no italic version). Underline, strikethrough and the highlight don't change widths.
  - Both layers use the same font, size, line height, padding and wrapping, and scroll together.
- **In the list:** bold uses the font's real bold weight, as nothing needs to line up there.
- **Highlight:** a bright yellow background (`#ffff00`) with black text, so it reads the same whatever the text colour around it. Underline and strikethrough together show both lines.
- **Red and green highlights (long details only):** `@text@` has a pink-red background (`#ff9eb5`) and `$text$` a green one (`#7dff8a`), both with black text. They follow the same marker rules as the others, so "a@b.com", "$5 to $10" and "@home and @work" stay as typed. In titles "@" and "$" are always just text. They show in the long editor's text box (markers dimmed) and in Print, and "Read details" in Conversation leaves the markers out. The placeholder's formatting list includes "@text@ for a red highlight" and "$text$ for a green highlight".
- **Search** matches the text as typed, so searching "bold" finds `*bold*`.
- **Handwritten titles and drawn details** aren't affected.
- **Pasted images:** a line of long details that's an image (`[image:<id> <lines>]`) is never formatted: it shows the image (see "Pasted images" in [long-form.md](long-form.md)).

### Links in titles and long details
- **What counts:** text starting "https://", "http://" or "www." at the start of a word, up to the next space. "www." addresses open with "https://". Punctuation that ends the sentence (`. , ; : ! ? " '` and the formatting markers) isn't part of the link, nor is a closing bracket without its opening one in the address, so "(see https://a.com/x)." links just "https://a.com/x" while "https://en.wikipedia.org/wiki/Foo_(bar)" keeps its brackets. Found by `linkParts` in `shared/`.
- **Where:** typed note titles in the notes list, and the long editor's text box (typed details). Links are found within each formatted run, so a link can be bold, highlighted etc. Titles shown as plain text elsewhere, title boxes and Print don't have links.
- **In long details:** the display layer draws the link (underlined, in the accent colour), and the layer above the text box (the one with the tickboxes to click) has an invisible link exactly over it, so a click or tap on it opens the address; anything else reaches the text box as before. A tap on a link doesn't move the cursor or bring up the keyboard; to put the cursor inside an address, tap next to it and use the arrow keys. Links open while the details can't be changed too (locked by another window, read only offline, or the stylus-mode padlock closed), but not while the title is being edited. In the text box a link wraps as the rest of the text does, so it lines up with the text box.
- **Opening:** an `<a>` with `target="_blank"` and `rel="noopener noreferrer"`. In the installed Android app (Chrome), a page outside the app opens in a Custom Tab over the app. The click doesn't reach the note row.
- **Selecting notes (edit-order mode):** titles have no links, so a tap anywhere on the row selects it as before.
- **Looks:** underlined in the accent colour (inside a highlight it keeps the highlight's black). A long address wraps rather than widening the row.

### Tickboxes
- **Only in long details:** in the long editor's text box. Titles (in the list or anywhere else) show "[ ]" as typed.
- **What counts:** "[ ]", "[]", "[x]" or "[X]" at the start of a line, after any spaces or tabs (so indented sub-items work). Anywhere else in a line, e.g. "list[]", it's just text. "[x]" and "[X]" are ticked.
- **Stored as typed,** like the other markers: ticking turns "[ ]" or "[]" into "[x]", and unticking turns "[x]" or "[X]" into "[ ]". Nothing else changes, so saving, syncing, the history and backups work as for any typing.
- **How it looks:** a box drawn over the tickbox's characters, whose letters are hidden, so no width changes and the cursor still lines up.
- **Ticking doesn't move anything:** an "x" is wider than a space, so in the text box a ticked box holds a no-break space instead of its "x" ("[x]" with U+00A0 inside), exactly as wide as the space in "[ ]". Ticking and unticking there then leave the box and the text after it where they are. It's only in the text box: the details are saved, synced and shown everywhere else with "[x]", and text copied or cut from the text box has "[x]" too. A "[x]" or "[X]" typed by hand keeps its letter until it's next ticked by tapping. A ticked box is filled in the accent colour with a white tick. The rest of a ticked line (after the space following the box) is struck through, on top of any other formatting.
- **Ticking:** the boxes to click are on a layer above the text box, laid over the drawn ones exactly (invisible plain text, so every letter is in the same place). Only the boxes take clicks, with a slightly bigger area to tap; anything else reaches the text box. A tickbox can't be ticked while the details are locked.
  - While the text box has the focus, the change is made as an edit of the text box, so Undo takes it back, and the cursor stays where it was (Undo puts it back there too).
  - Otherwise, e.g. a tap on a phone with the keyboard down, the text is just changed, without focusing the text box, so the keyboard doesn't come up. That tick isn't on the text box's Undo list.
- **Spacing a typed tickbox:** when the first character after a tickbox typed at the start of a line is typed, the tickbox is spaced out to have exactly one space after it: "[]H" becomes "[ ] H", "[] H" becomes "[ ] H", and "[ ]M" or "[x]D" get a space before the letter. Until then (e.g. "[]" on a line by itself), it's left as typed.
  - It only happens straight after the tickbox is typed. Something else typed, deleted or undone in between, pasted text, or a space deleted on purpose later, isn't changed.
  - One Undo straight after takes out just the added spaces, and puts the cursor back after the letter typed. Typing on doesn't add them again.
  - On a phone, while the keyboard is still working on the word being typed (for its suggestions and autocorrect), the spacing waits until the word is finished, as changing the text before it can upset the keyboard.
- **Placeholder:** the text box's formatting list includes "[ ] or [] at the start of a line for a tickbox".

### Separators
- **Only in long details:** in the long editor's text box, and in Print. Titles show "---" as typed.
- **What counts:** a line of just three or more "-" (a single separator) or three or more "=" (a double separator), with any spaces or tabs around them. Mixed characters such as "-=-", or anything else on the line, don't count.
- **How it looks:** the characters stay as typed, in the normal text colour, then after a small gap (half a character) one or two 1px medium-grey lines (#999) run across the rest of the box, vertically centred on the text. A double separator's two lines are 3px apart.
- **Beats strikethrough:** without this rule "---" would be a struck-through "-" between hidden markers; a separator line is never formatted.
- **Nothing moves:** the characters are in the same place as in the text box above, so the cursor still lines up.
- **In Conversation:** "Read details" doesn't speak or count a separator, but ends a page there with "End of section." (see conversation.md).
