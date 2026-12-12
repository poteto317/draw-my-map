/**
 * 共同編集の共有秘密の最小長（`trim()` 後の UTF-16 コード単位）。
 * collab-worker/src/secret.ts の MIN_SECRET_LENGTH と同じ値にする
 * （別パッケージで import できないため、両方のテストで 32 を固定している）。
 */
export const MIN_COLLAB_SECRET_LENGTH = 32;

/**
 * ログに出してよい環境変数の名前（許可リスト）。
 * 任意の文字列を渡せない形にして、名前の引数から秘密の値がログに漏れないようにする。
 */
export type CollabSecretName = "CF_COLLAB_TICKET_SECRET" | "CF_COLLAB_SERVICE_SECRET" | "AUTH_SECRET";

/** 警告済みの名前（1 プロセスにつき名前ごとに 1 回） */
const warnedNames = new Set<CollabSecretName>();

/** テスト用。警告済みの状態を戻す */
export function resetCollabSecretWarnings(): void {
  warnedNames.clear();
}

/**
 * 共同編集の共有秘密を読む。
 * 未設定・空・空白だけは、警告を出さずに null（未設定扱い）。
 * `trim()` 後が最小長に満たなければ、名前だけの警告を名前ごとに 1 回出して null。
 * 使えるときは、値を trim せずそのまま返す（署名と Bearer にそのまま使う）。
 * 値も実際の長さも、ログに出さない。
 */
export function readCollabSecret(value: string | undefined, name: CollabSecretName): string | null {
  if (typeof value !== "string") return null;
  const length = value.trim().length;
  if (length === 0) return null;
  if (length < MIN_COLLAB_SECRET_LENGTH) {
    if (!warnedNames.has(name)) {
      warnedNames.add(name);
      console.warn(`collab-secret-too-short ${name}`);
    }
    return null;
  }
  return value;
}
