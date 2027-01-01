import { useEffect, useRef, useState } from "react";
import { TabLabel, type TabEntry } from "./Header";
import "./AlongsideDialog.css";

/** A tab the "Open tab alongside" dialog lists, and why it can't be chosen, if it can't. */
export interface AlongsideChoice {
  entry: TabEntry;
  /** The open note's own pseudo-tab: it can't be open in two places at once. */
  disabled?: string;
}

/**
 * Which tab to start with: `current` (the tab the editor was opened on), or, if that one can't be chosen
 * (the open note's own pseudo-tab), the one before it, else the one after it.
 */
export function initialAlongside(choices: AlongsideChoice[], current: number | undefined): number | undefined {
  const at = Math.max(
    0,
    choices.findIndex((choice) => choice.entry.id === current),
  );
  if (!choices[at]?.disabled) return choices[at]?.entry.id;
  for (let index = at - 1; index >= 0; index--) if (!choices[index]!.disabled) return choices[index]!.entry.id;
  for (let index = at + 1; index < choices.length; index++) if (!choices[index]!.disabled) return choices[index]!.entry.id;
  return undefined;
}

/**
 * "Open tab alongside" (see Specs/long-form.md): a list of every tab to choose one from, starting on
 * `initial`, with "Open tab alongside" and Cancel. Enter or a double-click opens the chosen tab; Escape cancels.
 */
export function AlongsideDialog({
  choices,
  initial,
  onOpen,
  onCancel,
}: {
  choices: AlongsideChoice[];
  initial: number | undefined;
  onOpen: (tabId: number | undefined) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState(initial);
  const canOpen = choices.some((choice) => choice.entry.id === chosen && !choice.disabled);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    // The chosen tab in view, in a long list.
    dialog?.querySelector("input:checked")?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <dialog
      ref={ref}
      className="confirm-dialog alongside-dialog"
      aria-label="Open a tab alongside"
      // Escape (or the browser's own close) counts as Cancel.
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (canOpen) onOpen(chosen);
        }}
      >
        <p>Which tab should open alongside this note?</p>
        <ul className="pin-note-list alongside-list" role="radiogroup" aria-label="Tab">
          {choices.map((choice) => (
            <li key={choice.entry.id ?? "all"}>
              <label
                className={choice.disabled ? "disabled" : undefined}
                title={choice.disabled}
                onDoubleClick={() => {
                  if (!choice.disabled) onOpen(choice.entry.id);
                }}
              >
                <input
                  type="radio"
                  name="alongside-tab"
                  checked={chosen === choice.entry.id}
                  disabled={choice.disabled !== undefined}
                  onChange={() => setChosen(choice.entry.id)}
                />
                <TabLabel tab={choice.entry} />
              </label>
            </li>
          ))}
        </ul>
        <div className="form-buttons">
          <button type="submit" className="button primary" disabled={!canOpen} autoFocus>
            Open tab alongside
          </button>
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
