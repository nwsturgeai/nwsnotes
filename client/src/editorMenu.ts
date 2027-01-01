/* The menus that open above the long editor's bottom-row buttons. */
import { useEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { useAppStatus } from "./appStatusContext";
import { ignoredTap } from "./ignoredTap";

/** A menu opened by a button in the editor's bottom row. */
export interface EditorMenu {
  /** Where the open menu sits on the window (above its button), if it's open. */
  place: { bottom: number; left: number } | undefined;
  /** Around the button and its menu: a click outside it closes the menu. */
  ref: RefObject<HTMLDivElement | null>;
  button: RefObject<HTMLButtonElement | null>;
  toggle: (event: MouseEvent) => void;
  close: () => void;
}

/** A menu above its button, lined up with its left edge. In stylus mode, finger taps on the button are ignored. */
export function useEditorMenu(): EditorMenu {
  const { stylusMode } = useAppStatus();
  const [place, setPlace] = useState<{ bottom: number; left: number }>();
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => setPlace(undefined);

  function toggle(event: MouseEvent) {
    if (ignoredTap(stylusMode, event)) return;
    const rect = button.current?.getBoundingClientRect();
    if (place || !rect) setPlace(undefined);
    else setPlace({ bottom: window.innerHeight - rect.top + 4, left: rect.left });
  }

  useCloseOnOutside(place !== undefined, ref, close);

  return { place, ref, button, toggle, close };
}

/** The "…" menu: above its button, lined up with its right edge. In stylus mode, finger taps on the button are ignored. */
export function useMoreMenu() {
  const { stylusMode } = useAppStatus();
  /** Its place on the window, and `--menu-room`: the width from the editor's left edge to the button's right (px). */
  const [place, setPlace] = useState<{ bottom: number; right: number; "--menu-room": string }>();
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => setPlace(undefined);

  function toggle(event: MouseEvent) {
    if (ignoredTap(stylusMode, event)) return;
    const rect = button.current?.getBoundingClientRect();
    if (place || !rect) setPlace(undefined);
    else {
      // In a narrow column the menu is no wider than the editor (and never past the window's left edge), so its text wraps.
      const editorLeft = Math.max(0, button.current?.closest(".lf-finish")?.getBoundingClientRect().left ?? 0);
      setPlace({ bottom: window.innerHeight - rect.top + 4, right: window.innerWidth - rect.right, "--menu-room": `${rect.right - editorLeft}px` });
    }
  }

  useCloseOnOutside(place !== undefined, ref, close);

  return { place, ref, button, toggle, close };
}

/** While a menu is open, it closes on a click outside `ref`, on Escape, or when the window is resized. */
function useCloseOnOutside(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const onClose = () => closeRef.current();
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onClose);
    };
  }, [open, ref]);
}
