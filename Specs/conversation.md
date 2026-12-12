# Conversation

## The Conversation page

I want to speak commands to nwsnotes, and have nwsnotes talk back with its responses.

There's a new "tab type", "Conversation". It's in the top tab bar's "…" menu, under "Side by side". It isn't available in side-by-side mode.

Choosing it opens a whole new page layout, with no tabs and no new-note area at the bottom. It has its own address and page title.

At the bottom of the page there's a very large microphone button. On my Pixel Fold's (1st generation) outer screen, it takes up about a third of the page's height.

The upper part of the page shows the conversation: everything I said, and everything nwsnotes said back. The most recent lines are just above the button, and older ones scroll upwards.

## Voice commands

| Command and variants | Outcome, including what reply is spoken |
|----------------------|-----------------------------------------|
| "List tabs", "tabs" | Reads out a list of all tabs |
| "Tab {tab-name}", "Select tab {tab-name}", "set tab {tab-name}", "go to tab {tab-name}", "move to tab {tab-name}", "switch to tab {tab-name}" | "Current tab is now {tab-name}, which has {number} notes" (while the tab's filter row filters: "Current tab is now {tab-name}, filtered to {notes-available} from a total of {total-notes} notes") or "No tab {tab-name} found" |
| "Current tab" | "You are currently on tab {tab-name}, which has {number} notes", or "…, filtered to {notes-available} from a total of {total-notes} notes" while the filter row filters |
| "Current", "Current note", "Read current", "Read current note", "Read" | Reads the title of the current note, then if any tags show for this note in this tab in the notes list, then read out "Tagged with {tag-1}, {tag-2}" and so on.  Then, if the note is Waiting or Archived, "This note is Waiting" or "This note is Archived" (these never show as pills).  Don't read out the parent. |
| "Next", "Next note", "Read next", "Read next note" | Moves to the next note in the list then reads out the title in the same way as for the "Current note" command.  If no next note then say "There are no further notes". |
| "Previous", "Previous note", "Read previous", "Read previous note", "Back" | Moves to the previous note in the list then reads out the title in the same way as for the "Current note" command.  If no previous note then say "There are no earlier notes". |
| "Top", "Start", "Beginning", "First", "First note" | Makes the first note in this tab the current note (the notes' order doesn't change).  Does not read out the note, instead say "Moved to the start of {number} notes in this tab". |
| "End", "Last", "Last note" | Makes the last note in this tab the current note (the notes' order doesn't change).  Does not read out the note, instead say "Moved to the end of {number} notes in this tab" |
| "Position", "Remaining", "Left", "How many notes left" | "You are on {number} of {total} notes in tab {tab-name}" |
| "Insert note {title-content}" | Inserts the note above the current note in the order.  Replies: "Inserted a note with title {title-content}. This is now the current note." |
| "Add note {title-content}" | Adds the note without setting the order, so usually it will appear at the end of the list of notes in this tab.  Replies: "Added a note to the end of this tab with title {title-content}. This is now the current note." |
| "Change title to {new title}", "Change title {new title}", "Update title to {new title}", "Edit title to {new title}", "Amend title to {new title}" | Replaces the current note's title. "to" is optional after "title"; "title" is optional too, but then "to" is needed ("Change to {new title}"). Replies "The current note's title is now {new title}." The new title's first letter is a capital, and it's cut to the longest a title can be, as for "Add note". Or: "The current note already has title {title}."; "The current note's title is handwritten, so it can't be changed by voice."; 'Say the new title after "change title to".' Notes shared with me: with permission to edit, yes; read-only, "You can't change this note: it's in {owner}'s notebook." The History says 'Edited "…" by voice', and Undo offers it. |
| "Set due date {due-date-description}" | "Due date for this note set to {due-date-description}" |
| "Clear due date" | "Due date for this note cleared" |
| "List categories", "Categories" | Reads out a list of all categories |
| "Tags in category {category-name}", "List tags in category {category-name}", "Tags in {category-name}", "List tags in {category-name}" | "Category {category-name} contains tags {tag-1-name}, {tag-2-name}" or "Category {category-name} not found" |
| "Clear filters", "Reset filters" | Clears the tab's filter row, as its "reset filters" button does: "Filters cleared. Tab {tab-name} has {number} notes." or "Tab {tab-name} has no filters. It has {number} notes." |
| "Filter out {tag-name}", "Exclude {tag-name}" | Adds to the filters already set in the tab's filter row, leaving out notes with the tag: "Tab {tab-name} now filtered to {notes-available} from a total of {total-notes} notes." Only for single-select categories (Lifetime included): it ticks every other tag of the category, and "(None)" (not for Lifetime, nor Bin), so notes with none of the category's tags still show; with tags already ticked, it unticks this one. For a multi-select category: "Filter out is not supported for category {category-name}". |
| "Filter down to {tag-name}", "Filter to keep {tag-name}" | Adds to the filters already set, ticking the tag in the filter row: "Tab {tab-name} now filtered to {notes-available} from a total of {total-notes} notes." As in the filter row, tags ticked in one category combine with "or"; if the tag is already ticked with others, it's left ticked alone. |
| "Tags in this tab", "Tags in tab", "List tags in this tab" | Summarises the tags on the notes in this tab, for example "5 notes have tag 'Today'. 3 notes have tag 'Week'. 1 note has tag 'P1'.", the tag on the most notes first, then in descending order of how many notes have it (tags on as many notes in the categories' order). The tags counted are the pills the notes list shows on this tab, as when a note is read (so not the tab's own single-tag filters, Active, Waiting or Archived). "None of the notes in this tab have tags." or "There are no notes in this tab." |
| "Set tag {tag-name}" | "The current note is now tagged with {tag-name}".  If this category was single-select, then if necessary also say "Tag {old-tag-name} was removed". Optionally then "The current note moved out of this tab.  The new current note has title {note-title}." (new current-selected note should be the next one in the list if possible, otherwise the previous one, otherwise "There are no notes left in this tab") OR "Tag {tag-name} not found".  OR "Tag {tag-name} is ambiguous between {category-1-name} and {category-2-name}". |
| "Set waiting", "Make waiting", "Set to waiting" | "The current note is now Waiting"  Optionally then "The current note moved out of this tab. The new current note has title {note-title}." (similar to when setting a tag.) |
| "Set archived", "Make archived", "Set to archived", "archive" | "The current note is now Archived"  Optionally then "The current note moved out of this tab. The new current note has title {note-title}." (similar to when setting a tag.) |
| "Set active", "Make active", "Set to active" | "The current note is now Active"  Optionally then "The current note moved out of this tab. The new current note has title {note-title}." (similar to when setting a tag.) |
| "Help" | Reads out a short list of the commands |
| "Help topics" | Lists the help topics. "Help {topic}" reads the help for one |

## Agreed technical decisions

### Opening the page
- **The menu item:** "Conversation" is the last item of the top tab strip's "…" menu, after "Side by side" (when that's offered), and after the tabs that don't fit, with the line between them as before. Its tooltip is "Speak commands to nwsnotes and hear its replies". It's a link, like the tabs in that menu, so it can be opened in a new browser tab.
- **The "…" button is always shown** to hold it, even with every tab fitting and side by side not offered (see "Side-by-side tabs" in [tabs.md](tabs.md)). It's greyed out while a note is being edited or in multi-select, as before.
- **Not side by side:** side by side there's no top tab strip, and the columns' "…" menus don't have it. To get there, expand a tab first.
- **Address and title:** `/conversation`, a new history entry, so Back returns to the notes. The browser tab's title is "Conversation - nwsnotes".
- **The header** has "← Notes" on the left (back to the tab, and any long note, as they were left, like Settings' "← Notes") and the header icons (offline, accounts waiting, stylus mode) on the right. No tabs, no Undo button and no cog.
- **Offline:** the page still opens (unlike Settings), but the microphone button is greyed out with "Voice input needs an internet connection", as speech recognition needs one.

### The layout
- **The conversation** fills the page between the header and the button, scrolling. Each line is a speech bubble (1.1rem text, at most 85% of the width): mine on the right, filled in the accent colour; nwsnotes's on the left, white with a border. A short conversation sits at the bottom, just above the button. After each new line it scrolls to the bottom. With nothing said yet, it shows "Tap the microphone and speak to nwsnotes."
- For screen readers the conversation is a live log ("Conversation") and each line starts with a hidden "You:" or "nwsnotes:".
- **The button area** is a third of the page's height (`100dvh / 3`), at the bottom, with a line above it. The button fills it (less a 0.75rem margin), with rounded corners, so it's easy to hit without looking. It has a large icon and a label under it:
  - **Ready:** accent colour, `fa-microphone`, "Tap to speak".
  - **Listening:** red, `fa-stop`, "Listening… tap to stop".
  - **Speaking:** blue, `fa-volume-high`, "Speaking… tap to stop".
  - **Unavailable:** greyed out, with "This browser can't recognise speech" or "Voice input needs an internet connection" as its label.

### Listening and speaking
- **Listening** uses the browser's speech recognition, set up as for a note's title (see [voice.md](voice.md)): `en-GB`, interim results, not continuous. The first time on each device the browser asks for microphone permission.
- While listening, the words heard so far show as my newest line, faded. Listening stops by itself after a pause, or when the button is tapped (keeping the words heard so far).
- **When it stops,** what I said becomes a line of the conversation, nwsnotes's reply is added under it, and the reply is spoken with the browser's speech synthesis (`speechSynthesis`, the phone's own text-to-speech voice, `en-GB`). Tapping the button while it speaks stops it.
- **After speaking** it listens again by itself, so several commands ("next", "next", "next") need only one tap. It goes back to ready after a listen that hears nothing (no error message for that one), when I say "stop", "cancel", "goodbye", "bye", "that's all", "finished" or "done" (it replies "Bye" and stops), or when I tap the button. A tap while it listens stops listening, but what it has already heard is still answered (and it then goes back to ready). A tap while it speaks stops speaking and goes back to ready. Switching app, locking the screen or leaving the page also ends it. A listen that hears nothing when I tapped to start it still shows "Didn't catch anything".
- **Keeping the screen on:** while the Conversation page is open, it asks the browser to stop the phone locking itself (the Screen Wake Lock API), and asks again whenever the page is shown after switching app. The screen can still be locked by hand. Leaving the page lets the phone lock as usual. If the browser refuses (on battery saver, for example), the phone locks as usual and nothing is shown.
- **The reply** is worked out by `conversationReply` in `shared/src/conversation.ts` (see "Voice commands" below). The page passes it the notes as the notes page has them, the time, and the current tab and note, then moves to the tab and note it gives back. A command's change is saved first (the button shows "Saving…", greyed out), then its reply is spoken; see "Saving changes" below.
- **Errors** (the same messages as voice input's, e.g. "Didn't catch anything. Try again.") are added as nwsnotes lines in the error colours, and aren't spoken. Nothing heard and no error adds nothing.
- **Switching app or tab, or leaving the page,** stops listening (dropping its words) and stops speaking.
- **Chrome on Android** doesn't always say when it's finished speaking, so the page also checks `speechSynthesis.speaking` every half second.

### Voice commands
- **Matching what I say:** case and punctuation are ignored, and a leading "please", or a trailing "please", "thanks" or "thank you", is allowed. Otherwise the whole of what I said must be one of the commands: "next note please" works, "read me the next note" doesn't. "Tab" can also be heard as "tap".
- **Not understood:** "Sorry, I didn't understand '{words}'. Say help to hear the commands."
- **The current tab** is the app's selected tab: when the page opens, the tab I was last on in the notes page. Changing it by voice changes the notes page's tab too, so "← Notes" goes to it.
- **Keeping the current note** (`ConversationNote` in `client/src/ConversationPage.tsx`): the app keeps it with the tab it was current on, so going to the notes and back keeps it, unless the tab was changed there (then it's that tab's first note). Whenever the tab's notes change (a live update, a change elsewhere), `followCurrentNote` keeps it, or moves to the next note still there, else the previous one, else the first.
- **Only regular tabs for now:** a whiteboard tab or a pinned long-note tab can't be chosen by voice (the reply says so), and on one of them the note commands say they aren't available there.
- **Naming a tab:** by its name or spoken name, with small slips allowed, the longest name winning, as for text messages (see [text-messages.md](text-messages.md)). "Tab all" is the All tab.
- **A tab's notes** are those its own filters and its filter row show, as the notes page lists them on this device (the row's tags, "(None)", Properties and Long filter; not the search, nor collapsed notes, as the hierarchy is ignored). Bin notes only where the tab or row ticks Bin. Notes are listed in the tab's order, following its category sort if it has one. The hierarchy setting is ignored: they're read as a flat list. "{number} notes" is that count.
- **Next and Previous at the ends:** on the last note, "Next" leaves the current note where it is and replies "There are no further notes"; on the first, "Previous" replies "There are no earlier notes".
- **"List tabs":** "{n} tabs: All, Work, Home…", names only, "All" first, in the usual order.
- **"List categories":** every category in the usual order, Lifetime included, "Shared with me" only when something is shared with me. A category with no tags: "Category {category-name} has no tags".
- **The current note:**
  - Switching tab (or opening the page) makes the tab's first (top) note current. With no notes, the note commands reply "There are no notes in this tab".
  - It's shown only on the Conversation page, not highlighted on the notes page.
  - If it disappears (deleted, or changed elsewhere so the tab no longer shows it), the next note becomes current, else the previous one.
  - It's kept in memory only, like the conversation: a reload starts again at the tab's first note (the tab itself is kept).
- **Position:** all four variants reply "You are on {number} of {total} notes in tab {tab-name}".
- **Reading a note:** formatted text is read without its formatting markers; a web address in a title (as the notes list links them, `linkParts`) is read as "a link to {domain}", e.g. "a link to bbc.co.uk" (without "www."), not in full; a handwritten note is "a handwritten note"; a long note is "Long note: {title}". Then the tags: exactly the pills the notes list shows for that note on that tab (New included; not the parent pill or the Long pill). Then "This note is Waiting" or "This note is Archived", if it is. Then its due date, if it has one, e.g. "Due Tuesday at 3pm". Long titles are read in full.
- **Adding a note ("Insert note", "Add note"):** the note gets the tab's tags as for text messages (each category's first ticked tag; crossed tags ignored), it's New, and its first letter is a capital. "Insert note" with no current note (an empty tab) adds it at the top. If the tab's own filters still don't show the new note (a tab that hides New notes, or a Property it can't match, such as "has a due date"), it's still added, the reply is "Added a note with title {title-content}, but it doesn't show in this tab", and the current note doesn't change. In a tab sorted by a category, "Insert note" puts it as close above the current note as its group allows, with the same reply. With nothing after the command: 'Say the note's title after "add note".' (or "insert note"). A tab of several tags shared with me can't be added to, as for text messages: "The tab {tab-name} has several tags shared with you, so voice commands can't choose one. Add it in the app." The note gets the tab's first parent note that's a long note in the notebook it goes into, as for text messages.
- **Due dates:** read as for text messages and Alexa (`readSpokenDue`), and the reply says the date and time understood, not the words heard, e.g. "Due date for this note set to Tuesday 25 November at 3pm". Long notes can have one too. When it can't be set, the reply says why: 'Not set: I couldn't understand "{words}" as a date and time.', "Not set: {date and time} has already passed.", or, with nothing after the command, 'Say when it's due after "set due date", for example "set due date tomorrow at 3pm".' "Clear due date" on a note without one: "The current note has no due date".
- **Setting a tag:** tag names are matched ignoring case, with small slips allowed, across every category, Lifetime included ("Set tag waiting" works). A tag name in more than one category gets the "ambiguous" reply ("… between Priority and Colour", or "A, B and C"); there's no way to name the category for now. Exact names win over slips. Also:
  - A tag the note already has: "The current note is already tagged with {tag-name}".
  - Lifetime's Active, Waiting and Archived work as "Set active" and so on; New and Bin: "The {tag-name} tag can't be set by voice".
  - Tags in "Shared with me": "Tags shared with you can't be set by voice".
  - Setting a note's Lifetime to the one it has: "The current note is already {lifetime}".
- **Notes I can't change** (shared with me without permission to edit): "You can't change this note: it's in {owner}'s notebook". With permission to edit, the Lifetime commands work, but as in the app only the owner can change its tags or due date: "Only {owner} can change the tags of their notes." / "Only {owner} can change the due dates of their notes."
- **"Tab {tab-name}"** naming the tab that's already current keeps the current note. "Stop" and the other stop words reply "Bye."
- **The code:** `shared/src/conversation.ts`: `readConversationCommand` reads what was heard; `conversationReply` gives the reply, the current tab and note after it, and the change for the page to save (adding a note, its due date, its tags or its Lifetime); `insertedNoteOrder` gives the shared order once an inserted note is saved; `followCurrentNote` picks the current note when the tab's notes change. Unit tested in `shared/test/conversation.test.ts`.
- **Changes** are saved as any other change, so they're in the History and the notes page's Undo button undoes them. Their History entries end "by voice", as text messages' end "by text message", e.g. 'Added "Buy milk" by voice'.
- **Filters** (`filterChange` in `shared/src/conversation.ts`; the row's rules are `shared/src/filterRow.ts`, used by the notes page too):
  - **Total:** the tab's notes by its own filters alone, as its count in the tab strip.
  - **Kept** where the notes page keeps the row's choices: per tab, on this device (local storage), so the notes page shows the same filters, with the row yellow. Voice changes keep the tab's collapsed notes, except "Clear filters", which clears them as the reset button does. They aren't in the History or Undo.
  - **Replies:** "Tab {tab} is already filtered to {tag}."; "Tab {tab} already leaves out notes with tag {tag}." (that includes Bin, hidden anyway); "Tab {tab} is filtered to {tag} only, so filtering it out would leave no notes."; "Tab {tab} already filters on {category}, so its tags can't filter it further." (a category the tab ticks itself has no dropdown in the row). Unknown and ambiguous tags as for "Set tag". With nothing after the command: 'Say a tag's name after "filter out".'
  - **The current note:** if the filters hide it, the next note (else the previous) becomes current, and the reply adds "The current note was filtered out. The new current note has title {title}." (or "No notes are left.").
  - **Help:** "help filters".
- **"Help"** reads a short list of the 5 commands most likely to be used: tab {name}, current, next, previous and add note, then "Say help topics to hear what help there is". **"Help topics"** replies "Help topics: tabs, current, moving, adding and editing, due dates, tags, filters and stopping. Say help and a topic, for example help filters." "Help {topic}" reads that topic's commands, their variants and what they do: tabs; the current note; moving through the notes (next, previous, first, last and position); adding notes and changing the title; due dates; tags and Lifetime (set tag, the categories and their tags, waiting, archived and active); filters; and stopping. Any of a topic's command words finds it as well as the name "Help topics" gives it, e.g. "help position" or "help waiting".
- **Saving changes** (`client/src/conversationSave.ts`): straight to the server (not queued offline, as listening needs a connection anyway), then shown on the notes page as if made there.
  - **Add and insert:** `POST /api/notes` with the title, tags and parent. "Insert note" (or an empty tab's) then saves the shared order from `insertedNoteOrder` (`PUT /api/notes/order`), and one Undo takes back both. If only the order fails, the note stays where new notes go and the reply adds "It's at the end of the tab, as it couldn't be moved there: {reason}".
  - **Tags and due dates:** `PUT /api/notes/:id`, sending the note's title, details, tags and due date as they are except for the change, with its `lastModifiedDateTime`, so a change made elsewhere since isn't overwritten. A new due date keeps the note's reminder and "return when due" choices; clearing it drops them.
  - **Lifetime:** `PUT /api/notes/:id/lifetime`.
  - **"By voice":** these requests send the header `X-Change-Source: voice` (`CHANGE_SOURCE_HEADER`, set by `byVoice` in `client/src/api.ts`). The server keeps it with the request (`ActingUser.source`) and adds " by voice" to the History summary of every change the request saves, e.g. 'Added "Buy milk" by voice', 'Set "Buy milk" to Waiting by voice', 'Changed the order of the notes by voice'. A change in someone else's notebook still adds "(by {name})" after it.
  - **Undo:** each saved change is offered to the notes page's Undo button, as a change made there is.
  - **When it can't be saved,** the reply says so and nothing moves: "Not saved: the note was changed somewhere else. Try again.", "Not saved: nwsnotes can't be reached right now. Try again.", or "Not saved: {the server's reason}". An expired session goes to the login page.
  - **Leaving the page while it saves:** the reply is still added to the conversation, but isn't spoken.
- **Not for now:** "Remove tag", "Set new", "Bin", an "Undo" command, naming a tag's category, whiteboard and pinned tabs.

### Keeping the conversation
- The conversation is kept in the app's memory while moving around the app (to the notes and back), until the page is reloaded or closed. It isn't saved on the server or the device, and isn't part of the History or Undo.

### Tests
- **Unit:** `shared/test/conversation.test.ts`.
- **End to end (`conversation.spec.ts`):** with fakes for speech recognition and speech synthesis, as in `voice.spec.ts`: opening from the "…" menu (address, title, no tabs or add area, "← Notes"); the button's size on a 412×800 screen; listening, my line and the spoken reply, and stopping speech; an error line that isn't spoken; the conversation kept after going to the notes and back. The "…" menu's items are tested in `side-by-side.spec.ts`.
