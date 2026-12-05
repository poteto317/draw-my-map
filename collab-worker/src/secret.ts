/** 秘密として使える値か（未設定・空・空白だけは使えない。fail-closed 判定用） */
export function isUsableSecret(secret: unknown): secret is string {
  return typeof secret === "string" && secret.trim().length > 0;
}
