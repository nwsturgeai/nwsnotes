/**
 * Similar notes while typing (see Specs/similar-notes.md): while a new regular note is typed on a tab that has
 * it turned on, notes with at least two words in common with it are shown above the add area.
 */
import type { Note } from "./index";

/** At most this many similar notes are shown. */
export const SIMILAR_NOTES_MAX = 3;

/** A note needs at least this many words in common with what's typed to count as similar. */
export const SIMILAR_WORDS_MIN = 2;

/** Checking starts once this many whole words have been typed (each followed by a space). */
export const SIMILAR_START_WORDS = 2;

/**
 * Words too common to make two notes similar. They still count towards the whole words typed before checking
 * starts, but never as a word in common.
 */
const COMMON_WORDS = new Set(
  (
    "a an the and or but if of to in on at by for from with without into onto about as is are was were be been " +
    "it its this that these those i me my we our you your he him his she her they them their " +
    "do does did not no so up out off over then than too very can will just get got some any all"
  ).split(" "),
);

/** Each word of `text` (letters and digits; anything else separates words), in lower case, in order. */
function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * A word as it's compared: lower case, with a plural "s" taken off ("taps" and "tap" are the same word), but not
 * from short words or ones ending "ss" ("glass", "bus").
 */
function compared(word: string): string {
  return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
}

/** The words of `text` that can make notes similar: not common words or single letters, as compared, each once. */
export function similarWordsOf(text: string): Set<string> {
  return new Set(
    wordsOf(text)
      .filter((word) => word.length > 1 && !COMMON_WORDS.has(word))
      .map(compared),
  );
}

/**
 * The part of the typed text that's checked: its whole words, the ones followed by a space or other gap. Undefined
 * until there are `SIMILAR_START_WORDS` of them, so nothing is checked while the second word is still being typed.
 */
export function wholeWordsTyped(typed: string): string | undefined {
  // A word running to the end may still be being typed.
  const whole = typed.replace(/[\p{L}\p{N}]+$/u, "");
  return wordsOf(whole).length >= SIMILAR_START_WORDS ? whole : undefined;
}

export interface SimilarNote {
  note: Note;
  /** The words (as compared) that it has in common with what's typed. */
  words: Set<string>;
  /** Whether it's shown on the current tab. */
  inCurrentTab: boolean;
}

/**
 * The notes similar to what's typed, best first: those with at least `SIMILAR_WORDS_MIN` words in common, those not
 * on the current tab before those on it (the one most likely wanted is one the tab isn't showing), then those with
 * more words in common, then the newest. At most `limit`. Empty until `SIMILAR_START_WORDS` whole words are typed.
 * `candidates`: the notes that may be shown (the caller leaves out the ones that can't be, e.g. handwritten notes).
 */
export function findSimilarNotes(
  typed: string,
  candidates: readonly Note[],
  inCurrentTab: (note: Note) => boolean,
  limit = SIMILAR_NOTES_MAX,
): SimilarNote[] {
  const whole = wholeWordsTyped(typed);
  if (whole === undefined) return [];
  const typedWords = similarWordsOf(whole);
  if (typedWords.size < SIMILAR_WORDS_MIN) return [];
  const found: SimilarNote[] = [];
  for (const note of candidates) {
    if (note.titleText === undefined) continue;
    const words = new Set([...similarWordsOf(note.titleText)].filter((word) => typedWords.has(word)));
    if (words.size >= SIMILAR_WORDS_MIN) found.push({ note, words, inCurrentTab: inCurrentTab(note) });
  }
  found.sort(
    (a, b) =>
      Number(a.inCurrentTab) - Number(b.inCurrentTab) ||
      b.words.size - a.words.size ||
      b.note.createdDateTime.localeCompare(a.note.createdDateTime) ||
      b.note.id - a.note.id,
  );
  return found.slice(0, limit);
}

/**
 * A title split into pieces for showing, with the words in common (`words`, as `findSimilarNotes` gives them)
 * marked so they can be highlighted. Joined together, the pieces are the title as it was.
 */
export function similarTitleParts(title: string, words: ReadonlySet<string>): { text: string; match: boolean }[] {
  const parts: { text: string; match: boolean }[] = [];
  const add = (text: string, match: boolean) => {
    if (text === "") return;
    const last = parts.at(-1);
    if (last && last.match === match) last.text += text;
    else parts.push({ text, match });
  };
  let at = 0;
  for (const found of title.matchAll(/[\p{L}\p{N}]+/gu)) {
    add(title.slice(at, found.index), false);
    add(found[0], words.has(compared(found[0].toLowerCase())));
    at = found.index + found[0].length;
  }
  add(title.slice(at), false);
  return parts;
}
