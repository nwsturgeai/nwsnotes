import type { ReactNode } from "react";
import "./SaveBar.css";

/**
 * The panel with a settings form's buttons (Save, Cancel…), which stays at the bottom of the screen while the page
 * scrolls. What went wrong is shown in it too, so that it's in sight wherever the page is scrolled to. It goes last
 * in the page's form.
 */
export function SaveBar({ error, children }: { error: string | undefined; children: ReactNode }) {
  return (
    <div className="save-bar">
      {error && (
        <p className="save-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-buttons">{children}</div>
    </div>
  );
}
