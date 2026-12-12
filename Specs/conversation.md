# Conversation

## The Conversation page

I want to speak commands to nwsnotes, and have nwsnotes talk back with its responses.

There's a new "tab type", "Conversation". It's in the top tab bar's "…" menu, under "Side by side". It isn't available in side-by-side mode.

Choosing it opens a whole new page layout, with no tabs and no new-note area at the bottom. It has its own address and page title.

At the bottom of the page there's a very large microphone button. On my Pixel Fold's (1st generation) outer screen, it takes up about a third of the page's height.

The upper part of the page shows the conversation: everything I said, and everything nwsnotes said back. The most recent lines are just above the button, and older ones scroll upwards.

How the voice commands work is still to be agreed. Until then, nwsnotes says back what it heard.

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
- **After speaking** it goes back to ready: the next command needs another tap. (Listening again by itself after replying is possible, once the commands are agreed.)
- **The reply** is worked out by `conversationReply` in `shared/src/conversation.ts`. For now it's "I heard: <words>. Voice commands aren't set up yet."
- **Errors** (the same messages as voice input's, e.g. "Didn't catch anything. Try again.") are added as nwsnotes lines in the error colours, and aren't spoken. Nothing heard and no error adds nothing.
- **Switching app or tab, or leaving the page,** stops listening (dropping its words) and stops speaking.
- **Chrome on Android** doesn't always say when it's finished speaking, so the page also checks `speechSynthesis.speaking` every half second.

### Keeping the conversation
- The conversation is kept in the app's memory while moving around the app (to the notes and back), until the page is reloaded or closed. It isn't saved on the server or the device, and isn't part of the History or Undo.

### Tests
- **Unit:** `shared/test/conversation.test.ts`.
- **End to end (`conversation.spec.ts`):** with fakes for speech recognition and speech synthesis, as in `voice.spec.ts`: opening from the "…" menu (address, title, no tabs or add area, "← Notes"); the button's size on a 412×800 screen; listening, my line and the spoken reply, and stopping speech; an error line that isn't spoken; the conversation kept after going to the notes and back. The "…" menu's items are tested in `side-by-side.spec.ts`.
