/**
 * 共有秘密の最小長（`trim()` 後の UTF-16 コード単位）。
 * client/src/server/collab/collabSecret.ts の MIN_COLLAB_SECRET_LENGTH と同じ値にする
 * （別パッケージで import できないため、両方のテストで 32 を固定している）。
 */
export const MIN_SECRET_LENGTH = 32;

export type SecretUnusableReason = "missing" | "too-short";

/**
 * 秘密が使えない理由。使えるなら null。
 * 未設定・文字列でない・空・空白だけは "missing"、`trim()` 後が最小長に満たなければ "too-short"。
 * 呼び出し側は、応答では理由を区別せず、ログの文字列だけ分ける。値と長さはログに出さない。
 */
export function secretUnusableReason(secret: unknown): SecretUnusableReason | null {
  if (typeof secret !== "string") return "missing";
  const length = secret.trim().length;
  if (length === 0) return "missing";
  if (length < MIN_SECRET_LENGTH) return "too-short";
  return null;
}

/** 秘密として使える値か（未設定・空・空白だけ・最小長未満は使えない。fail-closed 判定用） */
export function isUsableSecret(secret: unknown): secret is string {
  return secretUnusableReason(secret) === null;
}

/**
 * 使えない秘密の理由を、ログ用の文字列（`service-secret-missing` / `service-secret-too-short` など）にして返す。ログは呼び出し側が出す。値と長さは含めない。
 * 呼び出し側は `!isUsableSecret(...)` の分岐の中でだけ呼ぶので、`?? "missing"` は型を満たすためだけのフォールバック（実際には通らない）。
 */
export function secretFailureKey(name: "service" | "ticket", secret: unknown): string {
  return `${name}-secret-${secretUnusableReason(secret) ?? "missing"}`;
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i)! ^ b.charCodeAt(i)!;
  return diff === 0;
}
