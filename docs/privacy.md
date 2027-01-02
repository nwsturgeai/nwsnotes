# Privacy policy

nwsnotes is a small, private notes app run by Nick Sturge for himself, family and friends. It isn't a business, has no adverts and sells nothing. This page says what it keeps about you and why.

## What nwsnotes keeps

- **Your account:** your name, login name, email address and a scrambled (hashed) form of your password.
- **Your notes:** everything you write in nwsnotes, with their Tags, Tabs, due dates and History, and your Settings.
- **If you use text messages:** your phone number, and the texts you send in.
- **If you use Alexa:** the link between your Amazon account and nwsnotes, and the notes you say.
- **If you make tokens for your own apps:** each token's name, a scrambled (hashed) form of it, its last 4 characters, and when it was made and last used.
- **If you connect Google Calendar:** see below.
- **If you're a guest in a team** (someone without an account, invited by email): your email address and the name you typed when joining, and which teams you're in. A guest has no password.

**Speaking a note's title:** the microphone button uses your browser's own speech recognition. In Chrome and Edge, the browser sends what you say to Google (or Microsoft, in Edge) to turn it into text. nwsnotes only receives the text, as part of the note when you save it, and never gets or keeps a recording.

nwsnotes uses one cookie, to keep you logged in (until you haven't used the app for 15 days, or for at most 180 days after you logged in; for a guest, at most 30 days). There are no adverts, trackers or analytics.

## Google Calendar

If you connect Google Calendar (see [Google Calendar](google-calendar.md)), nwsnotes asks Google only for permission to use calendars it makes itself. It makes one calendar, called **nwsnotes**, and only ever reads and changes that calendar and its events. It can't see your other calendars or anything else in your Google account.

It keeps:

- a key from Google that lets it keep your calendar up to date (a refresh token);
- the id of the nwsnotes calendar, and, for each synced note, its event's id and the event's title, description and times as last synced.

It uses these only to keep your notes and the nwsnotes calendar in step, both ways. It doesn't share them, sell them, use them for adverts, or let anyone read them except as needed to run the app.

nwsnotes' use and transfer of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

When you tap **Disconnect** in Settings, nwsnotes gives Google back its key and deletes the key and its records of your events. The nwsnotes calendar stays in your Google account for you to keep or delete. You can also remove nwsnotes' access at any time from your Google account's "Third-party apps and services" page.

## Who can see your notes

Other users can't see your notes, unless you share a Tag with them. A team's notes can be seen and changed by everyone in the team, its guests included, and they can see each other's names and emails on the Teams page. The admin can see notes in the database, but won't look at them except to fix a problem you ask about.

## Where it's kept

- The database is with Supabase, and the app runs on a DigitalOcean server.
- Text messages go through Twilio, and emails through Brevo, only if you use those features.

These companies store or pass on the data only to run the app.

## Keeping and deleting it

Your data is kept while you have an account. A guest's email and name are kept after they leave their last team, so the teams' History can still say who made each change; ask the admin to have them removed. You can download all your notes from Settings at any time. To have your account and all its notes deleted, ask the admin.

## Changes

If this policy changes, this page will be updated. Questions go to the admin, Nick Sturge.
