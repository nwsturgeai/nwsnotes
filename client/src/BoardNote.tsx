/*
 * One note on a whiteboard (Specs/whiteboard.md): a bordered rectangle with its title and tags, in the
 * list's colours and text size. Its ellipsis button, in the top-right corner, has the title's first line
 * wrapping around it (it floats); the later lines can run underneath. Pressing the title and moving picks the
 * note up (see WhiteboardDrag.tsx). The button opens the note's menu: Hide, the buttons it would have in a
 * list, then Send to back and Bring to front. The menu is drawn in the page's body, not in the note: the board's
 * zoom layer is transformed, which would make the menu's fixed position relative to the layer.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCalendar, faEyeSlash } from "@fortawesome/free-regular-svg-icons";
import { faBoxArchive, faEllipsis, faHourglass, faPen, faRotateLeft, faTrashCan, type IconDefinition } from "@fortawesome/free-solid-svg-icons";
import { allows, isLongForm, lifetimeOf, isActiveLifetime, LIFETIME_ARCHIVED, LIFETIME_BIN, LIFETIME_NEW, LIFETIME_WAITING, type Note } from "@nwsnotes/shared";
import { noteBackground, noteHue } from "./colours";
import { FormattedText } from "./FormattedText";
import { HandwrittenTitle } from "./NoteParts";
import type { NoteItemContext, NoteListView } from "./NoteItem";
import { OPEN_ELSEWHERE_HINT } from "./NoteItem";
import { TagPills } from "./TagPills";
import "./BoardNote.css";

/** What a note on the board can do there (as opposed to what it can do anywhere, in `NoteItemContext`). */
export interface BoardNoteActions {
  /** A press on the title: the note may be picked up and moved. */
  pressTitle: (note: Note, event: ReactPointerEvent<HTMLElement>) => void;
  /** Puts the note back on the bench. */
  hide: (note: Note) => void;
  sendToBack: (note: Note) => void;
  bringToFront: (note: Note) => void;
  /** Whether the note is already behind (or in front of) every other note on the board. */
  atBack: (note: Note) => boolean;
  atFront: (note: Note) => boolean;
}

interface MenuItem {
  label: string;
  icon?: IconDefinition;
  disabled?: boolean;
  /** Why it's greyed out, as its tooltip. */
  hint?: string;
  /** One of the list's buttons: using it during an edit saves the edit first, as the list's buttons do. */
  savesEdit?: boolean;
  action: () => void;
}

export function BoardNote({ note, list, ctx, board }: { note: Note; list: NoteListView; ctx: NoteItemContext; board?: BoardNoteActions }) {
  const lifetime = lifetimeOf(note);
  const editing = note.id === ctx.editingNote?.id;
  const coloured = lifetime !== LIFETIME_BIN && noteHue(note, ctx.categories) !== undefined;
  const hue = coloured && !editing ? noteHue(note, ctx.categories) : undefined;
  const classes = [
    "board-note",
    editing && "editing",
    hue !== undefined && "tinted",
    !coloured && lifetime === LIFETIME_WAITING && "waiting",
    !coloured && lifetime === LIFETIME_ARCHIVED && "archived",
    lifetime === LIFETIME_BIN && "binned",
  ].filter(Boolean);
  const canEdit = !note.shared || allows(note.shared.permission, "edit");
  const canBin = !note.shared || allows(note.shared.permission, "delete");

  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ top: number; right: number }>();

  // Closes on a press elsewhere, Escape, a resize, or the board (or page) scrolling under it.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(undefined);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);

  function toggleMenu() {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (menu || !rect) setMenu(undefined);
    else setMenu({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
  }

  /** The note's list buttons, as menu items, greyed out (with the same hints) when they would be. */
  function listItems(): MenuItem[] {
    if (!canEdit) return [];
    const openElsewhere = ctx.openNoteIds.has(note.id);
    const busy = ctx.blocked || ctx.busyNoteId !== undefined || ctx.bulk !== undefined || openElsewhere;
    const hint = ctx.blocked ? "Finish or cancel the current edit first" : openElsewhere ? OPEN_ELSEWHERE_HINT : undefined;
    const items: MenuItem[] = [
      {
        label: editing ? "Editing this note" : "Edit note",
        icon: faPen,
        disabled: busy || ctx.saving || editing,
        hint,
        action: () => (isLongForm(note) ? ctx.openLongForm(note, {}) : ctx.startEdit(note)),
      },
      lifetime === LIFETIME_NEW || isActiveLifetime(lifetime)
        ? { label: "Waiting", icon: faHourglass, disabled: busy, hint, action: () => void ctx.changeLifetime(note, "Waiting") }
        : { label: "Reinstate", icon: faRotateLeft, disabled: busy, hint, action: () => void ctx.changeLifetime(note, "Active") },
    ];
    if (lifetime === LIFETIME_ARCHIVED) {
      if (canBin) items.push({ label: "Move to bin", icon: faTrashCan, disabled: busy, hint, action: () => void ctx.changeLifetime(note, "Bin") });
    } else if (lifetime !== LIFETIME_BIN) {
      items.push({ label: "Archive", icon: faBoxArchive, disabled: busy, hint, action: () => void ctx.changeLifetime(note, "Archived") });
    }
    // Only a note's owner can set its due date, as in the list.
    if (!note.shared) {
      items.push({
        label: note.dueDateTime ? "Change due date" : "Set due date",
        icon: faCalendar,
        disabled: editing ? ctx.saving : busy,
        hint,
        action: () => (editing ? ctx.chooseEditingDueDate() : ctx.chooseDueDate(note)),
      });
    }
    return items.map((item) => ({ ...item, savesEdit: true }));
  }

  const groups: MenuItem[][] = board
    ? [
        [{ label: "Hide", icon: faEyeSlash, action: () => board.hide(note) }],
        listItems(),
        [
          { label: "Send to back", disabled: board.atBack(note), hint: board.atBack(note) ? "Already behind the other notes" : undefined, action: () => board.sendToBack(note) },
          { label: "Bring to front", disabled: board.atFront(note), hint: board.atFront(note) ? "Already in front of the other notes" : undefined, action: () => board.bringToFront(note) },
        ],
      ].filter((group) => group.length > 0)
    : [];

  return (
    <div className={classes.join(" ")} style={hue !== undefined ? { background: noteBackground(note, hue) } : undefined}>
      <button
        ref={buttonRef}
        type="button"
        className="note-button board-note-menu"
        aria-label="Note actions"
        title="Note actions"
        aria-haspopup="menu"
        aria-expanded={menu !== undefined}
        disabled={!board}
        onClick={toggleMenu}
      >
        <FontAwesomeIcon icon={faEllipsis} />
      </button>
      {menu &&
        createPortal(
          <div className="tag-dropdown-list board-note-menu-list" role="menu" aria-label="Note actions" style={menu} ref={menuRef}>
            {groups.map((group, index) => (
              <div key={index} className="board-note-menu-group" role="group">
                {group.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    className="tag-option"
                    disabled={item.disabled}
                    title={item.disabled ? item.hint : undefined}
                    data-saves-edit={item.savesEdit || undefined}
                    onClick={() => {
                      setMenu(undefined);
                      item.action();
                    }}
                  >
                    <span className="board-note-menu-icon" aria-hidden>
                      {item.icon && <FontAwesomeIcon icon={item.icon} />}
                    </span>
                    {item.label}
                  </button>
                ))}
              </div>
            ))}
          </div>,
          document.body,
        )}
      {/* The title: pressing it and moving picks the note up. Links in it still work with a click or a tap. */}
      <div className="board-note-title" onPointerDown={board ? (event) => board.pressTitle(note, event) : undefined}>
        {note.titleImage !== undefined ? <HandwrittenTitle image={note.titleImage} /> : <FormattedText text={note.titleText ?? ""} links />}
      </div>
      <TagPills
        tagIds={note.tagIds}
        categories={ctx.categories}
        extra={ctx.pillsFor(note, list)}
        hideTagIds={list.hideTagIds}
        showSharing
        onNewClick={ctx.offline || !canEdit ? undefined : ctx.confirmResetNew}
        newClickDisabled={ctx.resettingNew}
      />
    </div>
  );
}
