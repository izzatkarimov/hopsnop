/* The square cut from a chosen picture. Positions are in the picture's own pixels. */

export type Size = { width: number; height: number };

/** The middle of the square, and how far it is zoomed in; 1 is the largest square. */
export type Crop = { x: number; y: number; zoom: number };

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 3;

/** Twice what the backend keeps. */
const MAX_OUTPUT_SIDE = 800;
const JPEG_QUALITY = 0.92;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function cropSide(size: Size, zoom: number): number {
  return Math.min(size.width, size.height) / zoom;
}

/** Always inside the picture. */
function fit(size: Size, { x, y, zoom }: Crop): Crop {
  const fitted = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
  const half = cropSide(size, fitted) / 2;
  return {
    zoom: fitted,
    x: clamp(x, half, size.width - half),
    y: clamp(y, half, size.height - half),
  };
}

export function initialCrop(size: Size): Crop {
  return { x: size.width / 2, y: size.height / 2, zoom: MIN_ZOOM };
}

/** Moves the picture under the square, so the square moves the other way. */
export function moveCrop(size: Size, crop: Crop, dx: number, dy: number): Crop {
  return fit(size, { ...crop, x: crop.x - dx, y: crop.y - dy });
}

export function zoomCrop(size: Size, crop: Crop, zoom: number): Crop {
  return fit(size, { ...crop, zoom });
}

export class CanvasBlockedError extends Error {
  constructor() {
    super("This browser doesn't give back what is drawn on a canvas.");
    this.name = "CanvasBlockedError";
  }
}

const PROBE = [34, 51, 196];
// Some browsers add a little noise, which does no harm.
const PROBE_TOLERANCE = 8;

/** Some privacy settings return noise for a canvas, which must never be uploaded. */
function canvasIsReadable(): boolean {
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 2;
  const context = canvas.getContext("2d");
  if (!context) return false;
  context.fillStyle = `rgb(${PROBE.join(" ")})`;
  context.fillRect(0, 0, 2, 2);
  const { data } = context.getImageData(0, 0, 2, 2);
  return Array.from(data).every((value, index) => {
    const channel = index % 4;
    const expected = channel === 3 ? 255 : PROBE[channel];
    return Math.abs(value - expected) <= PROBE_TOLERANCE;
  });
}

/** The browser turns the picture by its EXIF orientation, and none of its metadata is kept. */
export async function cropPicture(
  image: HTMLImageElement,
  crop: Crop,
  sourceType: string,
): Promise<Blob> {
  if (!canvasIsReadable()) throw new CanvasBlockedError();

  const size = { width: image.naturalWidth, height: image.naturalHeight };
  const side = cropSide(size, crop.zoom);
  const output = Math.max(1, Math.min(MAX_OUTPUT_SIDE, Math.round(side)));
  const canvas = document.createElement("canvas");
  canvas.width = output;
  canvas.height = output;
  const context = canvas.getContext("2d");
  if (!context) throw new CanvasBlockedError();

  context.imageSmoothingQuality = "high";
  context.drawImage(image, crop.x - side / 2, crop.y - side / 2, side, side, 0, 0, output, output);

  // PNG keeps the transparency the other types can have.
  const type = sourceType === "image/jpeg" ? "image/jpeg" : "image/png";
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("The picture could not be drawn."))),
      type,
      JPEG_QUALITY,
    );
  });
}
