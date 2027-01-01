import { LIFETIME_ARCHIVED, LIFETIME_BIN, LIFETIME_WAITING, lifetimeOf, type Category, type Note, type Tag } from "@nwsnotes/shared";

/**
 * Tag colours. A tag's hue (in degrees) is shown in several shades, each a saturation and value
 * (HSV, as in the spec) drawn as the matching CSS hsl() colour.
 */

/** Saturation and value (0-1) for each place a hue is shown. */
const SHADES = {
  /** The boxes on the settings and category pages. */
  swatch: { s: 1, v: 1 },
  /** Notes that are New or Active. */
  active: { s: 0.18, v: 1 },
  waiting: { s: 0.25, v: 0.85 },
  archived: { s: 0.3, v: 0.55 },
} as const;

export type Shade = keyof typeof SHADES;

/** A hue in one of the shades, as a CSS colour. */
export function hueColour(hue: number, shade: Shade): string {
  const { s, v } = SHADES[shade];
  // HSV to HSL: same hue; lightness and HSL saturation from the value and HSV saturation.
  const l = v * (1 - s / 2);
  const sl = l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l);
  return `hsl(${hue} ${Math.round(sl * 1000) / 10}% ${Math.round(l * 1000) / 10}%)`;
}

/** The tag a note is tinted by: the first of its tags that has a hue, in category then tag order. */
function hueTag(note: Note, categories: Category[]): (Tag & { hue: number }) | undefined {
  for (const category of categories) {
    for (const tag of category.tags) {
      if (tag.hue !== undefined && note.tagIds.includes(tag.id)) return tag as Tag & { hue: number };
    }
  }
  return undefined;
}

/** The hue a note is tinted with: from the first of its tags that has one, in category then tag order. */
export function noteHue(note: Note, categories: Category[]): number | undefined {
  return hueTag(note, categories)?.hue;
}

/** A tinted note's background for its Lifetime (Bin notes are never tinted). */
export function noteBackground(note: Note, hue: number): string {
  const lifetime = lifetimeOf(note);
  return hueColour(hue, lifetime === LIFETIME_WAITING ? "waiting" : lifetime === LIFETIME_ARCHIVED ? "archived" : "active");
}

/**
 * Why a note isn't white in the notes list, and its colour there; undefined for a white one (New or Active,
 * with no tag that has a hue). `reason` is what gives it the colour: the tinting tag's name (with "Waiting"
 * or "Archived" after it, which shade it), or the Lifetime. `background` is the tint, or for an untinted note
 * the Lifetime's own colour, which a class in noteStates.css gives (`lifetime`: "waiting", "archived" or "binned").
 */
export function noteColour(
  note: Note,
  categories: Category[],
): { reason: string; background?: string; lifetime?: "waiting" | "archived" | "binned" } | undefined {
  const lifetime = lifetimeOf(note);
  if (lifetime === LIFETIME_BIN) return { reason: "Bin", lifetime: "binned" };
  const shade = lifetime === LIFETIME_WAITING ? "Waiting" : lifetime === LIFETIME_ARCHIVED ? "Archived" : undefined;
  const tag = hueTag(note, categories);
  if (tag) return { reason: shade ? `${tag.name}, ${shade}` : tag.name, background: noteBackground(note, tag.hue) };
  if (shade) return { reason: shade, lifetime: shade === "Waiting" ? "waiting" : "archived" };
  return undefined;
}
