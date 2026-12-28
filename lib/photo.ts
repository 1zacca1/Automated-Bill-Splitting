import { ApiError } from "./client";

/** Claude reads images at up to 2576 px on the long edge; more is wasted upload. */
const MAX_EDGE = 2576;
const MAX_BYTES = 3_500_000;

/** Shrinks a photo in the browser. Re-encoding also strips location data. */
export async function preparePhoto(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new ApiError("scan_bad_image");
    }
    let scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    for (const quality of [0.88, 0.75, 0.6]) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new ApiError("scan_bad_image");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality),
      );
      if (blob && blob.size <= MAX_BYTES) return blob;
      scale *= 0.85;
    }
    throw new ApiError("scan_too_large");
  } finally {
    URL.revokeObjectURL(url);
  }
}
