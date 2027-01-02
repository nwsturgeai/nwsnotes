# Voice input

## Speaking a note's title

I want to be able to speak a new note's title instead of typing it.
In the expanded new-note area there should be a microphone button, directly under the Add button (or the Update button when editing a note).
Tapping it starts listening. The words appear in the title text box as I speak. Listening stops by itself when I stop speaking, or when I tap the button again.
The note is not saved automatically: I check the words, correct them with the keyboard if needed, and then add the note as usual.
The speech-to-text conversion should use the browser's built-in speech recognition (the Web Speech API), so it's free and needs nothing on the server.

## Agreed technical decisions

### Where the button appears
- **Icon:** `fa-microphone`, as an outlined 40px square icon button like Cancel and Clear, with only an icon. Its tooltip and screen-reader label are "Speak the note title".
- **Where there's room:** in the expanded area (full-tag-list mode, 180px or taller; see [tags.md](tags.md)), and in the collapsed area when there's room for it in the one column of buttons, or the window is wide enough for every button (see [tags.md](tags.md)). It's the first of the extra buttons, so at the standard 150px it's shown under Add or Update. Only in these two cases:
  - **Adding a typed note** (not in stylus mode). The buttons are then Add · Microphone · Create long note · Clear · Due date.
  - **Editing a typed regular note**, including a child note and a note shared with you. The buttons are then Update · Microphone · Cancel · Convert to long note · Due date (or without Due date, for a note shared with you).
- **Not shown:**
  - in a collapsed area too short for it under the core buttons (see "How the buttons stack" in [tags.md](tags.md))
  - in stylus mode, or while editing a handwritten note, where the canvas replaces the text box
  - while notes are selected (edit-order mode)
  - in the long-note editor (that may come later)
  - in browsers without speech recognition. The app checks for `window.SpeechRecognition` or `window.webkitSpeechRecognition` (Chrome and Edge have it; Firefox doesn't). Without it, the area is exactly as before.
- No more than five buttons appear in the column: these two cases had four before.
- There's no setting to turn the button off. It shows wherever the browser supports speech recognition.

### Listening
- **Starting:** tapping the button starts recognition with `lang` set to `en-GB`, `interimResults: true`, `continuous: false` and `maxAlternatives: 1`. The first time on each device, the browser asks for microphone permission. The app doesn't ask in advance.
- **While listening:**
  - The button is filled red with a white `fa-stop` icon. A ring pulses out from it, so it's clear the microphone is live even with a finger over the button. The ring doesn't pulse when the device asks for reduced motion (`prefers-reduced-motion`); the red fill stays.
  - The button's tooltip and label become "Stop listening", and it has `aria-pressed="true"`.
  - The text box's placeholder becomes "Listening…".
  - The text box is read-only, so typing can't get mixed up with the recognised words. Making it read-only rather than disabled keeps its focus, as when saving.
  - Words appear in the text box as they're recognised. While listening, all the box's text is grey. Once recognition finishes, the text returns to the normal colour.
- **Where the words go:** they're added to the end of whatever is already in the box, with a space between them if needed. So I can type part of a title and speak the rest, or speak again to add more. If the box was empty, the first letter is made a capital. The usual title rules still apply when the note is saved (trimmed, at most 500 characters). Words that would take the box past 500 characters are cut off.
- **Focus and the keyboard:** tapping the button doesn't move the focus. If the text box had the focus, it keeps it and the Android keyboard stays open. If not, the keyboard doesn't open.
- **Stopping and keeping the words:**
  - Listening stops by itself after a pause in speech. This is the browser's own end-of-speech detection.
  - Tapping the button again, or pressing Escape, stops listening and keeps the words recognised so far.
  - Pressing Add, Update or Enter while listening stops listening, keeps the words recognised so far, then saves as usual.
  - If the connection drops, listening stops and keeps the words so far.
- **Stopping and discarding:** listening is cancelled, and any words from it are removed from the box, when:
  - Cancel is pressed
  - the tab changes
  - the area is made too short for the button
  - an edit starts or ends
  - notes are selected (edit-order mode)
  - the page is hidden (switching app or tab)
- **One recognition at a time:** while listening, tapping the button only stops it.
- **Not saved automatically:** the note is only saved when I add or update it. Recognised words in the box aren't a change to any note, so they have nothing to do with Undo or the History.

### Errors
- Errors show where save errors show, under the title. The next tap on the microphone, typing in the box, or saving clears them.
- Messages, by the recognition error code:
  - `not-allowed` or `service-not-allowed`: "Microphone access is blocked. Allow it in the browser's site settings."
  - `no-speech`: "Didn't catch anything. Try again."
  - `audio-capture`: "No microphone was found."
  - `network`: "Voice input needs an internet connection."
  - Any other code: "Voice input didn't work (<code>)."
  - `aborted`, when the app cancelled recognition itself: no message.
- If recognition ends without any words and without an error, nothing changes and no message shows.

### Offline
- Chrome sends the audio to Google's speech service, so voice input needs a connection. Offline, the button is greyed out with the tooltip "Voice input needs an internet connection".
- Only the recognised text reaches the nwsnotes server, as part of the note when it's saved. No audio is recorded or kept.

### Tests
- **The code:** joining the words to the box's text and the error messages are in `shared/src/voice.ts`. The recognition itself and the microphone button are in `client/src/voiceInput.tsx`.
- **Unit tests** (`shared/test/voice.test.ts`): adding a space, capitalising, cutting at 500 characters, and the error messages.
- **End to end (`voice.spec.ts`):** headless Chromium can't hear speech, so the tests replace `window.SpeechRecognition` with a fake (via `page.addInitScript`). The fake records how it was started, and the test makes it send results, end of speech and errors. The tests cover:
  - The button shows only when adding a typed note and when editing a typed note, directly under Add or Update. It's not in a collapsed area too short for it, stylus mode, handwritten edits or while notes are selected.
  - The button doesn't show when the browser has no speech recognition.
  - Starting sets `en-GB` and interim results.
  - The listening look: red button, "Stop listening", placeholder, read-only box.
  - Interim then final words in the box, added to existing text, with the first letter capitalised.
  - Stopping by tapping, by Escape, and by end of speech, keeping the words.
  - Add or Enter while listening, saving the words.
  - Cancel, changing tab and collapsing, removing the words.
  - Each error message.
  - The greyed-out button offline.
  - The focus staying in the text box.
- **Help:** "Speaking a note's title" in `docs/writing-notes.md`, and a paragraph in `docs/privacy.md` saying the browser sends speech to Google (or Microsoft, in Edge) and nwsnotes only gets the text.
- **To check on the Android phone:** real recognition and British spellings, the permission prompt, the pulse ring being visible under a finger, and the keyboard staying open (or closed) as described.
