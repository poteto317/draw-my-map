# 下部 Dock 見送り: モバイル専用 UI — 設計（#88）

対象: [かんばん #88](https://scrum-board-ajs5phscdq-an.a.run.app/items/88?project=5)  
親: [かんばん #49](https://scrum-board-ajs5phscdq-an.a.run.app/items/49?project=5) / `docs/superpowers/specs/2026-11-28-bottom-dock-menu-design.md`  
**判定:** タイトルに「見送り」あり → #89/#90 ではなく **docs-close（非採用）**。専用モバイル UI は実装せず、狭幅は横スクロール＋「その他」オーバーフローのみ（親設計 決めたこと 9 採用済み）。

## 決めたこと

1. **非採用の文書正本化のみ。** Dock 向け専用モバイル UI（別シェル・FAB のみ等）は **実装しない**。
2. **コード変更なし。** `npm run verify`。
3. **非目標:** #49 の Dock 本体再実装、#80 共同編集モバイル（別カード）。

## 文書更新

1. **親設計** `2026-11-28-bottom-dock-menu-design.md` — 見送りリスト #88 を **クローズ**雛形（`bottom-dock-mobile-defer-design.md` 参照）。§2 非目標 #88 を **クローズ**表現へ。
2. `browser-test-cases.md` Dock 節 — `#88` **非採用クローズ済み**（専用モバイル UI は対象外のまま）。
3. `ROADMAP.md` 現在地 — #49 完了行に `#88 非採用クローズ` を 1 文追記（Phase 切らない）。
4. 本設計・計画同梱。features 41.4 は触らない（#88 は Dock／#49 文脈）。