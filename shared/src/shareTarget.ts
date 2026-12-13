import { DETAILS_TEXT_MAX_LENGTH, TITLE_MAX_LENGTH } from "./index";

/**
 * Sharing text to the installed Android app (see "Sharing to nwsnotes" in Specs/offline-and-updates.md):
 * the manifest's share target opens this address, with the shared title, text and link in its query.
 */
export const SHARE_TARGET_PATH = "/share";

/** What another app shared: any of the three may be missing or empty. */
export interface SharedContent {
  title?: string | null;
  text?: string | null;
  url?: string | null;
}

/** The new long note made from what was shared. */
export interface SharedNote {
  titleText: string;
  detailsText: string;
  /** The details were longer than a long note's details can be, so they were cut short. */
  cut: boolean;
}

/** The longest title made from the first line of the text (a longer line is cut at a word). */
export const SHARED_TITLE_LENGTH = 80;

/** The title when nothing shared can be one. */
export const SHARED_NOTE_FALLBACK_TITLE = "Shared note";

/** Cuts text to at most `max` characters, at the last space if there's one in the second half, with "…". */
function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = text.slice(0, max - 1);
  const space = room.lastIndexOf(" ");
  return `${(space > max / 2 ? room.slice(0, space) : room).trimEnd()}…`;
}

/**
 * The long note made from shared content: its details are the shared text (with the shared link on a line
 * of its own after it, unless the text already includes it); its title is the shared title, else the
 * text's first line, else the link, else "Shared note". Undefined when nothing was shared.
 */
export function sharedNote(shared: SharedContent): SharedNote | undefined {
  const title = (shared.title ?? "").trim();
  // Android sends line ends as "\r\n" at times; notes use "\n".
  const text = (shared.text ?? "").replace(/\r\n?/g, "\n").replace(/^\s*\n/, "").trimEnd();
  const url = (shared.url ?? "").trim();
  if (!title && !text.trim() && !url) return undefined;

  // Nothing but a title: the details stay empty.
  let details = url && !text.includes(url) ? (text ? `${text}\n${url}` : url) : text;
  const cut = details.length > DETAILS_TEXT_MAX_LENGTH;
  if (cut) details = details.slice(0, DETAILS_TEXT_MAX_LENGTH);

  const firstLine = text.split("\n").find((line) => line.trim() !== "")?.trim() ?? "";
  const titleText = title
    ? cutAtWord(title.replace(/\s+/g, " "), TITLE_MAX_LENGTH)
    : firstLine
      ? cutAtWord(firstLine, SHARED_TITLE_LENGTH)
      : url
        ? cutAtWord(url, SHARED_TITLE_LENGTH)
        : SHARED_NOTE_FALLBACK_TITLE;
  return { titleText, detailsText: details, cut };
}
