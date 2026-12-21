const MAX_SIDE = 16_384;
const MAX_PIXELS = 16_777_216;

export class PngSizeLimitError extends RangeError {
  constructor(message = "PNG canvas dimensions are unsupported") {
    super(message);
  }
}

export function getMapPngDimensions(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    throw new RangeError("PNG canvas dimensions must be finite");
  }
  if (width <= 0 || height <= 0) {
    throw new RangeError("PNG canvas dimensions must be positive");
  }

  if (!Number.isFinite(width * 2) || !Number.isFinite(height * 2)) {
    throw new PngSizeLimitError("PNG canvas dimensions must be finite");
  }

  for (const scale of [2, 1]) {
    const pixelWidth = Math.ceil(width * scale);
    const pixelHeight = Math.ceil(height * scale);
    if (
      pixelWidth <= MAX_SIDE &&
      pixelHeight <= MAX_SIDE &&
      pixelWidth * pixelHeight <= MAX_PIXELS
    ) {
      return { pixelWidth, pixelHeight, scale };
    }
  }
  throw new PngSizeLimitError();
}
