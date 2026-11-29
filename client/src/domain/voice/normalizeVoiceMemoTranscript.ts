const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

/** 音声確定テキストをメモ追記用に正規化する（ラベル上限なし。空なら null） */
export function normalizeVoiceMemoTranscript(value: string): string | null {
  const text = value.replace(CONTROL, "").trim();
  if (text === "") return null;
  return text;
}