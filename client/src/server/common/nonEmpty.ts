/** 空文字だけを未設定にする（空白だけの扱いは readDedicatedSecret と異なる。専用の秘密以外は今は変えない） */
export function nonEmpty(value: string | undefined): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  return value;
}
