import type { AlexaNotes } from "./alexa.js";
import type { Config } from "./config.js";
import type { Db } from "./db.js";
import type { DictatedCommands } from "./dictation.js";
import type { Mailer } from "./email.js";
import type { FakeGoogle } from "./fakeGoogle.js";
import type { GoogleCalendar } from "./google.js";
import type { LiveUpdates } from "./live.js";
import type { Notebooks } from "./notebooks.js";
import type { PushReminders } from "./push.js";
import type { Sharing } from "./sharing.js";
import type { SmsNotes } from "./sms.js";

/** The parts of the server that createApp puts together into the website and API (made in index.ts). */
export interface AppDependencies {
  config: Config;
  notebooks: Notebooks;
  live: LiveUpdates;
  push: PushReminders;
  db: Db;
  sharing: Sharing;
  mailer?: Mailer;
  /** Adding notes by text message, when it's set up. */
  sms?: SmsNotes;
  /** Adding notes by Alexa, when it's set up. */
  alexa?: AlexaNotes;
  /** The commands that texts and Alexa carry out. */
  commands?: DictatedCommands;
  /** Google Calendar, when it's set up. */
  google?: GoogleCalendar;
  /** Stands in for Google outside production. */
  fakeGoogle?: FakeGoogle;
}
