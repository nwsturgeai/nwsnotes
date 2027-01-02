/*
 * The notes page's notices: a short message over the bottom of the list, which disappears by itself. A sticky
 * notice (something lost, say) stays until it's closed, above any others that come and go meanwhile.
 */
import { useCallback, useEffect, useState } from "react";
import "./useNotice.css";

const NOTICE_MS = 4000;
/** How long a notice with a button (such as Undo) stays. */
const ACTION_NOTICE_MS = 8000;

export interface Notice {
  text: string;
  error?: boolean;
  action?: { label: string; run: () => void };
  /** Stays until closed (with its × button), rather than disappearing by itself. */
  sticky?: boolean;
}

export type SetNotice = (notice: Notice | undefined) => void;

export interface Notices {
  notice: Notice | undefined;
  /** The sticky notice showing, if any. */
  sticky: Notice | undefined;
  /** Shows a notice (a sticky one beside any other), or takes away the one that isn't sticky (undefined). */
  setNotice: SetNotice;
  closeSticky: () => void;
}

export function useNotice(): Notices {
  const [notice, setTransient] = useState<Notice>();
  const [sticky, setSticky] = useState<Notice>();
  // Notices disappear by themselves.
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setTransient(undefined), notice.action ? ACTION_NOTICE_MS : NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);
  // The same functions every time, as effects depend on them.
  const setNotice = useCallback<SetNotice>((next) => (next?.sticky ? setSticky(next) : setTransient(next)), []);
  const closeSticky = useCallback(() => setSticky(undefined), []);
  return { notice, sticky, setNotice, closeSticky };
}

/** The notices showing: the sticky one above the other. */
export function NoticeToasts({ notices }: { notices: Notices }) {
  const { notice, sticky, setNotice, closeSticky } = notices;
  if (!notice && !sticky) return null;
  return (
    <div className="toasts">
      {sticky && <NoticeToast notice={sticky} onClose={closeSticky} />}
      {notice && <NoticeToast notice={notice} onClose={() => setNotice(undefined)} />}
    </div>
  );
}

/** A notice, with its button if it has one (using it closes the notice), and × if it's sticky. */
function NoticeToast({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  return (
    <div className={["toast", notice.error && "error", notice.sticky && "sticky"].filter(Boolean).join(" ")} role={notice.sticky ? "alert" : "status"}>
      {notice.text}
      {notice.action && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            const { run } = notice.action!;
            onClose();
            run();
          }}
        >
          {notice.action.label}
        </button>
      )}
      {notice.sticky && (
        <button type="button" className="toast-close" aria-label="Close" title="Close" onClick={onClose}>
          ×
        </button>
      )}
    </div>
  );
}
