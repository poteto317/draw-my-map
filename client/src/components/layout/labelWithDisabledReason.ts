// 無効のボタンの読み上げを「名前（理由）」にする。理由が無い（undefined・null・空文字）ときは、label をそのまま返す
export function labelWithDisabledReason(label: string, reason: string | null | undefined): string {
  return reason ? `${label}（${reason}）` : label;
}
