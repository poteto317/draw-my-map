import { getMapPngDimensions } from "@/services/imageExport/mapPngDimensions";

export function createMapPngEncoder(
  width: number,
  height: number,
): (image: CanvasImageSource) => Promise<Blob> {
  const { pixelWidth, pixelHeight, scale } = getMapPngDimensions(width, height);

  const canvas = document.createElement("canvas");
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    throw new RangeError("PNG canvas dimensions are unsupported");
  }
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Canvas 2D context is unavailable");
  }
  context.scale(scale, scale);

  return (image) => new Promise((resolve, reject) => {
    context.drawImage(image, 0, 0, width, height);
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Failed to create PNG blob"));
        return;
      }
      resolve(blob);
    }, "image/png");
  });
}
