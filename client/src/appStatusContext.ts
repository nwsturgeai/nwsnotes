import { createContext, useContext } from "react";
import type { ColumnsChoice } from "./stylusMode";

/** How the app is being used on this device just now: its settings, the connection and the login. */
export interface AppStatus {
  /** In stylus mode, new notes are written on a canvas instead of typed. */
  stylusMode: boolean;
  /** The Columns setting: one column, or as many balanced ones as fit at its width. */
  columns: ColumnsChoice;
  /** The server can't be reached: what needs it (bulk tag updates, note ordering, resetting New...) isn't available. */
  offline: boolean;
  /** Notes with changes still waiting to be sent; they show a clock by their date. */
  pendingIds: ReadonlySet<number>;
  /** The server says nobody is logged in any more: shows the login page. */
  onSessionExpired: () => void;
}

export const AppStatusContext = createContext<AppStatus | undefined>(undefined);

export function useAppStatus(): AppStatus {
  const status = useContext(AppStatusContext);
  if (!status) throw new Error("useAppStatus is only for what's inside AppStatusContext");
  return status;
}
