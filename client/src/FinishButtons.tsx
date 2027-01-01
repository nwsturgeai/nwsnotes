/* The long editor's buttons at the right of its bottom row: the parent of new notes, Cancel, the padlock, "…" and Finish. */
import type { MouseEvent, ReactNode } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faBullseye, faCircleCheck, faLock, faLockOpen, faSpinner, faX } from "@fortawesome/free-solid-svg-icons";
import { useAppStatus } from "./appStatusContext";
import { unlessIgnoredTap } from "./ignoredTap";
import type { LongFormEditorProps } from "./LongFormEditor";
import { readOnlyText } from "./LongFormStatus";
import type { WindowLock } from "./useWindowLock";
import "./FinishButtons.css";

export function FinishButtons({
  parentButton,
  pinned,
  noteId,
  isNew,
  busy,
  changed,
  lock,
  padlock,
  moreMenu,
  onCancel,
  onFinish,
}: Pick<LongFormEditorProps, "parentButton" | "pinned"> & {
  noteId: number | undefined;
  /** Only a note created in this editor can be cancelled (deleted). */
  isNew: boolean;
  busy: boolean;
  /** Something has changed since the editor opened. */
  changed: boolean;
  lock: WindowLock;
  padlock: ReactNode;
  moreMenu: ReactNode;
  onCancel: (event: MouseEvent) => void;
  onFinish: (event: MouseEvent) => void;
}) {
  const { stylusMode, offline } = useAppStatus();
  const { locked } = lock;
  return (
    <div className="lf-finish-end">
      {/* Side by side: whether new regular notes go inside this note. */}
      {parentButton && (
        <button
          type="button"
          className={parentButton.selected ? "icon-button lf-parent-button selected" : "icon-button lf-parent-button"}
          aria-label="New notes go inside this note"
          aria-pressed={parentButton.selected}
          title={parentButton.hint ?? (parentButton.selected ? "New notes go inside this note: tap to stop" : "Put new notes inside this note")}
          disabled={busy || parentButton.hint !== undefined}
          onClick={unlessIgnoredTap(stylusMode, () => parentButton.onToggle())}
        >
          {parentButton.selected ? <BullseyeArrowIcon /> : <FontAwesomeIcon icon={faBullseye} />}
        </button>
      )}
      {isNew && (
        <button
          type="button"
          className="icon-button"
          aria-label="Cancel"
          // A note already on the server (positive id) can't be deleted offline.
          disabled={busy || locked || (offline && noteId !== undefined && noteId > 0)}
          title={locked ? (lock.holderName ? `${lock.holderName} is editing this note` : "Being edited in another window") : offline && noteId !== undefined && noteId > 0 ? "Not available offline" : "Cancel"}
          onClick={onCancel}
        >
          <FontAwesomeIcon icon={faX} />
        </button>
      )}
      {padlock}
      {moreMenu}
      {!pinned && (
        <button
          type="button"
          // An outline button until something has changed since the editor opened, then solid green.
          className={changed ? "icon-button primary" : "icon-button"}
          aria-label="Finish"
          disabled={busy}
          title={stylusMode ? "Finish" : "Finish (Ctrl+Enter)"}
          onClick={onFinish}
        >
          <FontAwesomeIcon icon={faCircleCheck} />
        </button>
      )}
    </div>
  );
}

/**
 * The padlock: for typed details in stylus mode, closed until it's tapped, so a stray tap doesn't bring up
 * the keyboard. It's also the lock between windows: closed when another window is editing the note (tap to
 * edit here; a spinner while this window waits for that one), and open as a sign when this window is
 * editing a note that another window has open too.
 */
export function Padlock({
  lock,
  typing,
  detailsLocked,
  setDetailsLocked,
}: {
  lock: WindowLock;
  /** Typed details in stylus mode, which the padlock locks. */
  typing: boolean;
  detailsLocked: boolean;
  setDetailsLocked: (locked: boolean) => void;
}) {
  if (lock.readOnly) {
    return (
      <button
        type="button"
        className="icon-button lf-padlock lf-padlock-sign"
        aria-label="Read only"
        aria-disabled
        title={readOnlyText(lock.readOnly)}
        tabIndex={-1}
      >
        <FontAwesomeIcon icon={faLock} />
      </button>
    );
  }
  if (lock.locked) {
    return (
      <button
        type="button"
        className="icon-button lf-padlock"
        aria-label="Edit the note here"
        title={
          !lock.connected
            ? "Can't reach the server, so this window can't take over"
            : lock.status === "taking"
              ? `Waiting for ${lock.holderName ?? "the other window"} to save… tap to take over now`
              : `${lock.holderName ? `${lock.holderName} is editing this note` : "Being edited in another window"}: tap to edit here`
        }
        disabled={!lock.connected}
        onClick={lock.take}
      >
        <FontAwesomeIcon icon={lock.status === "taking" ? faSpinner : faLock} spin={lock.status === "taking"} />
      </button>
    );
  }
  if (typing) {
    return (
      <button
        type="button"
        className="icon-button lf-padlock"
        aria-label="Unlock the details for typing"
        aria-pressed={!detailsLocked}
        title={`${detailsLocked ? "Locked: tap to type in the details" : "Unlocked: tap to lock the details"}${lock.othersOpen ? " (also open in another window)" : ""}`}
        onClick={() => setDetailsLocked(!detailsLocked)}
      >
        <FontAwesomeIcon icon={detailsLocked ? faLock : faLockOpen} />
      </button>
    );
  }
  if (!lock.othersOpen) return null;
  return (
    <button
      type="button"
      className="icon-button lf-padlock lf-padlock-sign"
      aria-label="Also open in another window"
      aria-disabled
      title="Also open in another window: you're editing it here"
      tabIndex={-1}
    >
      <FontAwesomeIcon icon={faLockOpen} />
    </button>
  );
}

/**
 * Font Awesome Pro's fa-bullseye-arrow (the free icons don't have it): the free bullseye with an arrow
 * stuck in its middle, flying off to the top right. Sized like a Font Awesome icon. The arrow has a halo
 * in the button's colour, so it shows against the rings.
 */
function BullseyeArrowIcon() {
  return (
    <svg className="svg-inline--fa" viewBox="0 0 512 512" aria-hidden focusable="false">
      <path fill="currentColor" d={faBullseye.icon[4] as string} />
      <g strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path className="lf-arrow-halo" d="M256 256L452 60M452 60H370M452 60V142" strokeWidth={92} />
        <path stroke="currentColor" d="M256 256L452 60M452 60H370M452 60V142" strokeWidth={40} />
      </g>
    </svg>
  );
}
