type EndUpdateBody =
  | { status: 200; update: Uint8Array }
  | { status: 400 | 413 };

/** 長さ申告と実際の本文の両方を制限する。 */
export async function readEndUpdate(request: Request, maxBytes: number): Promise<EndUpdateBody> {
  if (Number(request.headers.get("content-length")) > maxBytes) return { status: 413 };
  if (!request.body) return { status: 400 };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { status: 413 };
      }
      chunks.push(value);
    }
  } catch {
    return { status: 400 };
  }
  if (size === 0) return { status: 400 };
  const update = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    update.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { status: 200, update };
}
