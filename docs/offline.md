# Offline use and installing the app

## Installing it on an Android phone or tablet

Open the app in Chrome and log in, then open Chrome's menu (the three dots) and choose **Add to Home screen** (or **Install app**). It then opens from its own icon like any other app, full screen, and works best for reminders and offline use.

iPhones and iPads aren't supported yet.

## Sharing text to nwsnotes

Once the app is installed, nwsnotes is in Android's share menu. Share some text from another app (a web page from Chrome, a message, an email) and choose **nwsnotes**: the text is saved as a new long note, with the text as its details, and the note opens so you can change its title and Tags before tapping **Finish**.

The title is the shared page's title or the email's subject when the other app sends one; otherwise it's the first line of the text. A link shared along with the text goes on its own line at the end. It works offline too: the note is sent when the connection is back.

## On a slow connection

A typed note you add appears in the list straight away, and you can write the next one at once: it's saved in the background. A small **clock** beside its date shows it's still being saved, and goes once it is. Undo appears once it's saved.

If a note can't be saved (for example, you've reached your limit of notes), it goes from the list again and a red message says why. The message gives the note's text in full and stays until you close it with **×**, so you can copy the text and add it again later.

Handwritten notes still wait until they're saved before they appear.

## Without a connection

The app keeps a copy of your notes on the device, so you can still read them, add notes, and edit or archive them with no connection. A small **cloud with a line through it** at the top shows you're offline, and says how many changes are waiting. They're sent by themselves as soon as the connection is back.

Some things need the server, so they're greyed out while offline: Settings, putting notes in order, and changing several notes' Tags at once.

### Long notes offline

So that a long note is never edited from an out-of-date copy:

- **Opening a long note** always fetches the latest version from the server first.
- **Offline, a long note opens read only.** You can read it, but not change it; a padlock and "Offline: read only" say so. Once you're back online, it can be edited (it reloads by itself).
- **You can still start new long notes offline,** and keep editing a long note you started offline.
- **An open long note closes after 5 minutes offline,** if you haven't changed it since the connection went. This also happens if the tablet slept for more than 5 minutes and wakes up without a connection. If you have written in it offline, it stays open, and your changes are sent when the connection is back.
- Converting a note to a long note, and moving a page or text into another existing note, wait until you're back online.

If the device can't save its copy of your notes (for example, its storage is full), a notice says so: notes read offline may then be out of date.

## On several devices

Your notes are the same on all your devices. A change on one shows up on the others within moments.

If you edit a note that has been changed somewhere else since you started (in another tab, on another device, or by someone you share it with), the app tells you instead of quietly replacing that change. You can then keep your version or keep the other one.

If you edit a long note offline, and it was changed (or deleted) somewhere else before the connection came back, your offline changes aren't thrown away and don't replace that change: they're saved as a new long note with "(offline copy)" after its title, and a notice says so. You can then put the two together by hand. Other notes work differently: the last change to reach the server wins.

Tabs in the same browser share your login: logging out in one logs out the others. Changes made in a tab that has lost its connection are sent by any other tab that still has one.

If you're in a [team](teams.md), its notes have their own offline copy too. Changes made to them offline are sent to the team when the connection comes back, even if you're looking at your own notes by then.
