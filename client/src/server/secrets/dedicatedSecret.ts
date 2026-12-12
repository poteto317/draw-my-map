/** AUTH_SECRET へのフォールバックを許す NODE_ENV（許可リスト。L-044・L-462） */
const FALLBACK_NODE_ENVS: readonly string[] = ["development", "test"];

export type DedicatedSecretName = "CF_SHARE_TOKEN_SECRET" | "CF_COLLAB_TICKET_SECRET";

/**
 * 秘密が設定済みか。文字列で、trim した長さが 0 でなければ設定済み。
 * 未設定・空文字・空白だけは未設定（readDedicatedSecret の判定規則の正本）。
 */
export function isSecretConfigured(value: string | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** 設定済みなら元の値（trim しない）、未設定なら null */
function configuredValue(value: string | undefined): string | null {
  return isSecretConfigured(value) ? value : null;
}

/**
 * 専用の秘密を読む。未設定のときに AUTH_SECRET へ倒すのは
 * NODE_ENV が development か test のときだけ（本番の設定漏れで fail-open にしない）。
 * 値は trim しない。空文字・空白だけは未設定。
 */
export function readDedicatedSecret(
  env: Record<string, string | undefined>,
  name: DedicatedSecretName,
): string | null {
  const dedicated = configuredValue(env[name]);
  if (dedicated) return dedicated;
  const nodeEnv = env.NODE_ENV;
  if (typeof nodeEnv !== "string" || !FALLBACK_NODE_ENVS.includes(nodeEnv)) {
    return null;
  }
  return configuredValue(env.AUTH_SECRET);
}
