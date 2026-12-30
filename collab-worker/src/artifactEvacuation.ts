import { resolveCallbackUrl } from "./callbackUrl.js";
import { isUsableSecret, secretFailureKey } from "./secret.js";

type EvacuateTarget =
  | { ok: true; url: string; serviceSecret: string }
  | { ok: false; logReason: string | null };

/**
 * TTL 退避の送信先を決める。使えないときは、呼び出し側が storage への保存へ回す。
 * logReason は呼び出し側がログに出す文字列。URL が無い・使えないときは null（秘密も使えなくても出さない）、
 * 秘密が使えないときは `service-secret-missing`（未設定・空）または `service-secret-too-short`（最小長未満）。
 * 秘密なしでは送らない（fail-closed）。
 */
export function resolveEvacuateTarget(options: {
  url: string | undefined;
  serviceSecret: string | undefined;
}): EvacuateTarget {
  const url = resolveCallbackUrl(options.url);
  if (!url) return { ok: false, logReason: null };
  const { serviceSecret } = options;
  if (!isUsableSecret(serviceSecret)) {
    return { ok: false, logReason: secretFailureKey("service", serviceSecret) };
  }
  return { ok: true, url, serviceSecret };
}

const ARTIFACT_EVACUATION_TIMEOUT_MS = 45_000;

/** 成果物を送り、応答が 2xx かを返す。url は resolveEvacuateTarget で検証済みの値を渡す */
export async function postArtifactEvacuation(options: {
  url: string;
  serviceSecret: string;
  sessionId: string;
  update: Uint8Array;
  fetchImpl?: typeof fetch;
}): Promise<boolean> {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(options.url, {
      signal: AbortSignal.timeout(ARTIFACT_EVACUATION_TIMEOUT_MS),
      redirect: "error",
      method: "POST",
      headers: {
        Authorization: `Bearer ${options.serviceSecret}`,
        "content-type": "application/octet-stream",
        "x-collab-session-id": options.sessionId,
      },
      body: options.update,
    });
    return response.ok;
  } catch {
    return false;
  }
}
