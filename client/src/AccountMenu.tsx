import { useEffect, useRef, useState } from "react";
import { OFFLINE_HINT } from "./Header";

export interface AccountMenuProps {
  /** The person's initials, shown on the button. */
  initials: string;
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
 * the person's initials, opening a menu with "Settings" and "Teams…". In the header strip, or side by
 * side at the right of the last column's header.
 */
export function AccountMenu({ initials, offline, settingsBlocked, onSettings, onTeams }: AccountMenuProps) {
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
        </div>
      )}
    </div>
  );
}
