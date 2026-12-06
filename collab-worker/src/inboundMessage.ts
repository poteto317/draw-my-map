/** 受けた 1 通を byte 列にした結果 */
export type InboundMessage =
  | { kind: "data"; data: Uint8Array }
  /** 上限を超えた（接続を閉じる） */
  | { kind: "too-large" }
  /** 文字列・ArrayBuffer・Uint8Array 以外（黙って捨てる） */
  | { kind: "ignored" };

/**
 * WebSocket の 1 通を byte 列にし、上限（byte）を超えないかを確かめる（ログ・close は呼び出し側）。
 * 文字列は length（UTF-16 のコード単位）で先に拒否してから UTF-8 にし、その byte 数でも確かめる。
 * UTF-8 の byte 数は length 以上なので、先の判定で正当な文字列を拒否しない。
 */
export function readInboundMessage(raw: unknown, limit: number): InboundMessage {
  if (typeof raw === "string") {
    if (raw.length > limit) return { kind: "too-large" };
    const data = new TextEncoder().encode(raw);
    return data.byteLength > limit ? { kind: "too-large" } : { kind: "data", data };
  }
  const data = raw instanceof ArrayBuffer ? new Uint8Array(raw) : raw instanceof Uint8Array ? raw : null;
  if (data === null) return { kind: "ignored" };
  return data.byteLength > limit ? { kind: "too-large" } : { kind: "data", data };
}
