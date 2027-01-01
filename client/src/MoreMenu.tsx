/* The long editor's "…" menu: Print, Export, a tab alongside, the hierarchy, the due date, and finishing with a Lifetime. */
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faAlarmClock } from "@fortawesome/free-regular-svg-icons";
import {
  faBoxArchive,
  faEllipsis,
  faHourglass,
  faPrint,
  faShareFromSquare,
  faSitemap,
  faTableColumns,
  faUpRightAndDownLeftFromCenter,
} from "@fortawesome/free-solid-svg-icons";
import { useAppStatus } from "./appStatusContext";
import { dueTitle, type Due } from "./DueDateDialog";
import type { useMoreMenu } from "./editorMenu";
import { unlessIgnoredTap } from "./ignoredTap";
import type { LongFormEditorProps } from "./LongFormEditor";
import "./MoreMenu.css";

/** What the menu offers depends on where the editor is: see LongFormEditor's props of the same names. */
export interface MoreMenuProps extends Pick<LongFormEditorProps, "alongside" | "expand" | "hierarchy" | "lifetime" | "pinned"> {
  menu: ReturnType<typeof useMoreMenu>;
  kind: "text" | "image";
  busy: boolean;
  locked: boolean;
  /** The title has been accepted, so there are details to show. */
  titleDone: boolean;
  /** The note has been created: its title has been accepted at least once. */
  created: boolean;
  /** It's a note shared with this person, whose due date is its owner's. */
  shared: boolean;
  /** Something has been written by hand. */
  hasInk: boolean;
  dueDate: Due | undefined;
  onPrint: () => void;
  onExport: () => void;
  onOpenAlongside: () => void;
  onSetDueDate: () => void;
}

export function MoreMenu({
  menu,
  kind,
  busy,
  locked,
  titleDone,
  created,
  shared,
  hasInk,
  dueDate,
  pinned,
  alongside,
  expand,
  hierarchy,
  lifetime,
  onPrint,
  onExport,
  onOpenAlongside,
  onSetDueDate,
}: MoreMenuProps) {
  const { stylusMode } = useAppStatus();
  const menuAction = (action: () => void) => unlessIgnoredTap(stylusMode, action);
  return (
    <div className="lf-more-menu" ref={menu.ref}>
      <button
        ref={menu.button}
        type="button"
        className="icon-button"
        aria-label="More options"
        title="More options"
        aria-haspopup="menu"
        aria-expanded={menu.place !== undefined}
        onClick={menu.toggle}
      >
        <FontAwesomeIcon icon={faEllipsis} />
      </button>
      {menu.place && (
        <div className="tag-dropdown-list lf-more-menu-list" role="menu" aria-label="More options" style={menu.place}>
          {/* Prints the title and details on their own. */}
          <button type="button" role="menuitem" className="tag-option" onClick={menuAction(() => {
            menu.close();
            onPrint();
          })}>
            <span className="lf-more-icon" aria-hidden>
              <FontAwesomeIcon icon={faPrint} />
            </span>
            Print
          </button>
          {kind === "image" && (
            <button
              type="button"
              role="menuitem"
              className="tag-option"
              disabled={busy || !titleDone || !hasInk}
              title={!titleDone ? "Accept the title first" : !hasInk ? "Nothing has been written yet" : undefined}
              onClick={menuAction(() => {
                menu.close();
                onExport();
              })}
            >
              <span className="lf-more-icon" aria-hidden>
                <FontAwesomeIcon icon={faShareFromSquare} />
              </span>
              Export as image
            </button>
          )}
          {/* One-tab mode, wide enough for side by side. */}
          {alongside && (
            <button
              type="button"
              role="menuitem"
              className="tag-option"
              disabled={busy || alongside.hint !== undefined}
              title={alongside.hint}
              onClick={menuAction(() => {
                menu.close();
                onOpenAlongside();
              })}
            >
              <span className="lf-more-icon" aria-hidden>
                <FontAwesomeIcon icon={faTableColumns} />
              </span>
              Open a tab alongside
            </button>
          )}
          {/* Side by side: leave it, with this note open in one tab. */}
          {expand && (
            <button
              type="button"
              role="menuitem"
              className="tag-option"
              disabled={busy || expand.hint !== undefined}
              title={expand.hint}
              onClick={menuAction(() => {
                menu.close();
                expand.onExpand();
              })}
            >
              <span className="lf-more-icon" aria-hidden>
                <FontAwesomeIcon icon={faUpRightAndDownLeftFromCenter} />
              </span>
              Expand this note across all columns
            </button>
          )}
          {/* A temporary tab with the note and everything under it, in hierarchy. */}
          {hierarchy && (
            <button
              type="button"
              role="menuitem"
              className="tag-option"
              disabled={busy || hierarchy.hint !== undefined}
              title={hierarchy.hint}
              onClick={menuAction(() => {
                menu.close();
                hierarchy.onView();
              })}
            >
              <span className="lf-more-icon" aria-hidden>
                <FontAwesomeIcon icon={faSitemap} />
              </span>
              View complete hierarchy
            </button>
          )}
          {/* The same, in a column next to this editor, which stays open. */}
          {hierarchy?.beside && (
            <button
              type="button"
              role="menuitem"
              className="tag-option"
              disabled={busy || hierarchy.hint !== undefined}
              title={hierarchy.hint}
              onClick={menuAction(() => {
                menu.close();
                hierarchy.beside?.onView();
              })}
            >
              <span className="lf-more-icon" aria-hidden>
                <FontAwesomeIcon icon={faSitemap} />
              </span>
              {hierarchy.beside.label}
            </button>
          )}
          {/* Only its owner sets the note's due date. With one set, it's shown under the option. */}
          {!shared && (
            <button
              type="button"
              role="menuitem"
              className="tag-option"
              disabled={busy || locked || !created}
              title={!created ? "Accept the title first" : undefined}
              onClick={menuAction(() => {
                menu.close();
                onSetDueDate();
              })}
            >
              <span className="lf-more-icon" aria-hidden>
                <FontAwesomeIcon icon={faAlarmClock} />
              </span>
              <span className="lf-more-label">
                {dueDate ? "Change due date" : "Set due date"}
                {dueDate && <span className="lf-more-detail">{dueTitle(dueDate)}</span>}
              </span>
            </button>
          )}
          {/* Finished (as Finish does), then the note's Lifetime changes. */}
          {!pinned &&
            lifetime &&
            [
              lifetime.waiting && { change: "Waiting" as const, label: "Set Waiting and Finish", icon: faHourglass },
              lifetime.archive && { change: "Archived" as const, label: "Archive and Finish", icon: faBoxArchive },
            ].map(
              (option) =>
                option && (
                  <button
                    key={option.change}
                    type="button"
                    role="menuitem"
                    className="tag-option"
                    disabled={busy || locked || lifetime.hint !== undefined}
                    title={lifetime.hint}
                    onClick={menuAction(() => {
                      menu.close();
                      lifetime.onChoose(option.change);
                    })}
                  >
                    <span className="lf-more-icon" aria-hidden>
                      <FontAwesomeIcon icon={option.icon} />
                    </span>
                    {option.label}
                  </button>
                ),
            )}
        </div>
      )}
    </div>
  );
}
