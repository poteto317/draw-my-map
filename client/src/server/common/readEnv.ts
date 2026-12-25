/** 環境変数を読む。前後の空白・改行を除き、空白だけは未設定とみなす（L-752） */
export function readEnv(env: Record<string, string | undefined>, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}
