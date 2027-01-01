/* The notes page's notices: a short message over the bottom of the list, which disappears by itself. */
import { useEffect, useState } from "react";
import "./useNotice.css";

const NOTICE_MS = 4000;
/** How long a notice with a button (such as Undo) stays. */
const ACTION_NOTICE_MS = 8000;

export interface Notice {
  text: string;
  error?: boolean;
  action?: { label: string; run: () => void };
}

export type SetNotice = (notice: Notice | undefined) => void;

export function useNotice(): { notice: Notice | undefined; setNotice: SetNotice } {
  const [notice, setNotice] = useState<Notice>();
  // Notices disappear by themselves.
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), notice.action ? ACTION_NOTICE_MS : NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);
  return { notice, setNotice };
}

/** The notice, with its button if it has one (using it closes the notice). */
export function NoticeToast({ notice, setNotice }: { notice: Notice; setNotice: SetNotice }) {
  return (
    <div className={notice.error ? "toast error" : "toast"} role="status">
      {notice.text}
      {notice.action && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            const { run } = notice.action!;
            setNotice(undefined);
            run();
          }}
        >
          {notice.action.label}
        </button>
      )}
    </div>
  );
}
