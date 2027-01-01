/* The long editor's title row: the title box, and the buttons to edit, clear and accept it. */
import type { ReactNode, RefObject } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faDeleteLeft, faPen } from "@fortawesome/free-solid-svg-icons";
import { TITLE_MAX_LENGTH } from "@nwsnotes/shared";
import "./LongFormTitle.css";

export function LongFormTitle({
  titleRef,
  title,
  setTitle,
  titleLocked,
  disabled,
  onAccept,
  onEdit,
  children,
}: {
  titleRef: RefObject<HTMLInputElement | null>;
  title: string;
  setTitle: (title: string) => void;
  /** The title has been accepted, and isn't being edited. */
  titleLocked: boolean;
  disabled: boolean;
  onAccept: () => void;
  onEdit: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="lf-title-row">
      <input
        ref={titleRef}
        type="text"
        aria-label="Long note title"
        placeholder="Title"
        value={title}
        maxLength={TITLE_MAX_LENGTH}
        autoComplete="off"
        autoFocus={!titleLocked}
        // Read-only rather than disabled while locked, so a click on it can start editing the title.
        readOnly={titleLocked}
        title={titleLocked ? "Click to edit the title" : undefined}
        disabled={disabled}
        onClick={() => {
          if (titleLocked) onEdit();
        }}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !titleLocked) onAccept();
        }}
      />
      {titleLocked ? (
        <button
          type="button"
          className="icon-button"
          aria-label="Edit title"
          title="Edit title"
          disabled={disabled}
          onClick={() => onEdit()}
        >
          <FontAwesomeIcon icon={faPen} />
        </button>
      ) : (
        <>
          {/* Empties the title box (nothing is saved until the title is accepted). */}
          <button
            type="button"
            className="icon-button"
            aria-label="Clear title"
            title="Clear title"
            disabled={disabled || title === ""}
            onClick={() => {
              setTitle("");
              titleRef.current?.focus();
            }}
          >
            <FontAwesomeIcon icon={faDeleteLeft} />
          </button>
          <button
            type="button"
            className="icon-button primary"
            aria-label="Accept title"
            title="Accept title"
            disabled={disabled}
            onClick={() => onAccept()}
          >
            <FontAwesomeIcon icon={faCheck} />
          </button>
        </>
      )}
      {/* Print is in the "…" menu, by Finish. */}
      {children}
    </div>
  );
}
