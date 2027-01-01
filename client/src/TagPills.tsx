import {
  LIFETIME_ACTIVE,
  LIFETIME_ARCHIVED,
  LIFETIME_BIN,
  LIFETIME_NEW,
  LIFETIME_WAITING,
  tagLabel,
  type Category,
} from "@nwsnotes/shared";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";
import { SharingIcons } from "./sharingIcons";
import "./TagPills.css";

/**
 * A pill after a note's tags that isn't a tag, each kind in its own colour: "Long (12)" (amber), a
 * child note's parent (purple), a long note's child count (purple, after an icon), and a tab's
 * Properties rule in the settings list (amber, like "Long").
 */
export interface ExtraPill {
  kind: "long-form" | "parent" | "children" | "property";
  text: string;
  icon?: IconDefinition;
  /** An icon after the text, and then `endText` (e.g. the page icon in "Long (3 <icon>)"). */
  endIcon?: IconDefinition;
  endText?: string;
  /** Shown on hover. */
  title?: string;
  /** Makes the pill a button. */
  onClick?: () => void;
  disabled?: boolean;
  /** Its accessible name, when the text alone doesn't say enough (e.g. a bare count). */
  label?: string;
  /** Shown as chosen (red): a "Long" pill whose note is the parent new notes go inside. */
  selected?: boolean;
}

/** Lifetime tags notes don't show: Active is the usual state, and Waiting, Archived and Bin rows have their own colour. */
const HIDDEN_ON_NOTES = [LIFETIME_ACTIVE, LIFETIME_WAITING, LIFETIME_ARCHIVED, LIFETIME_BIN];

interface Props {
  tagIds: number[];
  /** A tab's crossed ("not") tags, in the settings list: struck through, among the others in tag order. */
  crossedTagIds?: number[];
  categories: Category[];
  /** Show every Lifetime tag, as tab filters do. Notes only show New. */
  allLifetime?: boolean;
  /** Extra pills after the tags, in their own colours ("Long", a child note's parent, a long note's children). */
  extra?: ExtraPill[];
  /** Tags that aren't shown (e.g. a tag the selected tab filters on alone in its category). */
  hideTagIds?: number[];
  /** Makes the "New" pill a button (the notes list's "reset the New tags"). */
  onNewClick?: () => void;
  newClickDisabled?: boolean;
  /** Your own shared tags show the sharing icons after their names (on notes). */
  showSharing?: boolean;
}

/** Tags shown as small pills, in category order then tag order. Hovering a pill shows its category. */
export function TagPills({
  tagIds,
  crossedTagIds = [],
  categories,
  allLifetime,
  extra = [],
  hideTagIds = [],
  onNewClick,
  newClickDisabled,
  showSharing,
}: Props) {
  const pills = categories.flatMap((category) =>
    category.tags
      .filter(
        (tag) =>
          (tagIds.includes(tag.id) || crossedTagIds.includes(tag.id)) &&
          !hideTagIds.includes(tag.id) &&
          (allLifetime || !HIDDEN_ON_NOTES.includes(tag.id)),
      )
      .map((tag) => ({ tag, category, crossed: crossedTagIds.includes(tag.id) })),
  );
  if (pills.length === 0 && extra.length === 0) return null;
  return (
    <ul className="pills">
      {pills.map(({ tag, category, crossed }) =>
        crossed ? (
          <li key={tag.id} className="crossed" title={`${category.name}: not ${tagLabel(tag)}`}>
            <span className="visually-hidden">not </span>
            {tagLabel(tag)}
          </li>
        ) : tag.id === LIFETIME_NEW && onNewClick ? (
          <li key={tag.id} className="clickable">
            <button type="button" title="Reset the New tags" disabled={newClickDisabled} onClick={onNewClick}>
              {tag.name}
            </button>
          </li>
        ) : (
          <li key={tag.id} title={category.name}>
            {tagLabel(tag)}
            {showSharing && tag.sharedOut && <SharingIcons permission={tag.sharedOut} />}
          </li>
        ),
      )}
      {extra.map((pill, index) => {
        const content = (
          <>
            {pill.icon && <FontAwesomeIcon icon={pill.icon} className="pill-icon" />}
            {pill.text}
            {pill.endIcon && <FontAwesomeIcon icon={pill.endIcon} className="pill-icon end" />}
            {pill.endText}
          </>
        );
        return (
          <li key={`extra-${index}`} className={`special ${pill.kind}${pill.onClick ? " clickable" : ""}${pill.selected ? " selected" : ""}`} title={pill.onClick ? undefined : (pill.title ?? pill.label)}>
            {pill.onClick ? (
              <button
                type="button"
                title={pill.title}
                aria-label={pill.label}
                aria-pressed={pill.selected}
                disabled={pill.disabled}
                onClick={pill.onClick}
              >
                {content}
              </button>
            ) : (
              content
            )}
          </li>
        );
      })}
    </ul>
  );
}
