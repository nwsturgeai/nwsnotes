import type { Note } from "@nwsnotes/shared";

/**
 * A note's React key in lists and on whiteboards: its `clientId` where it has one (every note added from the app),
 * otherwise its id. A note saved in the background swaps its temporary id for its real one once it's saved, but
 * keeps its `clientId`, so its row stays as it is rather than being drawn afresh.
 */
export function noteKey(note: Note): string | number {
  return note.clientId ?? note.id;
}
