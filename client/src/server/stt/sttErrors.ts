export type SttErrorKind = "upstream";

export class SttError extends Error {
  readonly kind: SttErrorKind;

  constructor(kind: SttErrorKind) {
    super(`サーバー STT の呼び出しに失敗しました: ${kind}`);
    this.name = "SttError";
    this.kind = kind;
  }
}

export function sttFailure(kind: SttErrorKind, status?: number): SttError {
  const statusLabel = status === undefined ? "-" : String(status);
  console.warn(`[stt] kind=${kind} status=${statusLabel}`);
  return new SttError(kind);
}