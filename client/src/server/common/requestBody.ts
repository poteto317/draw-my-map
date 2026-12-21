export type ReadBodyResult =
  | { kind: "ok"; text: string }
  | { kind: "too-large" }
  | { kind: "error" };

export type ReadBytesResult =
  | { kind: "ok"; bytes: Uint8Array }
  | { kind: "too-large" }
  | { kind: "error" };

/** Content-Length 申告と実読取の両方で上限判定。超過時点で読取を打ち切る */
export async function readBytesWithinLimit(
  request: Request,
  maxBytes: number,
): Promise<ReadBytesResult> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) {
    return { kind: "too-large" };
  }
  if (request.body === null) return { kind: "ok", bytes: new Uint8Array() };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { kind: "too-large" };
      }
      chunks.push(value);
    }
  } catch {
    return { kind: "error" };
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { kind: "ok", bytes };
}

export async function readBodyWithinLimit(
  request: Request,
  maxBytes: number,
): Promise<ReadBodyResult> {
  const result = await readBytesWithinLimit(request, maxBytes);
  return result.kind === "ok"
    ? { kind: "ok", text: new TextDecoder().decode(result.bytes) }
    : result;
}

function parseJson(text: string): unknown {
  if (text.trim() === "") return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** 空の本文は空オブジェクトとして扱う */
export async function readJsonWithinLimit(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; value: unknown } | { ok: false; reason: "too-large" | "invalid-request" }> {
  const read = await readBodyWithinLimit(request, maxBytes);
  if (read.kind === "too-large") return { ok: false, reason: "too-large" };
  if (read.kind === "error") return { ok: false, reason: "invalid-request" };
  const value = parseJson(read.text);
  return value === undefined ? { ok: false, reason: "invalid-request" } : { ok: true, value };
}
