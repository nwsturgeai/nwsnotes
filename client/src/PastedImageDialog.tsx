/* The long editor's image pop-up: cropping a pasted image and choosing its size, or changing the size of one already there. */
import { ImageDialog } from "./ImageDialog";
import type { PastedImages } from "./usePastedImages";

export function PastedImageDialog({ images }: { images: PastedImages }) {
  const { dialog } = images;
  if (!dialog) return null;
  return (
    <ImageDialog
      mode={dialog.mode}
      src={dialog.src}
      size={dialog.size}
      pixelRatio={dialog.pixelRatio}
      lineHeight={dialog.lineHeight}
      roomWidth={dialog.roomWidth}
      lines={dialog.mode === "resize" ? dialog.block.lines : undefined}
      onDone={(crop, lines) => {
        if (dialog.mode === "paste") void images.pasteChosen(dialog.bitmap, crop, lines);
        else images.resize(dialog.block, lines);
      }}
      onCancel={images.closeDialog}
    />
  );
}
