/*
 * The images pasted into a long note's typed details (see "Pasted images" in Specs/long-form.md): pasting one,
 * changing its size, and keeping its lines whole. The pop-up is drawn by PastedImageDialog.tsx.
 */
import { useState, type ClipboardEvent, type MouseEvent as ReactMouseEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import {
  caretOutsideImages,
  detailsFromTextBox,
  IMAGE_FILLER,
  imageBlocksOf,
  imageBlockText,
  imageDeleteEdit,
  imageIdsOf,
  imageRepairEdit,
  imageSafeEdit,
  MAX_IMAGES_PER_NOTE,
  templateSafeEdit,
  withImageFillers,
  type ImageBlock,
  type TextEdit,
} from "@nwsnotes/shared";
import { makeImage, readPastedImage, type ImageCrop } from "./images";

export interface PastedImagesInput {
  detailsRef: RefObject<HTMLTextAreaElement | null>;
  /** The formatted copy of the details, under the text box, which draws the images. */
  displayRef: RefObject<HTMLDivElement | null>;
  /** The details as the text box holds them, as they are now. */
  latest: RefObject<{ detailsText: string }>;
  detailsEditable: boolean;
  /** Whether nothing can be changed here now. */
  lockedRef: RefObject<boolean>;
  /** Where the cursor last was in the text box. */
  lastCaret: RefObject<number | undefined>;
  /** A phone's keyboard is working on a word. */
  composing: RefObject<boolean>;
  /** The editor is changing the text box's text itself. */
  editing: RefObject<boolean>;
  /** Set when a coming change is known to leave template text as it is (see useTemplateLock). */
  templateChecked: RefObject<boolean>;
  setError: (error: string | undefined) => void;
  /** Makes a change as an edit of the text box. */
  replaceInBox: (edit: TextEdit) => void;
}

export type PastedImages = ReturnType<typeof usePastedImages>;

export function usePastedImages({
  detailsRef,
  displayRef,
  latest,
  detailsEditable,
  lockedRef,
  lastCaret,
  composing,
  editing,
  templateChecked,
  setError,
  replaceInBox,
}: PastedImagesInput) {
  /**
   * The image pop-up, while it's open: after Ctrl+V, to crop the pasted image and choose its size; or, after a tap
   * on an image, to change its size.
   */
  const [imageDialog, setImageDialog] = useState<
    (
      | { mode: "paste"; bitmap: ImageBitmap }
      | { mode: "resize"; block: ImageBlock }
    ) & { src: string; size: { width: number; height: number }; pixelRatio: number; lineHeight: number; roomWidth: number }
  >();

  /** The cursor never rests inside an image: it's moved to the line before or after it. */
  function keepCaretOutOfImages() {
    const box = detailsRef.current;
    if (!box || document.activeElement !== box || composing.current || editing.current) return;
    const { selectionStart, selectionEnd, value } = box;
    if (selectionStart !== selectionEnd) return;
    const caret = caretOutsideImages(value, selectionStart, lastCaret.current);
    if (caret !== selectionStart) box.setSelectionRange(caret, caret);
    lastCaret.current = caret;
  }

  /**
   * Before typing, Enter, Backspace or Delete changes the text box: a change that would harm an image is made
   * instead so it doesn't (see imageSafeEdit and imageDeleteEdit). Others go ahead as usual.
   */
  function beforeInput(event: InputEvent) {
    const box = detailsRef.current;
    if (!box || event.isComposing || editing.current || !box.value.includes(IMAGE_FILLER) && !box.value.includes("[image:")) return;
    const text = box.value;
    const { selectionStart: start, selectionEnd: end } = box;
    const type = event.inputType;
    let edit: TextEdit | null | undefined;
    if (start === end && type.startsWith("delete")) {
      const backward = type.endsWith("Backward");
      edit = imageDeleteEdit(text, start, backward);
      if (edit === undefined) {
        // Only a single character's deletion is known here; others are put right afterwards if need be.
        const usual =
          type === "deleteContentBackward" && start > 0
            ? { from: start - 1, to: start, insert: "" }
            : type === "deleteContentForward" && start < text.length
              ? { from: start, to: start + 1, insert: "" }
              : undefined;
        if (!usual) return;
        edit = imageSafeEdit(text, usual);
        if (edit === usual) return;
      }
    } else if (type.startsWith("delete") || type === "insertText" || type === "insertReplacementText" || type === "insertLineBreak" || type === "insertParagraph") {
      const insert = type === "insertLineBreak" || type === "insertParagraph" ? "\n" : type.startsWith("delete") ? "" : (event.data ?? "");
      const usual = { from: start, to: end, insert };
      edit = imageSafeEdit(text, usual);
      if (edit === usual) return;
    } else {
      return;
    }
    event.preventDefault();
    if (edit) replaceInBox(edit);
  }

  /** After a change made some other way (e.g. a word deleted, or text dragged): what's left of a broken image goes. */
  function repairImages() {
    const box = detailsRef.current;
    if (!box || composing.current) return;
    const edit = imageRepairEdit(box.value);
    if (edit) replaceInBox(edit);
  }

  /**
   * Pasting: an image (with no text to paste instead) is made into a JPEG and put in on lines of its own;
   * text naming images (copied from long details) gets their filler lines. Other text is pasted as usual.
   */
  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const box = event.currentTarget;
    if (box.readOnly || box.disabled) return;
    const plain = event.clipboardData.getData("text/plain");
    if (plain !== "") {
      const insert = withImageFillers(plain.replace(/\r\n?/g, "\n"));
      const text = box.value;
      const usual = { from: box.selectionStart, to: box.selectionEnd, insert };
      // Not into template text, and without "~" inside a template (see templateSafeEdit).
      const edit = templateSafeEdit(text, imageSafeEdit(text, usual));
      if (edit === usual && insert === plain) {
        templateChecked.current = true;
        return;
      }
      event.preventDefault();
      if (!edit) return;
      const next = detailsFromTextBox(text.slice(0, edit.from) + edit.insert + text.slice(edit.to));
      if (imageIdsOf(next).length > MAX_IMAGES_PER_NOTE) {
        setError(`A note can have at most ${MAX_IMAGES_PER_NOTE} images, so that wasn't pasted.`);
        return;
      }
      replaceInBox(edit);
      return;
    }
    const file = [...event.clipboardData.items].find((item) => item.kind === "file" && item.type.startsWith("image/"))?.getAsFile();
    if (!file) return;
    event.preventDefault();
    void pasteImage(file);
  }

  /** The text box's line height and width for text (CSS px), for sizing images. */
  function textBoxRoom(box: HTMLTextAreaElement): { lineHeight: number; roomWidth: number } {
    const style = window.getComputedStyle(box);
    const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5;
    const roomWidth = box.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
    return { lineHeight, roomWidth };
  }

  /** Ctrl+V with an image: it's read, then the pop-up opens to crop it and choose its size. */
  async function pasteImage(file: File) {
    const box = detailsRef.current;
    if (!box) return;
    if (imageIdsOf(detailsFromTextBox(latest.current.detailsText)).length >= MAX_IMAGES_PER_NOTE) {
      setError(`This note already has ${MAX_IMAGES_PER_NOTE} images, the most allowed.`);
      return;
    }
    let bitmap: ImageBitmap;
    try {
      bitmap = await readPastedImage(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }
    setError(undefined);
    setImageDialog({
      mode: "paste",
      bitmap,
      src: URL.createObjectURL(file),
      size: { width: bitmap.width, height: bitmap.height },
      // Its own size on the screen: a screenshot from a 2× screen is shown at the size it had there.
      pixelRatio: window.devicePixelRatio || 1,
      ...textBoxRoom(box),
    });
  }

  /** The image pop-up is closed: what it showed is let go, and the text box has the focus again. */
  function closeImageDialog() {
    if (imageDialog?.mode === "paste") {
      imageDialog.bitmap.close();
      URL.revokeObjectURL(imageDialog.src);
    }
    // Closed first: while the pop-up is open, nothing else on the page can take the focus.
    flushSync(() => setImageDialog(undefined));
    detailsRef.current?.focus();
  }

  /** "Paste" in the pop-up: the kept part, at the chosen size, made into a JPEG and put in on lines of its own. */
  async function pasteChosenImage(bitmap: ImageBitmap, crop: ImageCrop, lines: number) {
    let image;
    try {
      image = await makeImage(bitmap, crop, lines);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    } finally {
      closeImageDialog();
    }
    const box = detailsRef.current;
    if (!box || lockedRef.current || box.readOnly) return;
    const text = latest.current.detailsText;
    const ids = imageIdsOf(detailsFromTextBox(text));
    if (!ids.includes(image.id) && ids.length >= MAX_IMAGES_PER_NOTE) {
      setError(`This note already has ${MAX_IMAGES_PER_NOTE} images, the most allowed.`);
      return;
    }
    // On lines of its own: a line break before it unless it's at the start of a line, and always one after it,
    // so there's a line below it to type on.
    const { selectionStart: from, selectionEnd: to } = box;
    const insert = `${from > 0 && text[from - 1] !== "\n" ? "\n" : ""}${imageBlockText(image)}${to < text.length && text[to] === "\n" ? "" : "\n"}`;
    replaceInBox(imageSafeEdit(text, { from, to, insert }));
    keepCaretOutOfImages();
  }

  /**
   * A tap or click on an image in the text box (where it's drawn, not the empty part of its lines beside it):
   * the pop-up opens to change its size. Not while text is selected, nor while the details can't be changed.
   */
  function onClick(event: ReactMouseEvent<HTMLTextAreaElement>) {
    const box = event.currentTarget;
    if (!detailsEditable || box.readOnly || box.selectionStart !== box.selectionEnd || !displayRef.current) return;
    for (const img of displayRef.current.querySelectorAll<HTMLImageElement>("img.fmt-image[data-line]")) {
      if (!img.complete || img.naturalWidth === 0) continue;
      const rect = img.getBoundingClientRect();
      // Drawn against the left, as big as fits (object-fit: contain).
      const scale = Math.min(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
      const inside =
        event.clientX >= rect.left &&
        event.clientX <= rect.left + img.naturalWidth * scale &&
        event.clientY >= rect.top &&
        event.clientY <= rect.top + img.naturalHeight * scale;
      if (!inside) continue;
      const lineIndex = Number(img.dataset.line);
      const text = latest.current.detailsText;
      const lineStart = text.split("\n").slice(0, lineIndex).reduce((at, line) => at + line.length + 1, 0);
      const block = imageBlocksOf(text).find((b) => b.from === lineStart);
      if (!block) return;
      setImageDialog({
        mode: "resize",
        block,
        src: img.currentSrc,
        size: { width: img.naturalWidth, height: img.naturalHeight },
        pixelRatio: 1,
        ...textBoxRoom(box),
      });
      return;
    }
  }

  /** "Done" in the size pop-up: the image's line says its new height, with filler lines to match (Undo takes it back). */
  function resizeImage(block: ImageBlock, lines: number) {
    closeImageDialog();
    if (lines === block.lines) return;
    const current = imageBlocksOf(latest.current.detailsText).find((b) => b.from === block.from && b.id === block.id);
    if (!current) return;
    replaceInBox({ from: current.from, to: current.to, insert: imageBlockText({ id: current.id, lines }) });
    keepCaretOutOfImages();
  }

  return {
    /** The open pop-up, if any. */
    dialog: imageDialog,
    closeDialog: closeImageDialog,
    pasteChosen: pasteChosenImage,
    resize: resizeImage,
    keepCaretOut: keepCaretOutOfImages,
    beforeInput,
    repair: repairImages,
    onPaste,
    onClick,
  };
}
