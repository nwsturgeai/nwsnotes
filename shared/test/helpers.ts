import type { Note } from "../src/index";

/** A note with sensible defaults; give only what a test cares about. */
export function note(fields: Partial<Note> & { id: number }): Note {
  return {
    titleText: `Note ${fields.id}`,
    createdDateTime: "2026-01-01T00:00:00.000Z",
    lastModifiedDateTime: "2026-01-01T00:00:00.000Z",
    tagsChangedDateTime: "2026-01-01T00:00:00.000Z",
    tagIds: [],
    ...fields,
  };
}

/** A valid-looking PNG data URL: the PNG signature and the start of a header, in base64 (no padding, so more can be added). */
export const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA";
