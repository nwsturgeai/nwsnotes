/* The Lifetime line offered among the tags when editing a note and in multi-select (Specs/lifetime.md, "Custom Active states"). */
import { useMemo } from "react";
import {
  isActiveLifetime,
  lifetimeOf,
  lifetimeStatesOf,
  LIFETIME_ACTIVE,
  LIFETIME_CATEGORY_ID,
  LIFETIME_NEW,
  takesLifetimeChoice,
  type Category,
  type Note,
} from "@nwsnotes/shared";
import { useNotebook } from "./notebookContext";
import type { TagSelection } from "./TagPickers";

export function useLifetimeLine() {
  const { categories, userCategories } = useNotebook();
  /**
   * The notebook's custom Active states (see Specs/lifetime.md, "Custom Active states"): with any, editing a note and
   * multi-select offer a Lifetime line. A team's notebook has none.
   */
  const lifetimeStates = useMemo(() => lifetimeStatesOf(categories), [categories]);
  const lifetimeCategory = categories.find((category) => category.id === LIFETIME_CATEGORY_ID);
  /**
   * The Lifetime line when editing `note`: Active and the custom states (and New, for a New note), only for the
   * notebook's own saved notes that are New, Active or in a custom state. Undefined when it isn't offered.
   */
  const editLifetimeCategory = (note: Note): Category | undefined => {
    if (lifetimeStates.length === 0 || !lifetimeCategory || note.shared || note.id < 0 || !takesLifetimeChoice(lifetimeOf(note))) return undefined;
    const isNew = lifetimeOf(note) === LIFETIME_NEW;
    return { ...lifetimeCategory, tags: lifetimeCategory.tags.filter((tag) => isActiveLifetime(tag.id) || (isNew && tag.id === LIFETIME_NEW)) };
  };
  /** The categories the editor shows for `note`: the user's own, then the Lifetime line if it's offered. */
  const editCategoriesFor = (note: Note): Category[] => {
    const lifetime = editLifetimeCategory(note);
    return lifetime ? [...userCategories, lifetime] : userCategories;
  };
  /** Multi-select's Lifetime line: Active and the custom states (none without custom states). */
  const bulkLifetimeCategory: Category | undefined =
    lifetimeStates.length > 0 && lifetimeCategory
      ? { ...lifetimeCategory, tags: lifetimeCategory.tags.filter((tag) => isActiveLifetime(tag.id)) }
      : undefined;

  /**
   * The Lifetime the editor's Lifetime line gives `note`, if it changes it: the custom state or Active chosen, or Active
   * when its choice is cleared. Undefined when the line isn't offered, or the note keeps its Lifetime.
   */
  function chosenLifetime(note: Note, selection: TagSelection): number | undefined {
    if (!editLifetimeCategory(note)) return undefined;
    const chosen = selection[LIFETIME_CATEGORY_ID] ?? [];
    const current = lifetimeOf(note);
    if (chosen.includes(current)) return undefined;
    const target = chosen.find((id) => id !== LIFETIME_NEW) ?? LIFETIME_ACTIVE;
    return target === current ? undefined : target;
  }

  return { editCategoriesFor, bulkLifetimeCategory, chosenLifetime };
}
