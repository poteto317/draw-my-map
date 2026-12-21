import type { ShareResult } from "@/domain/share/shareResult";

type FetchLike = typeof fetch;

/** API 応答本文を ShareResult へ正規化する（JSON でない・ok が無い応答は invalid-response） */
export async function parseShareResult<T>(response: Response): Promise<ShareResult<T>> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, reason: "invalid-response" };
  }
  if (
    typeof body !== "object"
    || body === null
    || !("ok" in body)
    || typeof (body as { ok: unknown }).ok !== "boolean"
  ) {
    return { ok: false, reason: "invalid-response" };
  }
  const result = body as ShareResult<T>;
  if (result.ok) {
    return result;
  }
  return {
    ok: false,
    ...(result.reason === "invalid-document" && Number.isSafeInteger(result.omittedNodeCount) && (result.omittedNodeCount ?? 0) > 0
      ? { omittedNodeCount: result.omittedNodeCount } : {}),
    reason: typeof result.reason === "string" ? result.reason : "unknown",
  };
}

/** 注入された fetch、無ければ globalThis.fetch を返す */
export function resolveFetch(fetchImpl: FetchLike | undefined): FetchLike {
  if (fetchImpl) return fetchImpl;
  const globalFetch = globalThis.fetch;
  if (typeof globalFetch !== "function") {
    throw new Error("fetch is not available");
  }
  return globalFetch.bind(globalThis);
}

export function jsonRequest(method: "POST" | "PATCH", body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export function createShareRequest(fetchImpl?: FetchLike) {
  const doFetch = resolveFetch(fetchImpl);

  return async function request<T>(url: string, init: RequestInit): Promise<ShareResult<T>> {
    let response: Response;
    try {
      response = await doFetch(url, init);
    } catch {
      return { ok: false, reason: "network-error" };
    }
    return parseShareResult<T>(response);
  };
}
