import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCaretDown, faCaretRight, faCheck, faLock, faXmark } from "@fortawesome/free-solid-svg-icons";
import { FILTER_ROW_NONE_ID, LIFETIME_CATEGORY_ID, SHARED_CATEGORY_ID, tagLabel, type Category, type Note, type TabFilter, type Tag } from "@nwsnotes/shared";
import { faCircleMinusOutline, faCirclePlusOutline } from "./icons";
import { SharingIcons } from "./sharingIcons";
import "./TagPickers.css";

/** The tags chosen in each category's dropdown: category id -> tag ids. */
export type TagSelection = Record<number, number[]>;

/** The filter row's "(None)" choice and helpers (in shared, as the voice commands use them too). */
export const NONE_TAG_ID = FILTER_ROW_NONE_ID;
export {
  noneChoiceCategories as noneCategories,
  hasNoTagIn,
  passesNoneChoices,
  choicesToFilters as selectionToFilters,
} from "@nwsnotes/shared";

/** What the selected tab (and its additional filters) require of new notes: category id -> tag ids. */
export type TabConstraints = Map<number, number[]>;

/**
 * The new-note rules from a tab's filters and its additional filters. Lifetime isn't included:
 * new notes are always New, and there's no Lifetime dropdown.
 */
export function constraintsFor(filters: TabFilter[]): TabConstraints {
  // A category the tab only crosses tags in needs no tag (its crossed tags are greyed out instead).
  return new Map(
    filters
      .filter((filter) => filter.categoryId !== LIFETIME_CATEGORY_ID && filter.tagIds.length > 0)
      .map((filter) => [filter.categoryId, filter.tagIds]),
  );
}

/**
 * The tags a dropdown actually has chosen, once the tab's rules are applied:
 * a one-tag filter's tag is always included, and a single-select dropdown under
 * a several-tag filter can only hold one of the tab's tags.
 */
function effectiveChosen(category: Category, chosen: number[], tabTagIds: number[] | undefined): number[] {
  const existing = chosen.filter((id) => category.tags.some((tag) => tag.id === id));
  if (!tabTagIds) return existing;
  const locked = tabTagIds.length === 1 ? tabTagIds[0] : undefined;
  if (category.multiSelect) {
    return locked === undefined || existing.includes(locked) ? existing : [...existing, locked];
  }
  if (locked !== undefined) return [locked];
  return existing.filter((id) => tabTagIds.includes(id)).slice(0, 1);
}

/** Chosen tags without the ones the tab crosses. */
function withoutExcluded(chosen: number[], excluded: ReadonlySet<number> | undefined): number[] {
  return excluded && excluded.size > 0 ? chosen.filter((id) => !excluded.has(id)) : chosen;
}

/** The hint on a tag the tab crosses, which new notes can't have. */
function excludedHint(tabName: string | undefined): string {
  return tabName ? `the "${tabName}" tab hides notes with this tag` : "this tab hides notes with this tag";
}

/**
 * A single-select category's choice: at most one tag, the first in the category's order. (A selection
 * can hold more if the category was multi-select when it was made.)
 */
function singleChoice(category: Category, chosen: number[]): number[] {
  const first = category.tags.find((tag) => chosen.includes(tag.id));
  return first ? [first.id] : [];
}

/** What a dropdown or pill row shows as chosen: one tag for a single-select category, unless it's a check-list. */
function shownChoice(category: Category, chosen: number[], checkLists = false): number[] {
  return checkLists || category.multiSelect ? chosen : singleChoice(category, chosen);
}

/** The chosen tag ids that still exist, with the tab's rules applied, in category order then tag order. */
export function selectedTagIds(
  categories: Category[],
  selection: TagSelection,
  constraints?: TabConstraints,
  /** Tags the tab crosses: never chosen, even if left over from another tab. */
  excluded?: ReadonlySet<number>,
): number[] {
  return categories.flatMap((category) => {
    const effective = effectiveChosen(category, withoutExcluded(selection[category.id] ?? [], excluded), constraints?.get(category.id));
    const chosen = category.multiSelect ? effective : singleChoice(category, effective);
    return category.tags.filter((tag) => chosen.includes(tag.id)).map((tag) => tag.id);
  });
}

/** The first category where the tab needs one of its several tags but none is chosen. */
export function missingRequiredCategory(
  categories: Category[],
  selection: TagSelection,
  constraints: TabConstraints,
): Category | undefined {
  return categories.find((category) => {
    const tabTagIds = constraints.get(category.id);
    if (!tabTagIds) return false;
    const chosen = effectiveChosen(category, selection[category.id] ?? [], tabTagIds);
    return !chosen.some((id) => tabTagIds.includes(id));
  });
}

interface Props {
  categories: Category[];
  selection: TagSelection;
  onChange: (selection: TagSelection) => void;
  disabled: boolean;
  /** The selected tab's rules for new notes (notes page only). */
  constraints?: TabConstraints;
  /** The selected tab's crossed tags (notes page only): greyed out, as new notes can't have them. */
  excluded?: ReadonlySet<number>;
  /** The selected tab's name, for explaining locked tags. */
  tabName?: string;
  /** Every dropdown is a check-list, even for single-select categories (the tab editor). */
  checkLists?: boolean;
  /**
   * The filter row: how many notes each tag would show (tag id -> count), how many "(None)" would show
   * (category id -> count), and how many are shown now.
   */
  counts?: { byTag: ReadonlyMap<number, number>; byNone?: ReadonlyMap<number, number>; total: number };
  /** The filter row: each check-list starts with small "select all" and "clear selection" links. */
  selectAll?: boolean;
  /** Check-lists: start with just a small "clear selection" link (when `selectAll` isn't set). */
  clearSelection?: boolean;
  /** Your own shared tags show the sharing icon after their names. */
  showSharing?: boolean;
  /** The filter row: each check-list (but Lifetime's) ends with "(None)", for notes with none of its tags. */
  noneOption?: boolean;
  /** Check-lists: how far each option is indented (option id -> level, 0 for none), e.g. long notes under their parents. */
  indents?: ReadonlyMap<number, number>;
  /** Check-lists: options ticked because of another one (a ticked note's child notes), which can't be unticked themselves. */
  implied?: { ids: ReadonlySet<number>; hint: string };
  /**
   * Check-lists: options shown with a grey tick (a long note whose children are hidden in the list),
   * whatever their own tick. Clicking the box calls `onClick` instead of ticking; with `foldable`, the
   * options under them start folded each time the list opens. "clear selection" calls `onClear` instead
   * of choosing nothing, so it can clear the grey ticks too.
   */
  greyed?: { ids: ReadonlySet<number>; hint: string; onClick: (tagId: number) => void; onClear: () => void };
  /**
   * Check-lists with `indents` (a tree, each option followed by those under it): an option with options
   * under it gets a caret button that folds them away (at every depth) or shows them again. All start
   * shown each time the list opens.
   */
  foldable?: boolean;
  /** Full-tag-list mode: a last line after the categories (the note's parent), scrolling with them. */
  lastRow?: ReactNode;
  /**
   * Check-lists (the filter row's Properties): each box goes empty, ticked, crossed, then empty again. A
   * crossed option is chosen as its negative id, and its count is looked up under that id too.
   */
  triState?: boolean;
}

/** The sharing icon after a tag's name in a picker, if it's one of yours that you've shared. */
function TagSharing({ tag, show }: { tag: Tag; show: boolean | undefined }) {
  return show && tag.sharedOut ? <SharingIcons permission={tag.sharedOut} decorative /> : null;
}

/** One dropdown per category. They have no titles: an unset one shows its category name. */
export function TagPickers({
  categories,
  selection,
  onChange,
  disabled,
  constraints,
  excluded,
  tabName,
  checkLists,
  counts,
  selectAll,
  clearSelection,
  showSharing,
  noneOption,
  indents,
  implied,
  greyed,
  foldable,
  triState,
}: Props) {
  if (categories.length === 0) return null;

  return (
    <div className="tag-pickers">
      {categories.map((category) => (
        <TagDropdown
          key={category.id}
          category={category}
          // Crossed options' negative ids aren't tags, so tri-state lists' choices are used as they are.
          chosen={
            triState
              ? (selection[category.id] ?? [])
              : shownChoice(category, effectiveChosen(category, withoutExcluded(selection[category.id] ?? [], excluded), constraints?.get(category.id)), checkLists)
          }
          tabTagIds={constraints?.get(category.id)}
          excluded={excluded}
          tabName={tabName}
          checkList={checkLists || category.multiSelect}
          disabled={disabled}
          onChange={(tagIds) => onChange({ ...selection, [category.id]: tagIds })}
          counts={counts}
          selectAll={selectAll}
          clearSelection={clearSelection}
          showSharing={showSharing}
          noneOption={noneOption && !category.system}
          noneChosen={(selection[category.id] ?? []).includes(NONE_TAG_ID)}
          indents={indents}
          implied={implied}
          greyed={greyed}
          foldable={foldable}
          triState={triState && (checkLists || category.multiSelect)}
        />
      ))}
    </div>
  );
}

/** A tag's note count after its name, e.g. "(4)"; grey when there are none. */
function TagCount({ count }: { count: number | undefined }) {
  if (count === undefined) return null;
  return <span className={count === 0 ? "tag-count none" : "tag-count"}>({count})</span>;
}

interface DropdownProps {
  counts?: Props["counts"];
  indents?: Props["indents"];
  implied?: Props["implied"];
  greyed?: Props["greyed"];
  foldable?: boolean;
  triState?: boolean;
  selectAll?: boolean;
  clearSelection?: boolean;
  showSharing?: boolean;
  /** The list ends with a "(None)" check-box (filter row only). */
  noneOption?: boolean;
  /** "(None)" is ticked: then no tags are. */
  noneChosen?: boolean;
  category: Category;
  chosen: number[];
  /** The selected tab's tags for this category, if the tab filters on it. */
  tabTagIds: number[] | undefined;
  /** The selected tab's crossed tags: greyed out. */
  excluded?: ReadonlySet<number>;
  tabName: string | undefined;
  checkList: boolean;
  disabled: boolean;
  onChange: (tagIds: number[]) => void;
}

/** An open list's rows are 2.1rem (33.6px) high, plus 0.7rem of padding and a 1px border; it shows up to 15 before scrolling. */
const LIST_ROW_PX = 33.6;
const LIST_PADDING_PX = 13.2;
const LIST_MAX_ROWS = 15;
/** Space kept between an open list and the window's edge. */
const LIST_MARGIN_PX = 8;

/**
 * A button showing the chosen tags (or the category name when none is chosen) that opens a list.
 * Single-select: choosing an option replaces the choice and closes the list. Check-list: tick any number.
 * Built by the app rather than using the browser's own dropdown, so both kinds look and behave alike
 * and the app decides which inputs they respond to (see NotesPage's stylus-mode touch handling).
 */
function TagDropdown({
  category,
  chosen,
  tabTagIds,
  excluded,
  tabName,
  checkList,
  disabled,
  onChange,
  counts,
  selectAll,
  clearSelection,
  showSharing,
  noneOption,
  noneChosen,
  indents,
  implied,
  greyed,
  foldable,
  triState,
}: DropdownProps) {
  /** Where the open list sits. It is positioned on the window, so a scrolling area can't clip it. */
  const [position, setPosition] = useState<{ left: number; top?: number; bottom?: number; room: number }>();
  const open = position !== undefined;
  /** Foldable lists: the options whose options under them are folded away. */
  const [folded, setFolded] = useState<ReadonlySet<number>>(() => new Set());
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const withNone = checkList && noneOption === true;
  /** Check-lists: a first line of small links ("select all" and "clear selection", or just the latter). */
  const withLinks = checkList && (selectAll === true || clearSelection === true);
  const names = [
    ...category.tags.flatMap((tag) => (chosen.includes(tag.id) ? [tagLabel(tag)] : triState && chosen.includes(-tag.id) ? [`not ${tagLabel(tag)}`] : [])),
    ...(withNone && noneChosen ? ["(None)"] : []),
  ];
  const listId = `tag-dropdown-${category.id}`;

  /** A one-tag tab filter fixes this tag. */
  const lockedTagId = tabTagIds?.length === 1 ? tabTagIds[0] : undefined;
  /** A single-select dropdown with its tag fixed by the tab can't be changed at all. */
  const fullyLocked = lockedTagId !== undefined && !checkList;
  /** Under a several-tag filter a single-select dropdown offers only the tab's tags, and one is required. */
  const options = !checkList && tabTagIds ? category.tags.filter((tag) => tabTagIds.includes(tag.id)) : category.tags;
  const lockHint = tabName ? `set by the "${tabName}" tab's filters` : "set by this tab's filters";

  function close() {
    setPosition(undefined);
  }

  function toggleOpen() {
    if (fullyLocked) return;
    const rect = buttonRef.current?.getBoundingClientRect();
    if (open || !rect) {
      close();
      return;
    }
    // Opens downwards when the whole list fits (e.g. in Settings); otherwise towards the side with more
    // room (upwards from the new-note area at the bottom). It's limited to the room there, and scrolls.
    const rows =
      (checkList ? category.tags.length + (withLinks ? 1 : 0) + (withNone ? 1 : 0) : options.length + (tabTagIds ? 0 : 1)) +
      (counts ? 1 : 0);
    const needed = Math.min(rows, LIST_MAX_ROWS) * LIST_ROW_PX + LIST_PADDING_PX;
    const spaceBelow = window.innerHeight - rect.bottom - 4 - LIST_MARGIN_PX;
    const spaceAbove = rect.top - 4 - LIST_MARGIN_PX;
    // Options with a grey tick start with the options under them folded away.
    setFolded(new Set(greyed?.ids ?? []));
    setPosition(
      spaceBelow >= needed || spaceBelow >= spaceAbove
        ? { left: rect.left, top: rect.bottom + 4, room: spaceBelow }
        : { left: rect.left, bottom: window.innerHeight - rect.top + 4, room: spaceAbove },
    );
  }

  // Close when clicking elsewhere, pressing Escape, scrolling or resizing.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    // A scroll elsewhere only closes the list if it moved the button (the list is placed next to it).
    // Scrolls that don't, such as the note list jumping to the bottom when a filter is ticked, leave it open.
    const opened = buttonRef.current?.getBoundingClientRect();
    const onScroll = (event: Event) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      const now = buttonRef.current?.getBoundingClientRect();
      if (!opened || !now || Math.abs(now.top - opened.top) > 1 || Math.abs(now.left - opened.left) > 1) close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  // The list is as wide as its options need (up to the window's width). Left-aligned with its button where it
  // fits; near the window's right edge it moves left instead of being squeezed narrow. Again when unfolding
  // options widens it.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !position) return;
    list.style.left = `${position.left}px`;
    const overflow = list.getBoundingClientRect().right - (document.documentElement.clientWidth - LIST_MARGIN_PX);
    if (overflow > 0) list.style.left = `${Math.max(LIST_MARGIN_PX, position.left - overflow)}px`;
  }, [position, folded]);

  function choose(tagId: number | undefined) {
    onChange(tagId === undefined ? [] : [tagId]);
    close();
    buttonRef.current?.focus();
  }

  /** "(None)" isn't in `chosen`, which only holds tags: ticking a tag keeps it ticked (notes with none of the tags, or with a ticked one). */
  const keptNone = withNone && noneChosen ? [NONE_TAG_ID] : [];
  function toggle(tagId: number, checked: boolean) {
    onChange([...(checked ? [...chosen, tagId] : chosen.filter((id) => id !== tagId)), ...keptNone]);
  }

  /** Tri-state lists: empty, then ticked, then crossed (chosen as its negative id), then empty again. */
  function cycle(tagId: number) {
    const rest = chosen.filter((id) => id !== tagId && id !== -tagId);
    onChange(chosen.includes(tagId) ? [...rest, -tagId] : chosen.includes(-tagId) ? rest : [...rest, tagId]);
  }

  /**
   * The check-list's rows: every option except those under a folded one, each with whether it has options
   * under it (the next option is deeper), so a caret when the list is foldable.
   */
  const checkRows: { tag: Tag; indent: number; hasChildren: boolean }[] = [];
  if (checkList) {
    /** While set, options deeper than this are under a folded one. */
    let hiddenBelow: number | undefined;
    category.tags.forEach((tag, index) => {
      const indent = indents?.get(tag.id) ?? 0;
      const next = category.tags[index + 1];
      const hasChildren = foldable === true && next !== undefined && (indents?.get(next.id) ?? 0) > indent;
      if (hiddenBelow !== undefined && indent > hiddenBelow) return;
      hiddenBelow = hasChildren && folded.has(tag.id) ? indent : undefined;
      checkRows.push({ tag, indent, hasChildren });
    });
  }

  function toggleFolded(tagId: number) {
    const next = new Set(folded);
    if (!next.delete(tagId)) next.add(tagId);
    setFolded(next);
  }

  // Grey ticks (collapsed notes in the Long filter) count as a choice too: the filter row's thick border shows.
  const classes = ["tag-dropdown-button", names.length === 0 && (greyed?.ids.size ?? 0) === 0 && "unset", fullyLocked && "locked"].filter(Boolean);

  return (
    <div className="tag-dropdown" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={classes.join(" ")}
        title={fullyLocked ? `${category.name} (${lockHint})` : category.name}
        aria-label={`${category.name}: ${names.length > 0 ? names.join(", ") : "no tag"}${fullyLocked ? `, ${lockHint}` : ""}`}
        aria-haspopup={fullyLocked ? undefined : "true"}
        aria-expanded={fullyLocked ? undefined : open}
        aria-controls={fullyLocked ? undefined : listId}
        aria-disabled={fullyLocked || undefined}
        disabled={disabled}
        onClick={toggleOpen}
      >
        {fullyLocked && <FontAwesomeIcon icon={faLock} className="lock-icon" />}
        {names.length > 0 ? names.join(", ") : category.name}
      </button>
      {open && (
        <div
          className="tag-dropdown-list"
          ref={listRef}
          id={listId}
          role="group"
          aria-label={category.name}
          style={
            {
              left: position.left,
              top: position.top,
              bottom: position.bottom,
              width: "max-content",
              maxWidth: `calc(100vw - ${2 * LIST_MARGIN_PX}px)`,
              "--list-room": `${position.room}px`,
            } as CSSProperties
          }
        >
          {/* "select all" ticks every tag (greyed out once they all are); "clear selection" unticks every tag
              and "(None)", but not a tag the tab fixes (greyed out once nothing else is ticked). */}
          {withLinks && (
            <div className="tag-dropdown-links">
              {selectAll && (
                <button
                  type="button"
                  className="tag-dropdown-select-all"
                  disabled={category.tags.every((tag) => chosen.includes(tag.id))}
                  onClick={() => onChange([...category.tags.map((tag) => tag.id), ...keptNone])}
                >
                  select all
                </button>
              )}
              <button
                type="button"
                className="tag-dropdown-select-all"
                disabled={!noneChosen && chosen.every((id) => id === lockedTagId) && (greyed?.ids.size ?? 0) === 0}
                onClick={() => (greyed ? greyed.onClear() : onChange(lockedTagId !== undefined ? [lockedTagId] : []))}
              >
                clear selection
              </button>
            </div>
          )}
          {checkList ? (
            checkRows.map(({ tag, indent, hasChildren }) => {
              const grey = greyed?.ids.has(tag.id) === true;
              const locked = !grey && (tag.id === lockedTagId || implied?.ids.has(tag.id) === true);
              const hidden = excluded?.has(tag.id) === true;
              const crossed = triState === true && chosen.includes(-tag.id);
              const isFolded = folded.has(tag.id);
              const label = (
                <label
                  key={tag.id}
                  className={grey ? "greyed" : locked ? "locked" : hidden ? "unavailable" : undefined}
                  title={grey ? greyed?.hint : tag.id === lockedTagId ? lockHint : locked ? implied?.hint : hidden ? excludedHint(tabName) : undefined}
                  style={!foldable && indent > 0 ? { paddingLeft: `${0.75 + indent * 1.25}rem` } : undefined}
                >
                  {grey ? (
                    // Its children are hidden: clicking shows them again (and unfolds them here).
                    <input
                      type="checkbox"
                      className="grey-tick"
                      checked
                      onChange={() => {
                        const next = new Set(folded);
                        next.delete(tag.id);
                        setFolded(next);
                        greyed?.onClick(tag.id);
                      }}
                    />
                  ) : crossed ? (
                    // A box the app draws, so it can hold a cross; checked to a screen reader, whose name starts "Not".
                    <span className="tri-state-box">
                      <input type="checkbox" checked onChange={() => cycle(tag.id)} />
                      <FontAwesomeIcon icon={faXmark} aria-hidden />
                    </span>
                  ) : (
                    <input
                      type="checkbox"
                      checked={chosen.includes(tag.id) || locked}
                      disabled={locked || hidden}
                      onChange={(event) => (triState ? cycle(tag.id) : toggle(tag.id, event.target.checked))}
                    />
                  )}
                  {crossed && <span className="visually-hidden">Not </span>}
                  {tagLabel(tag)}
                  <TagSharing tag={tag} show={showSharing} />
                  <TagCount count={counts?.byTag.get(crossed ? -tag.id : tag.id)} />
                  {locked && <FontAwesomeIcon icon={faLock} className="lock-icon" />}
                </label>
              );
              if (!foldable) return label;
              // Left of the tick box: folds or unfolds the options under it. Outside the label, so it never ticks the box.
              return (
                <div key={tag.id} className="tag-dropdown-tree-row" style={{ paddingLeft: `${0.25 + indent * 1.25}rem` }}>
                  {hasChildren ? (
                    <button
                      type="button"
                      className="tag-dropdown-caret"
                      aria-expanded={!isFolded}
                      aria-label={`${isFolded ? "Show" : "Hide"} the notes inside ${tagLabel(tag)}`}
                      title={isFolded ? "Show the notes inside it" : "Hide the notes inside it"}
                      onClick={() => toggleFolded(tag.id)}
                    >
                      <FontAwesomeIcon icon={isFolded ? faCaretRight : faCaretDown} />
                    </button>
                  ) : (
                    <span className="tag-dropdown-caret" aria-hidden />
                  )}
                  {label}
                </div>
              );
            })
          ) : (
            <>
              {/* Under a tab that filters on this category, a tag is required, so there's no "no tag" option. */}
              {!tabTagIds && (
                <Option label={category.name} unset chosen={chosen.length === 0} onChoose={() => choose(undefined)} />
              )}
              {options.map((tag) => (
                <Option
                  key={tag.id}
                  label={tagLabel(tag)}
                  after={<TagSharing tag={tag} show={showSharing} />}
                  chosen={chosen.includes(tag.id)}
                  onChoose={() => choose(tag.id)}
                  {...(excluded?.has(tag.id) && { unavailable: excludedHint(tabName) })}
                />
              ))}
            </>
          )}
          {/* Notes with none of this category's tags (as well as those with a ticked tag). */}
          {withNone && (
            <label className="tag-dropdown-none">
              <input
                type="checkbox"
                checked={noneChosen === true}
                onChange={(event) => onChange(event.target.checked ? [...chosen, NONE_TAG_ID] : chosen)}
              />
              (None)
              <TagCount count={counts?.byNone?.get(category.id)} />
            </label>
          )}
          {/* Not an option: how many notes the list shows now. */}
          {counts && <div className="tag-dropdown-total">TOTAL: {counts.total}</div>}
        </div>
      )}
    </div>
  );
}

/** One option in a single-select list, with a tick when it's the current choice. */
function Option({
  label,
  after,
  unset,
  chosen,
  unavailable,
  onChoose,
}: {
  label: string;
  /** Shown after the label (a shared tag's sharing icon). */
  after?: ReactNode;
  unset?: boolean;
  chosen: boolean;
  /** Why it can't be chosen (a tag the tab crosses): greyed out, with this as its hint. */
  unavailable?: string;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      className={["tag-option", unset && "unset", unavailable && "unavailable"].filter(Boolean).join(" ")}
      aria-pressed={chosen}
      disabled={unavailable !== undefined}
      title={unavailable}
      onClick={onChoose}
    >
      <span className="tag-option-tick">{chosen && <FontAwesomeIcon icon={faCheck} />}</span>
      {label}
      {after}
    </button>
  );
}

/** For `lockedCategoryIds`: "Shared with me" alone, greyed out on a note shared with you (only its owner changes those tags). */
export const SHARED_CATEGORY_LOCK: ReadonlySet<number> = new Set([SHARED_CATEGORY_ID]);

/** Props of the add/edit area's tag chooser: which categories are dropdowns, the rest being pills. */
interface MixedProps extends Props {
  /** Categories shown as a dropdown (the others are pill lines). */
  collapsed: number[];
  onCollapsedChange: (categoryIds: number[]) => void;
  /** Double-clicking a pill: called with the selection with that tag set (when editing, to save the note). */
  onPillDoubleClick?: (selection: TagSelection) => void;
  /** Categories shown but greyed out, so they can't be changed ("Shared with me" on a note shared with me). */
  lockedCategoryIds?: ReadonlySet<number>;
  /** Tags that can't be taken off, with why (the last tag of a note's creator, which only they can take off). */
  lockedTags?: { ids: ReadonlySet<number>; hint: string };
}

/**
 * The add/edit area's tags: each category is either a dropdown or a line of pills, and can be switched.
 * The dropdowns come first, in one row, each with an expand button (an outline circle-plus) just right
 * of it; then a line per expanded category: its name (small, grey), a collapse button (outline
 * circle-minus) just right of it, and every tag as a pill. A chosen pill is dark, an unchosen one light;
 * tapping toggles it. The tab's rules apply either way: a locked tag can't be turned off, and in a
 * single-select category where one of several tags is required, the others can't be chosen.
 */
export function MixedTagPicker({
  categories,
  selection,
  disabled,
  constraints,
  excluded,
  tabName,
  showSharing,
  lastRow,
  collapsed,
  onCollapsedChange,
  onPillDoubleClick,
  lockedCategoryIds,
  lockedTags,
  onChange: changeSelection,
}: MixedProps) {
  if (categories.length === 0 && !lastRow) return null;
  // A locked tag that's chosen stays chosen, and a single-select category holding one can't change.
  const lockedChosen = (category: Category) => category.tags.some((tag) => lockedTags?.ids.has(tag.id) && selection[category.id]?.includes(tag.id));
  const greyedOut = (category: Category) =>
    disabled || lockedCategoryIds?.has(category.id) === true || (!category.multiSelect && lockedChosen(category));
  const onChange = (next: TagSelection) => {
    if (!lockedTags) return changeSelection(next);
    const kept = { ...next };
    for (const category of categories) {
      const locked = category.tags.filter((tag) => lockedTags.ids.has(tag.id) && selection[category.id]?.includes(tag.id)).map((tag) => tag.id);
      if (locked.length > 0) kept[category.id] = [...new Set([...(kept[category.id] ?? []), ...locked])];
    }
    changeSelection(kept);
  };
  const lockHint = tabName ? `set by the "${tabName}" tab's filters` : "set by this tab's filters";
  const dropdowns = categories.filter((category) => collapsed.includes(category.id));
  const pillLines = categories.filter((category) => !collapsed.includes(category.id));

  return (
    <div className="tag-mixed-picker">
      {dropdowns.length > 0 && (
        <div className="tag-pickers">
          {dropdowns.map((category) => (
            <div key={category.id} className="tag-dropdown-toggle">
              <TagDropdown
                category={category}
                chosen={shownChoice(category, effectiveChosen(category, withoutExcluded(selection[category.id] ?? [], excluded), constraints?.get(category.id)))}
                tabTagIds={constraints?.get(category.id)}
                excluded={excluded}
                tabName={tabName}
                checkList={category.multiSelect}
                disabled={greyedOut(category)}
                onChange={(tagIds) => onChange({ ...selection, [category.id]: tagIds })}
                showSharing={showSharing}
                implied={lockedTags && lockedChosen(category) ? lockedTags : undefined}
              />
              <button
                type="button"
                className="category-toggle"
                aria-label={`Show ${category.name} as pills`}
                title={`Show ${category.name} as pills`}
                aria-expanded={false}
                onClick={() => onCollapsedChange(collapsed.filter((id) => id !== category.id))}
              >
                <FontAwesomeIcon icon={faCirclePlusOutline} />
              </button>
            </div>
          ))}
        </div>
      )}
      {(pillLines.length > 0 || lastRow) && (
        <div className="tag-pill-picker">
          {pillLines.map((category) => {
            const tabTagIds = constraints?.get(category.id);
            const chosen = shownChoice(category, effectiveChosen(category, withoutExcluded(selection[category.id] ?? [], excluded), tabTagIds));
            const lockedTagId = tabTagIds?.length === 1 ? tabTagIds[0] : undefined;

            function toggle(tagId: number) {
              const isChosen = chosen.includes(tagId);
              // Single-select: choosing a tag unchooses the others; tapping the chosen one clears it.
              const next = category.multiSelect
                ? isChosen
                  ? chosen.filter((id) => id !== tagId)
                  : [...chosen, tagId]
                : isChosen
                  ? []
                  : [tagId];
              onChange({ ...selection, [category.id]: next });
            }

            /**
             * A double click's two clicks have toggled the pill twice by now. The tag is set (in a single-select
             * category, alone), whatever that left.
             */
            function setAndFinish(tagId: number) {
              if (!onPillDoubleClick) return;
              const next = category.multiSelect ? (chosen.includes(tagId) ? chosen : [...chosen, tagId]) : [tagId];
              const nextSelection = { ...selection, [category.id]: next };
              onChange(nextSelection);
              onPillDoubleClick(nextSelection);
            }

            return (
              <div key={category.id} className="tag-pill-row" role="group" aria-label={category.name}>
                {/* The name and the collapse button are one button: tapping either shows the category as a dropdown. */}
                <button
                  type="button"
                  className="category-toggle with-name"
                  aria-label={`Show ${category.name} as a dropdown`}
                  title={`Show ${category.name} as a dropdown`}
                  aria-expanded
                  onClick={() => onCollapsedChange([...collapsed, category.id])}
                >
                  <span className="tag-pill-category">{category.name}</span>
                  <FontAwesomeIcon icon={faCircleMinusOutline} />
                </button>
                {category.tags.map((tag) => {
                  const isChosen = chosen.includes(tag.id);
                  const lockedHere = isChosen && lockedTags?.ids.has(tag.id) === true;
                  const locked = tag.id === lockedTagId || lockedHere;
                  // Under a several-tag filter, a single-select category only offers the tab's tags.
                  // Nor a tag the tab crosses.
                  const crossed = excluded?.has(tag.id) === true;
                  const unavailable = crossed || (!category.multiSelect && tabTagIds !== undefined && !tabTagIds.includes(tag.id));
                  const classes = ["tag-pill", isChosen && "chosen", locked && "locked", unavailable && "unavailable"];
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      className={classes.filter(Boolean).join(" ")}
                      aria-pressed={isChosen}
                      title={
                        lockedHere
                          ? `${tagLabel(tag)} (${lockedTags!.hint})`
                          : locked
                          ? `${tagLabel(tag)} (${lockHint})`
                          : crossed
                            ? `${tagLabel(tag)} (${excludedHint(tabName)})`
                            : unavailable
                              ? `${tagLabel(tag)} (not shown in this tab)`
                              : tagLabel(tag)
                      }
                      disabled={greyedOut(category) || locked || unavailable}
                      onClick={() => toggle(tag.id)}
                      onDoubleClick={() => setAndFinish(tag.id)}
                    >
                      {locked && <FontAwesomeIcon icon={faLock} className="lock-icon" />}
                      {tagLabel(tag)}
                      <TagSharing tag={tag} show={showSharing} />
                    </button>
                  );
                })}
              </div>
            );
          })}
          {lastRow}
        </div>
      )}
    </div>
  );
}

/** Multi-select: the pills clicked so far, as tag id -> whether it ended chosen (to add) or not (to remove). */
export type BulkTagChanges = Map<number, boolean>;

interface BulkProps {
  categories: Category[];
  /** The notes selected in the list. With none, the pills can't be clicked. */
  notes: Note[];
  changes: BulkTagChanges;
  onChange: (changes: BulkTagChanges) => void;
  disabled: boolean;
  /** Your own shared tags show the sharing icon after their names. */
  showSharing?: boolean;
  /** A line after the categories: the Parent line. */
  lastRow?: ReactNode;
}

/**
 * Multi-select (bulk tag editing): every tag as a pill, showing whether all, some or none of the
 * selected notes have it (chosen, mixed or not), until it's clicked. Clicking a not-chosen or mixed
 * pill chooses it, and a chosen one unchooses it. In a single-select category, choosing a tag also
 * unchooses the category's other tags (all counting as clicked). Tab rules don't apply.
 */
export function BulkTagPicker({ categories, notes, changes, onChange, disabled, showSharing, lastRow }: BulkProps) {
  if (categories.length === 0 && !lastRow) return null;

  function stateOf(tagId: number): "chosen" | "mixed" | "none" {
    const changed = changes.get(tagId);
    if (changed !== undefined) return changed ? "chosen" : "none";
    const count = notes.filter((note) => note.tagIds.includes(tagId)).length;
    return count === 0 ? "none" : count === notes.length ? "chosen" : "mixed";
  }

  return (
    <div className="tag-pill-picker">
      {categories.map((category) => {
        function toggle(tagId: number) {
          const choose = stateOf(tagId) !== "chosen";
          const next = new Map(changes);
          next.set(tagId, choose);
          if (choose && !category.multiSelect) {
            for (const tag of category.tags) if (tag.id !== tagId) next.set(tag.id, false);
          }
          onChange(next);
        }

        return (
          <div key={category.id} className="tag-pill-row" role="group" aria-label={category.name}>
            <span className="tag-pill-category">{category.name}</span>
            {category.tags.map((tag) => {
              const state = stateOf(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  className={state === "none" ? "tag-pill" : `tag-pill ${state}`}
                  aria-pressed={state === "chosen" ? true : state === "mixed" ? "mixed" : false}
                  title={state === "mixed" ? `${tag.name} (some of the selected notes)` : tag.name}
                  disabled={disabled || notes.length === 0}
                  onClick={() => toggle(tag.id)}
                >
                  {tag.name}
                  <TagSharing tag={tag} show={showSharing} />
                </button>
              );
            })}
          </div>
        );
      })}
      {lastRow}
    </div>
  );
}
