/* The add area's buttons while notes are selected in edit-order mode: Accept and Cancel. */
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faX } from "@fortawesome/free-solid-svg-icons";
import { useAppStatus } from "./appStatusContext";
import { OFFLINE_HINT } from "./notesPageHelpers";

/** Accept: shown (above Cancel) once a pill has been clicked. */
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

/** Cancel: unselects every note and discards the pills clicked, back to adding notes (still in edit-order mode). */
export function CancelBulkButton({ saving, onCancel }: { saving: boolean; onCancel: () => void }) {
  return (
    <button
      type="button"
      className="icon-button"
      aria-label="Unselect the notes"
      title="Unselect the notes (no changes)"
      disabled={saving}
      onClick={onCancel}
    >
      <FontAwesomeIcon icon={faX} />
    </button>
  );
}
