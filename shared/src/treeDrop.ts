/*
 * Edit-order mode with Show in hierarchy (Specs/tabs.md): where a dragged note can go in a list drawn as a
 * tree. A gap between two rows can offer several levels: as deep as one inside the row above (if that's a
 * long-form note, which can have notes inside it), and as shallow as the row below (anything shallower
 * would split the tree). Each level puts the note inside the nearest row above it at the level above.
 */

/** A listed row, as a drop works it out (the dragged note and the notes inside it left out). */
export interface TreeDropRow {
  id: number;
  /** How many shown notes it's inside. */
  depth: number;
  /** Whether notes can go inside it (a long-form note). */
  canHoldChildren: boolean;
}

/** One level a note can be dropped at. */
export interface TreeDropLevel {
  depth: number;
  /** The shown note it would be inside; undefined at the top level. */
  parentId: number | undefined;
}

/** The levels a note dropped at `target` (an index among `rows`) can take, shallowest first. */
export function treeDropLevels(rows: TreeDropRow[], target: number): TreeDropLevel[] {
  const above = rows[target - 1];
  const below = rows[target];
  const deepest = above ? above.depth + (above.canHoldChildren ? 1 : 0) : 0;
  const shallowest = Math.min(below ? below.depth : 0, deepest);
  const levels: TreeDropLevel[] = [];
  for (let depth = shallowest; depth <= deepest; depth++) {
    levels.push({ depth, parentId: depth === 0 ? undefined : nearestAbove(rows, target, depth - 1)?.id });
  }
  return levels;
}

/** The level nearest to `wanted` (a depth) among `levels`, if there are any. */
export function nearestLevel(levels: TreeDropLevel[], wanted: number): TreeDropLevel | undefined {
  let best: TreeDropLevel | undefined;
  for (const level of levels) {
    if (!best || Math.abs(level.depth - wanted) < Math.abs(best.depth - wanted)) best = level;
  }
  return best;
}

/**
 * Where in the shared order a note dropped at `target` at `depth` goes, so it's listed there: straight after
 * the note before it at that level (inside the same note), or failing that straight before the one after it;
 * with neither shown, after the notes already inside its new parent (`lastChildOf`: some may be hidden, by a
 * collapsed note or the tab's filters), or at the start of an empty list.
 */
export type TreeDropAnchor = { after: number } | { before: number } | { lastChildOf: number } | { start: true };

export function treeDropAnchor(rows: TreeDropRow[], target: number, depth: number): TreeDropAnchor {
  for (let i = target - 1; i >= 0 && rows[i]!.depth >= depth; i--) {
    if (rows[i]!.depth === depth) return { after: rows[i]!.id };
  }
  for (let i = target; i < rows.length && rows[i]!.depth >= depth; i++) {
    if (rows[i]!.depth === depth) return { before: rows[i]!.id };
  }
  const parent = depth === 0 ? undefined : nearestAbove(rows, target, depth - 1);
  return parent ? { lastChildOf: parent.id } : { start: true };
}

/** The nearest row above `target` at `depth`. */
function nearestAbove(rows: TreeDropRow[], target: number, depth: number): TreeDropRow | undefined {
  for (let i = target - 1; i >= 0; i--) {
    if (rows[i]!.depth === depth) return rows[i];
    if (rows[i]!.depth < depth) return undefined;
  }
  return undefined;
}
