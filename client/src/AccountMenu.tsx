import { useEffect, useRef, useState } from "react";
import { OFFLINE_HINT } from "./Header";
import "./AccountMenu.css";

export interface AccountMenuProps {
  /** The initials of the account shown (the person's, or the team's), on the button. */
  initials: string;
  /** The teams the person is in, alphabetically (see Specs/teams.md). */
  teams: readonly { id: number; displayName: string }[];
  /** The team whose notes are shown, if it's a team's. */
  team?: number;
  /** Shows a team's notes (its id), or the person's own (undefined). Blocked when Settings is. */
  onSwitch: (team: number | undefined) => void;
  /** Offline: the button can't be used (nothing in its menu works offline). */
  offline: boolean;
  /** Why Settings can't be opened just now, if it can't (a note being edited that can't be saved yet). */
  settingsBlocked?: string;
  onSettings: () => void;
  /** Opens the Teams page (see Specs/teams.md). Blocked when Settings is. */
  onTeams: () => void;
}

/**
 * The account button at the top right of the notes page (see Specs/users.md): a rounded rectangle with
 * the initials of the account shown, opening a menu with "Personal" (in a team), "Settings" and "Teams…",
 * then the person's teams, to switch to (see Specs/teams.md). In the header strip, or side by side at the
 * right of the last column's header.
 */
export function AccountMenu({ initials, teams, team, onSwitch, offline, settingsBlocked, onSettings, onTeams }: AccountMenuProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  /** Where the open menu sits, on the window (below the button, lined up with its right edge). */
  const [position, setPosition] = useState<{ top: number; right: number }>();

  // Closed by a press outside it, Escape, a resize, or going offline.
  useEffect(() => {
    if (!position) return;
    if (offline) {
      setPosition(undefined);
      return;
    }
    const close = () => setPosition(undefined);
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      close();
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", close);
    };
  }, [position, offline]);

  return (
    // Its clicks aren't also a click on a side-by-side column's header (which would make that column Active).
    <div className="account-menu" ref={rootRef} onClick={(event) => event.stopPropagation()}>
      <button
        ref={buttonRef}
        type="button"
        className={offline ? "account-button blocked" : "account-button"}
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={position !== undefined}
        aria-disabled={offline || undefined}
        title={offline ? OFFLINE_HINT : "Account menu"}
        onClick={() => {
          if (offline) return;
          const rect = buttonRef.current?.getBoundingClientRect();
          setPosition(position || !rect ? undefined : { top: rect.bottom + 4, right: Math.max(4, window.innerWidth - rect.right) });
        }}
      >
        <span className="account-initials">{initials}</span>
      </button>
      {position && (
        <div className="tag-dropdown-list account-menu-list" role="menu" aria-label="Account menu" style={{ top: position.top, right: position.right }}>
          {team !== undefined && (
            <button
              type="button"
              role="menuitem"
              className="tag-option"
              // Like Settings, it saves an edit that can be saved first.
              data-saves-edit
              aria-disabled={settingsBlocked !== undefined || undefined}
              title={settingsBlocked}
              onClick={() => {
                if (settingsBlocked !== undefined) return;
                setPosition(undefined);
                onSwitch(undefined);
              }}
            >
              Personal
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="tag-option"
            // During an edit that can be saved, choosing Settings saves it first (see NotesPage's `data-saves-edit`).
            data-saves-edit
            aria-disabled={settingsBlocked !== undefined || undefined}
            title={settingsBlocked}
            onClick={() => {
              if (settingsBlocked !== undefined) return;
              setPosition(undefined);
              onSettings();
            }}
          >
            Settings
          </button>
          <button
            type="button"
            role="menuitem"
            className="tag-option"
            // Like Settings, it saves an edit that can be saved first.
            data-saves-edit
            aria-disabled={settingsBlocked !== undefined || undefined}
            title={settingsBlocked}
            onClick={() => {
              if (settingsBlocked !== undefined) return;
              setPosition(undefined);
              onTeams();
            }}
          >
            Teams…
          </button>
          {teams.length > 0 && <div className="account-menu-divider" role="separator" />}
          {teams.map((other) => (
            <button
              key={other.id}
              type="button"
              role="menuitemradio"
              aria-checked={other.id === team}
              className="tag-option account-menu-team"
              data-saves-edit
              aria-disabled={settingsBlocked !== undefined || undefined}
              title={settingsBlocked}
              onClick={() => {
                if (settingsBlocked !== undefined) return;
                setPosition(undefined);
                if (other.id !== team) onSwitch(other.id);
              }}
            >
              {/* The team shown is ticked. */}
              <span className="account-menu-tick" aria-hidden="true">
                {other.id === team ? "✓" : ""}
              </span>
              {other.displayName}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
