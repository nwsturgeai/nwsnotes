import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowDown, faArrowUp, faTrashCan } from "@fortawesome/free-solid-svg-icons";
import {
  LIFETIME_STATES_MAX,
  lifetimeOf,
  lifetimeStatesOf,
  NAME_MAX_LENGTH,
  validateLifetimeStates,
  type Category,
  type LifetimeStatesRequest,
  type Note,
} from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { hueColour } from "./colours";
import { ConfirmDialog } from "./ConfirmDialog";
import { HuePicker } from "./HuePicker";

interface Props {
  categories: Category[];
  /** All notes, to say how many a deleted state's notes are. */
  notes: Note[];
  onSaved: (lifetime: Category) => void;
  /** Returns to the settings page (after saving or cancelling). */
  onClose: () => void;
  onSessionExpired: () => void;
}

/** One state's row. `id` is set for states that are already saved. */
interface StateRow {
  key: number;
  id?: number;
  name: string;
  hue?: number;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * The Lifetime category's page (Personal notebooks only): its custom Active states, which behave exactly like
 * Active (see Specs/lifetime.md, "Custom Active states"). The built-in Lifetime tags can't change.
 */
export function LifetimeStatesPage({ categories, notes, onSaved, onClose, onSessionExpired }: Props) {
  // The form starts from the saved states and isn't changed by live updates while open.
  const [saved] = useState(() => lifetimeStatesOf(categories));
  const nextKey = useRef(0);
  const [rows, setRows] = useState<StateRow[]>(() =>
    saved.map((state) => ({ key: nextKey.current++, id: state.id, name: state.name, ...(state.hue !== undefined && { hue: state.hue }) })),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState<{ message: string; request: LifetimeStatesRequest }>();
  const [pickingHueFor, setPickingHueFor] = useState<StateRow>();
  const focusKey = useRef<number>(undefined);
  const full = rows.length >= LIFETIME_STATES_MAX;

  function addRow() {
    if (full) return;
    const row = { key: nextKey.current++, name: "" };
    focusKey.current = row.key;
    setRows((current) => [...current, row]);
  }

  function moveRow(key: number, by: -1 | 1) {
    setRows((current) => {
      const from = current.findIndex((row) => row.key === key);
      const moving = current[from];
      const other = current[from + by];
      if (!moving || !other) return current;
      const next = [...current];
      next[from] = other;
      next[from + by] = moving;
      return next;
    });
  }

  function onNameKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Enter in a name box adds another state rather than saving.
    if (event.key === "Enter") {
      event.preventDefault();
      addRow();
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    // A new row left empty is ignored.
    const request: LifetimeStatesRequest = {
      states: rows
        .filter((row) => row.id !== undefined || row.name.trim() !== "")
        .map((row) => ({ ...(row.id !== undefined && { id: row.id }), name: row.name, ...(row.hue !== undefined && { hue: row.hue }) })),
    };
    const check = validateLifetimeStates(request, saved);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    // Deleting a state makes its notes Active, so say so first.
    const deleted = saved.filter((state) => !check.value.some((kept) => kept.id === state.id));
    const affected = notes.filter((note) => !note.shared && deleted.some((state) => state.id === lifetimeOf(note))).length;
    if (affected > 0) {
      const names = deleted.map((state) => `"${state.name}"`).join(", ");
      setConfirming({
        message: `Delete ${deleted.length === 1 ? "the state" : "the states"} ${names}? ${plural(affected, "note")} with ${deleted.length === 1 ? "it" : "them"} will become Active.`,
        request,
      });
      return;
    }
    void send(request);
  }

  async function send(request: LifetimeStatesRequest) {
    setConfirming(undefined);
    setSaving(true);
    setError(undefined);
    try {
      onSaved(await api.setLifetimeStates(request));
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setError(`The states weren't saved: ${err instanceof Error ? err.message : String(err)}`);
      setSaving(false);
    }
  }

  return (
    <main className="settings-page">
      <h1>Lifetime</h1>
      <form className="category-form" onSubmit={submit}>
        <p className="hint">
          The built-in Lifetime tags (New, Active, Waiting, Archived and Bin) can't be changed. You can add up to {LIFETIME_STATES_MAX} custom Active
          states of your own: a note in one behaves exactly as if it were Active, and shows the state as a pill. Notes only get one when you edit
          them (one at a time, or several with multi-select). Reinstate makes a note plain Active again.
        </p>
        <fieldset>
          <legend>Custom Active states</legend>
          {rows.length === 0 && <p className="hint">You have no custom Active states yet.</p>}
          <div className="tag-rows">
            {rows.map((row, index) => (
              <div key={row.key} className="tag-row">
                {/* The state's colour: tapping opens the hue picker. Saved with the states. */}
                <button
                  type="button"
                  className={row.hue === undefined ? "hue-box none" : "hue-box"}
                  style={row.hue === undefined ? undefined : { background: hueColour(row.hue, "swatch") }}
                  aria-label={`Colour of ${row.name || `state ${index + 1}`}: ${row.hue === undefined ? "none" : `hue ${row.hue}°`}`}
                  title={row.hue === undefined ? "Choose a colour" : `Colour: hue ${row.hue}°`}
                  disabled={saving}
                  onClick={() => setPickingHueFor(row)}
                />
                <div className="tag-name">
                  <input
                    type="text"
                    aria-label={`State ${index + 1}`}
                    value={row.name}
                    maxLength={NAME_MAX_LENGTH}
                    autoComplete="off"
                    placeholder={row.id === undefined ? "New state" : undefined}
                    disabled={saving}
                    ref={(input) => {
                      if (input && focusKey.current === row.key) {
                        focusKey.current = undefined;
                        input.focus();
                      }
                    }}
                    onChange={(event) => setRows((current) => current.map((r) => (r.key === row.key ? { ...r, name: event.target.value } : r)))}
                    onKeyDown={onNameKeyDown}
                  />
                </div>
                <button
                  type="button"
                  className="note-button"
                  aria-label={`Move up ${row.name || `state ${index + 1}`}`}
                  title="Move up"
                  disabled={saving || index === 0}
                  onClick={() => moveRow(row.key, -1)}
                >
                  <FontAwesomeIcon icon={faArrowUp} />
                </button>
                <button
                  type="button"
                  className="note-button"
                  aria-label={`Move down ${row.name || `state ${index + 1}`}`}
                  title="Move down"
                  disabled={saving || index === rows.length - 1}
                  onClick={() => moveRow(row.key, 1)}
                >
                  <FontAwesomeIcon icon={faArrowDown} />
                </button>
                <button
                  type="button"
                  className="note-button"
                  aria-label={`Delete state ${row.name || index + 1}`}
                  title="Delete state"
                  disabled={saving}
                  onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}
                >
                  <FontAwesomeIcon icon={faTrashCan} />
                </button>
              </div>
            ))}
          </div>
          {full ? (
            <p className="hint">You can have at most {LIFETIME_STATES_MAX} custom Active states.</p>
          ) : (
            <button type="button" className="button" disabled={saving} onClick={addRow}>
              Add state
            </button>
          )}
        </fieldset>

        {error && (
          <p className="save-error" role="alert">
            {error}
          </p>
        )}

        <div className="form-buttons">
          <button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </button>
          <button type="button" className="button" disabled={saving} onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
      {pickingHueFor && (
        <HuePicker
          tagName={pickingHueFor.name || "New state"}
          hue={pickingHueFor.hue}
          onSet={(hue) => {
            setRows((current) => current.map((row) => (row.key === pickingHueFor.key ? { ...row, hue } : row)));
            setPickingHueFor(undefined);
          }}
          onCancel={() => setPickingHueFor(undefined)}
        />
      )}
      {confirming && (
        <ConfirmDialog
          message={confirming.message}
          details={<p className="confirm-note">This can be undone from Settings → History.</p>}
          confirmLabel="Delete and save"
          onConfirm={() => void send(confirming.request)}
          onCancel={() => setConfirming(undefined)}
        />
      )}
    </main>
  );
}
