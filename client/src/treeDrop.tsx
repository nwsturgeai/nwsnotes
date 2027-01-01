/*
 * Edit-order mode with Show in hierarchy (Specs/tabs.md, "Reordering a tree"): dragging a note in a list
 * drawn as a tree sets its parent as well as its place. Up and down chooses the gap; sideways chooses the
 * level within it (see treeDropLevels in shared). The gap shows every level it offers, with the one chosen
 * drawn solid, joined to the note it will be inside, and saying so.
 */
import type { CSSProperties } from "react";
import {
  descendantIds,
  isLongForm,
  nearestLevel,
  orderNotes,
  treeDropAnchor,
  treeDropLevels,
  type Note,
  type TreeDropLevel,
  type TreeDropRow,
} from "@nwsnotes/shared";
import { shortTitle } from "./parents";
import "./treeDrop.css";

/** The dragged note and every note inside it: they move together, so the list leaves the others out meanwhile. */
export function movingWith(notes: readonly Note[], noteId: number): Set<number> {
  return new Set([noteId, ...descendantIds(notes, noteId)]);
}

/** Where a dragged note would land in a tree list. */
export interface TreeDropChoice {
  /** The levels the gap offers (only those the note may take), shallowest first. */
  levels: TreeDropLevel[];
  /** The one chosen by how far the note has been moved sideways. */
  chosen: TreeDropLevel | undefined;
  /** The note's parent once dropped there. */
  parentId: number | undefined;
  /** Why it can't go there at all, if it can't. */
  refused: string | undefined;
  /** What the gap says. */
  label: string;
}

/** The rows a drop is worked out from: the listed notes (the dragged one and the notes inside it left out), with their levels. */
function dropRows(others: Note[], depths: ReadonlyMap<number, number> | undefined): TreeDropRow[] {
  return others.map((note) => ({ id: note.id, depth: depths?.get(note.id) ?? 0, canHoldChildren: isLongForm(note) }));
}

/** The note's nearest ancestor among `shown` (the note the list draws it inside), if any. */
function shownAncestor(note: Note, shown: ReadonlySet<number>, notes: readonly Note[]): number | undefined {
  const seen = new Set([note.id]);
  let parentId = note.parentId;
  while (parentId !== undefined && !seen.has(parentId)) {
    if (shown.has(parentId)) return parentId;
    seen.add(parentId);
    parentId = notes.find((other) => other.id === parentId)?.parentId;
  }
  return undefined;
}

/**
 * Where `note` would land at `target` (an index among `others`, the listed notes without it and the notes
 * inside it), at the level nearest `wanted` (its depth when picked up, plus how far it's been moved
 * sideways). Shown inside the same note as before, it keeps its own parent, even one the list doesn't show;
 * otherwise its parent is the note it's shown inside. Someone else's note can't change parent here, and
 * your own can't go inside someone else's.
 */
export function treeDropChoice(
  note: Note,
  others: Note[],
  depths: ReadonlyMap<number, number> | undefined,
  target: number,
  wanted: number,
  notes: readonly Note[],
): TreeDropChoice {
  const shownIn = shownAncestor(note, new Set(others.map((other) => other.id)), notes);
  const parentAt = (level: TreeDropLevel) => (level.parentId === shownIn ? note.parentId : level.parentId);
  const allowed = (level: TreeDropLevel) => {
    const parentId = parentAt(level);
    if (note.shared) return parentId === note.parentId;
    return parentId === undefined || notes.find((other) => other.id === parentId)?.shared === undefined;
  };
  const levels = treeDropLevels(dropRows(others, depths), target).filter(allowed);
  const chosen = nearestLevel(levels, wanted);
  if (!chosen) {
    const refused = note.shared
      ? `${note.shared.ownerName}'s note can only go where it stays inside the same note.`
      : "Your note can't go inside someone else's note.";
    return { levels, chosen, parentId: note.parentId, refused, label: "Can't go here" };
  }
  const parent = chosen.parentId === undefined ? undefined : notes.find((other) => other.id === chosen.parentId);
  const label = parent ? `Inside "${shortTitle(parent, 30)}"` : "Top level";
  return { levels, chosen, parentId: parentAt(chosen), refused: undefined, label };
}

/**
 * The shared order with `note` dropped at `target` among `others` at `depth` (see treeDropAnchor): notes
 * not listed keep their places.
 */
export function treeDropOrder(note: Note, others: Note[], depths: ReadonlyMap<number, number> | undefined, target: number, depth: number, notes: readonly Note[], noteOrder: number[]): number[] {
  const order = orderNotes([...notes], noteOrder)
    .map((other) => other.id)
    .filter((id) => id !== note.id);
  const anchor = treeDropAnchor(dropRows(others, depths), target, depth);
  let at: number;
  if ("after" in anchor) at = order.indexOf(anchor.after) + 1;
  else if ("before" in anchor) at = order.indexOf(anchor.before);
  else if ("lastChildOf" in anchor) {
    // After the notes already inside it (some may be hidden), or straight after it if there are none.
    const inside = new Set(notes.filter((other) => other.parentId === anchor.lastChildOf).map((other) => other.id));
    const last = order.reduce((found, id, index) => (inside.has(id) ? index : found), order.indexOf(anchor.lastChildOf));
    at = last + 1;
  } else at = 0;
  if (at < 0) at = order.length;
  return [...order.slice(0, at), note.id, ...order.slice(at)];
}

/** A note with a new parent (none: at the top level). */
export function withParent(note: Note, parentId: number | undefined): Note {
  const { parentId: _old, ...rest } = note;
  return parentId === undefined ? rest : { ...rest, parentId };
}

/**
 * The gap in a tree list: a faint dashed line at each level it offers, and the chosen one as a solid box
 * from its indent, joined by an elbow to the note it will be inside, with a label saying where it goes.
 */
export function TreeGap({ height, choice }: { height: number; choice: TreeDropChoice }) {
  const depth = (level: number) => ({ "--depth": level }) as CSSProperties;
  const chosen = choice.chosen;
  return (
    <li
      className={choice.refused ? "drag-gap tree-gap refused" : "drag-gap tree-gap"}
      style={{ height }}
      data-level={chosen?.depth}
      title={choice.refused}
    >
      {choice.levels
        .filter((level) => level !== chosen)
        .map((level) => (
          <span key={level.depth} className="tree-gap-level" style={depth(level.depth)} />
        ))}
      {chosen && chosen.depth > 0 && <span className="tree-gap-elbow" style={depth(chosen.depth)} />}
      <span className="tree-gap-box" style={depth(chosen?.depth ?? 0)} />
      {/* On the gap's top edge, over the dragged note (which otherwise hides the gap). */}
      <span className="tree-gap-label" style={depth(chosen?.depth ?? 0)}>
        {choice.label}
      </span>
    </li>
  );
}
