/* Headers, statuses and errors used by API requests in general. */

/** Shape of every error response from the API. */
export interface ApiErrorBody {
  error: string;
}

/** Header the website sends with every change, so the server doesn't notify the page that made it. */
export const CONNECTION_ID_HEADER = "X-Connection-Id";

/**
 * Header the Conversation page sends with the changes its voice commands make (value "voice"), so their
 * History entries end "by voice" (see Specs/conversation.md).
 */
export const CHANGE_SOURCE_HEADER = "X-Change-Source";

/**
 * Header the website sends with every request once it knows who is logged in: that user's id. Tabs in one
 * browser share the session cookie, so logging in as someone else in one tab changes who the others are
 * logged in as. A request whose header doesn't match the cookie's user is refused (401), so such a tab
 * can't show or change the other person's notes as if they were its own.
 */
export const USER_ID_HEADER = "X-User-Id";

/**
 * Header naming the account whose notebook a request is for: a team's id (see Specs/teams.md). Without it,
 * or with the logged-in person's own id, it's their own notebook. Someone not in the team is answered 404.
 */
export const ACCOUNT_HEADER = "X-Account";

export const OTHER_USER_LOGGED_IN = "Someone else has logged in in another tab of this browser.";

/**
 * The status of a note edit refused because the note changed since the edit started (in another tab, on
 * another device, or by someone it's shared with): PUT /api/notes/:id with a baseModifiedDateTime that
 * isn't the note's lastModifiedDateTime any more.
 */
export const NOTE_CHANGED_STATUS = 412;
export const NOTE_CHANGED_ELSEWHERE = "This note was changed somewhere else (in another tab, or on another device) since you started editing it.";
