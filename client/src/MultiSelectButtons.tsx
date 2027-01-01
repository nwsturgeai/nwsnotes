/* Multi-select's buttons in the notes page's add area: list-check (to start and stop) and Accept. */
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faListCheck } from "@fortawesome/free-solid-svg-icons";
import { useAppStatus } from "./appStatusContext";
import type { useLongPress } from "./longPress";
import { OFFLINE_HINT } from "./notesPageHelpers";

/** Accept: shown (above list-check) once a pill has been clicked. */
export function AcceptBulkButton({ saving, onAccept }: { saving: boolean; onAccept: () => void }) {
  const { offline } = useAppStatus();
  return (
    <button
      type="button"
      className="icon-button primary"
      aria-label="Accept bulk tag updates"
      title={offline ? OFFLINE_HINT : "Accept bulk tag updates"}
      // Bulk updates need the server; the selections wait for the connection.
      disabled={saving || offline}
      onClick={onAccept}
    >
      <FontAwesomeIcon icon={faCheck} />
    </button>
  );
}

/** List-check: inverted while on. `hint`: why it can't be turned on now, if it can't. `hold`: its long press, which selects every note. */
export function MultiSelectButton({
  active,
  saving,
  hint,
  hold,
  onToggle,
}: {
  active: boolean;
  saving: boolean;
  hint: string | undefined;
  hold: ReturnType<typeof useLongPress>;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={active ? "icon-button primary" : hold.held ? "icon-button held" : "icon-button"}
      aria-label={active ? "Stop selecting notes" : "Select notes to change their tags"}
      aria-pressed={active}
      title={active ? "Stop selecting notes (no changes)" : (hint ?? "Select notes to change their tags (hold to select them all)")}
      disabled={saving || (!active && hint !== undefined)}
      {...hold.handlers}
      onClick={(event) => {
        if (!hold.isLongPressClick(event)) onToggle();
      }}
    >
      <FontAwesomeIcon icon={faListCheck} />
    </button>
  );
}
