export class PngSizeLimitError extends RangeError {
  constructor(message = "PNG canvas dimensions are unsupported") {
    super(message);
  }
}
