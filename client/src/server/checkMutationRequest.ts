function isSameOrigin(request: Request): boolean {
  const configured = process.env.AUTH_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  try {
    const url = new URL(configured || request.url);
    if (!["http:", "https:"].includes(url.protocol)) return false;
    const origin = request.headers.get("origin");
    // ブラウザが送る直列化済みの値を比較し、パスや複数値を受け付けない。
    return origin === null
      ? request.headers.get("sec-fetch-site") === "same-origin"
      : origin === url.origin;
  } catch {
    return false;
  }
}

function reject(status: 403 | 415): Response {
  return Response.json({ ok: false, reason: "invalid-request" }, {
    status,
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}

// パラメーターは token または引用符付き文字列に限定する。
const JSON_TYPE = /^application\/json(?:[ \t]*;[ \t]*[\w!#$%&'*+.^`|~-]+=(?:[\w!#$%&'*+.^`|~-]+|"(?:[^"\\]|\\.)*"))*$/i;

export async function checkMutationRequest(request: Request, binary = false): Promise<Request | Response> {
  if (!isSameOrigin(request)) return reject(403);

  const type = request.headers.get("content-type");
  if (type !== null) {
    const valid = binary ? type === "application/octet-stream" : JSON_TYPE.test(type);
    return valid ? request : reject(415);
  }
  if (!request.body) return request;

  // Content-Length は信用せず、形式未指定時だけ実際に空か確認する。
  const reader = request.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        return new Request(request.url, {
          method: request.method, headers: request.headers, signal: request.signal,
        });
      }
      if (value.byteLength) {
        void reader.cancel().catch(() => undefined);
        return reject(415);
      }
    }
  } catch {
    return reject(415);
  } finally {
    reader.releaseLock();
  }
}
