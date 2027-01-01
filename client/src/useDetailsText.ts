/*
 * The long editor's typed details: changes to the text box, made so that Undo takes them back; tickboxes and their
 * spacing; and copying as saved. Template text and pasted images have hooks of their own, used here. The text box and
 * its layers are drawn by TypedDetails.tsx.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  type ClipboardEvent,
  type CompositionEvent as ReactCompositionEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import {
  DETAILS_TEXT_MAX_LENGTH,
  detailsForTextBox,
  detailsFromTextBox,
  IMAGE_FILLER,
  imageSafeEdit,
  savedOffsetOf,
  templateSafeEdit,
  TICKED_IN_TEXT_BOX,
  tickboxSpacing,
  tickboxToggle,
  type Note,
  type TextEdit,
} from "@nwsnotes/shared";
import type { NoteFields } from "./useNoteFields";
import { usePastedImages } from "./usePastedImages";
import { useTemplateLock } from "./useTemplateLock";
import { useTemplateMenu } from "./useTemplateMenu";

export interface DetailsTextInput {
  /** Typed or handwritten details: with handwritten ones there's no text box, and this does nothing. */
  kind: "text" | "image";
  fields: NoteFields;
  /** The title has been accepted, and the note can be changed here. */
  editable: boolean;
  /** Templates can be put in: not in a note shared with this person, nor while the details can't be changed. */
  canInsertTemplate: boolean;
  /** Whether nothing can be changed here now. */
  lockedRef: RefObject<boolean>;
  /** Saves the change with the next autosave. */
  schedule: () => void;
  setError: (error: string | undefined) => void;
}

export type DetailsText = ReturnType<typeof useDetailsText>;

export function useDetailsText({ kind, fields, editable, canInsertTemplate, lockedRef, schedule, setError }: DetailsTextInput) {
  const { detailsText, setDetailsText, latest } = fields;
  const detailsRef = useRef<HTMLTextAreaElement>(null);
  /** The formatted copy of the typed details, under the text box; it scrolls with it. */
  const displayRef = useRef<HTMLDivElement>(null);
  const targetsRef = useRef<HTMLDivElement>(null);
  /** Where the text box was scrolled before another version replaced its text. */
  const restoreScroll = useRef<number>(undefined);

  /** Shows a newer saved version's text. The text box stays scrolled where it was. */
  function showVersion(saved: Note) {
    restoreScroll.current = detailsRef.current?.scrollTop;
    setDetailsText(detailsForTextBox(saved.detailsText ?? ""));
  }

  /** The typed details changed (by typing, or by a tickbox or its spacing). */
  function changeDetails(text: string) {
    setDetailsText(text);
    schedule();
  }

  /**
   * A tickbox just typed at the start of a line: where it ends (after "[]" a space may follow), so the
   * first thing typed after it can space it out ("[]Hello" becomes "[ ] Hello"). Anything else typed,
   * deleted or undone clears it, so a space taken out on purpose doesn't come back.
   */
  const freshTickbox = useRef<{ lineStart: number; end: number }>(undefined);
  /** The line whose tickbox needs spacing once the phone's keyboard has finished the word being typed. */
  const spaceAfterComposing = useRef<number>(undefined);
  /** Lines (where each starts) whose tickboxes are waiting to be spaced out. */
  const tickboxesToSpace = useRef<number[]>([]);
  /** Set while this editor changes the text box's text itself, so that change isn't taken as typing. */
  const editing = useRef(false);
  /**
   * The text and cursor from before this editor's last change to the text box. Undo would put the cursor
   * where the change was (in a tickbox), so when Undo brings this text back, the cursor goes back too.
   */
  const beforeEdit = useRef<{ text: string; start: number; end: number }>(undefined);
  /**
   * Makes a change to the typed details. While the text box has the focus, it's made as an edit of the
   * text box, so Undo takes it back and the cursor stays where it was. Otherwise (a tickbox tapped on a
   * phone, say) the text is just replaced, without focusing the box and bringing up the keyboard.
   */
  function editDetails({ from, to, insert }: TextEdit) {
    const text = latest.current.detailsText;
    // The limit is on the details as saved, without images' filler lines.
    if (detailsFromTextBox(text.slice(0, from) + insert + text.slice(to)).length > DETAILS_TEXT_MAX_LENGTH) return;
    const shift = (at: number) => (at >= to ? at + insert.length - (to - from) : at);
    // A tickbox being typed further on, while this one is spaced out, has moved along.
    const fresh = freshTickbox.current;
    if (fresh) freshTickbox.current = { lineStart: shift(fresh.lineStart), end: shift(fresh.end) };
    if (spaceAfterComposing.current !== undefined) spaceAfterComposing.current = shift(spaceAfterComposing.current);
    tickboxesToSpace.current = tickboxesToSpace.current.map(shift);
    const box = detailsRef.current;
    if (box && document.activeElement === box) {
      const { selectionStart, selectionEnd } = box;
      box.setSelectionRange(from, to);
      editing.current = true;
      const done = document.execCommand("insertText", false, insert);
      editing.current = false;
      if (done) {
        box.setSelectionRange(shift(selectionStart), shift(selectionEnd));
        beforeEdit.current = { text, start: selectionStart, end: selectionEnd };
        return;
      }
    }
    changeDetails(text.slice(0, from) + insert + text.slice(to));
  }

  function toggleTickbox(lineIndex: number) {
    if (!editable) return;
    const edit = tickboxToggle(latest.current.detailsText, lineIndex, TICKED_IN_TEXT_BOX);
    if (edit) editDetails(edit);
  }

  /** Queues the spacing of a line's tickbox, made once the typing that called for it is in the text box. */
  function spaceTickbox(lineStart: number) {
    tickboxesToSpace.current.push(lineStart);
  }

  function spaceTickboxes() {
    for (let lineStart; (lineStart = tickboxesToSpace.current.shift()) !== undefined; ) {
      const edit = tickboxSpacing(latest.current.detailsText, lineStart);
      if (edit) editDetails(edit);
    }
  }
  // Straight after the keystroke that called for it has been shown, before the next one (but not while
  // React is still updating the page, which would put the text box's old text back).
  useLayoutEffect(() => {
    if (tickboxesToSpace.current.length > 0) queueMicrotask(spaceTickboxes);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only when the text changes; `spaceTickboxes` is a fresh function each render.
  }, [detailsText]);

  // A newer version replaced the typed details: the text box stays scrolled where it was.
  useLayoutEffect(() => {
    if (restoreScroll.current === undefined || !detailsRef.current) return;
    detailsRef.current.scrollTop = restoreScroll.current;
    restoreScroll.current = undefined;
  }, [detailsText]);

  function onInput(box: HTMLTextAreaElement, input: InputEvent | undefined) {
    changeDetails(box.value);
    if (editing.current) {
      templateLock.templateChecked.current = false;
      return;
    }
    templateLock.checkAfterInput(box, input);
    // A typed space can open the template menu (on a phone, once the keyboard has finished the word).
    if (input?.inputType === "insertText" && input.data === " " && !input.isComposing && !composing.current) templateMenu.openIfTyped(box);
    // A change that broke an image (one made in a way onBeforeInput couldn't foresee): put right straight after.
    if (!input?.isComposing && box.value.includes(IMAGE_FILLER) && input?.inputType !== "historyUndo" && input?.inputType !== "historyRedo") {
      queueMicrotask(images.repair);
    }
    const undone = beforeEdit.current;
    beforeEdit.current = undefined;
    if (input?.inputType === "historyUndo" && undone?.text === box.value) box.setSelectionRange(undone.start, undone.end);
    const fresh = freshTickbox.current;
    freshTickbox.current = undefined;
    const type = input?.inputType ?? "";
    const typed = type.startsWith("insert") && type !== "insertFromPaste" && type !== "insertFromDrop" && box.selectionStart === box.selectionEnd;
    if (!typed) return;
    const text = box.value;
    const caret = box.selectionStart;
    const lineStart = text.lastIndexOf("\n", caret - 1) + 1;
    const before = text.slice(lineStart, caret);
    if (/^[ \t]*(\[[ xX]?\]|\[\] )$/.test(before)) {
      freshTickbox.current = { lineStart, end: caret };
      return;
    }
    // The first thing typed after a fresh tickbox, if it isn't a space or a new line.
    if (!fresh || fresh.lineStart !== lineStart || caret <= fresh.end || !/\S/.test(text[fresh.end] ?? "")) return;
    if (caret - (input?.data?.length ?? 1) !== fresh.end) return;
    if (input?.isComposing) {
      // A phone's keyboard is still working on this word: changing the text before it now can upset
      // its suggestions and autocorrect, so wait until it's finished.
      freshTickbox.current = fresh;
      spaceAfterComposing.current = lineStart;
      return;
    }
    spaceTickbox(lineStart);
  }

  /**
   * Copied or cut text is as saved: "[x]" for a ticked box, not the text box's no-break space, and an image's
   * line without its filler lines. A selection reaching into an image takes in all of it.
   */
  function onCopy(event: ClipboardEvent<HTMLTextAreaElement>, cut: boolean) {
    const box = event.currentTarget;
    const { selectionStart, selectionEnd, value } = box;
    if (selectionStart === selectionEnd) return;
    const whole = imageSafeEdit(value, { from: selectionStart, to: selectionEnd, insert: "" });
    const piece = value.slice(whole.from, whole.to);
    if (whole.from === selectionStart && whole.to === selectionEnd && !piece.includes(TICKED_IN_TEXT_BOX) && !piece.includes(IMAGE_FILLER)) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", savedSlice(value, whole.from, whole.to));
    // Deleted as an edit of the text box, so Undo puts it back; template text stays (it's only copied).
    if (cut && !box.disabled && !box.readOnly && templateSafeEdit(value, whole) === whole) replaceInBox(whole);
  }

  /** Part of the text box's text ([from, to)) as it's saved. */
  function savedSlice(boxText: string, from: number, to: number): string {
    return detailsFromTextBox(boxText).slice(savedOffsetOf(boxText, from), savedOffsetOf(boxText, to));
  }

  /**
   * Makes a change in the text box as an edit of it (so Undo takes it back), leaving the cursor after what's
   * put in; or, if the text box doesn't have the focus, just changes the text. Within the length limit only.
   */
  function replaceInBox({ from, to, insert }: TextEdit) {
    const box = detailsRef.current;
    const text = latest.current.detailsText;
    const next = text.slice(0, from) + insert + text.slice(to);
    if (detailsFromTextBox(next).length > DETAILS_TEXT_MAX_LENGTH) {
      setError(`The details can be at most ${DETAILS_TEXT_MAX_LENGTH} characters long.`);
      return;
    }
    freshTickbox.current = undefined;
    if (box && document.activeElement === box) {
      box.setSelectionRange(from, to);
      editing.current = true;
      const done = insert === "" ? document.execCommand("delete") : document.execCommand("insertText", false, insert);
      editing.current = false;
      if (done) {
        lastCaret.current = box.selectionStart;
        return;
      }
    }
    changeDetails(next);
    if (box) window.requestAnimationFrame(() => box.setSelectionRange(from + insert.length, from + insert.length));
  }

  /** Where the cursor last was in the text box, to tell which way it was going when it's moved out of an image. */
  const lastCaret = useRef<number>(undefined);
  /** A phone's keyboard is working on a word: the text box's text and cursor are left alone meanwhile. */
  const composing = useRef(false);

  // Template text and the template menu (see Specs/templates.md).
  const templateLock = useTemplateLock({ detailsRef, detailsText, composing, editing, replaceInBox });
  const templateMenu = useTemplateMenu({
    detailsRef,
    targetsRef,
    detailsText,
    canInsert: canInsertTemplate,
    replaceInBox,
  });

  const images = usePastedImages({
    detailsRef,
    displayRef,
    latest,
    detailsEditable: editable,
    lockedRef,
    lastCaret,
    composing,
    editing,
    templateChecked: templateLock.templateChecked,
    setError,
    replaceInBox,
  });

  /**
   * Before typing, Enter, Backspace or Delete changes the text box: a change that would harm template text or an
   * image is refused, or made so it doesn't. Others go ahead as usual.
   */
  function onBeforeInput(event: InputEvent) {
    if (!templateLock.beforeInput(event)) images.beforeInput(event);
  }
  // React has no "beforeinput" with its inputType, so the text box's own event is listened to.
  const beforeInputRef = useRef(onBeforeInput);
  beforeInputRef.current = onBeforeInput;
  useEffect(() => {
    const box = detailsRef.current;
    if (!box) return;
    const listener = (event: Event) => beforeInputRef.current(event as InputEvent);
    box.addEventListener("beforeinput", listener);
    return () => box.removeEventListener("beforeinput", listener);
  }, [kind]);

  function onCompositionEnd(event: ReactCompositionEvent<HTMLTextAreaElement>) {
    if (event.data.endsWith(" ")) {
      const box = event.currentTarget;
      queueMicrotask(() => templateMenu.openIfTyped(box));
    }
    // What the keyboard did to template text while it was working on a word is put back now.
    composing.current = false;
    templateLock.repairAfterComposing();
    queueMicrotask(images.repair);
    const lineStart = spaceAfterComposing.current;
    spaceAfterComposing.current = undefined;
    freshTickbox.current = undefined;
    if (lineStart === undefined) return;
    spaceTickbox(lineStart);
    // The keyboard may have finished without changing the text, so nothing else would make the change.
    window.setTimeout(spaceTickboxes);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (templateMenu.onKey(event)) return;
    // Tab types a tab character (replacing any selection) instead of moving the focus; Shift+Tab still moves it.
    if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    const { selectionStart, selectionEnd, value } = event.currentTarget;
    const tab = { from: selectionStart, to: selectionEnd, insert: "\t" };
    // Not inside template text.
    if (templateSafeEdit(value, tab) === tab) editDetails(tab);
  }

  return {
    detailsRef,
    displayRef,
    targetsRef,
    templateMenu,
    images,
    showVersion,
    editDetails,
    toggleTickbox,
    savedSlice,
    onInput,
    onKeyDown,
    onCopy,
    onCompositionStart: () => {
      composing.current = true;
    },
    onCompositionEnd,
  };
}
