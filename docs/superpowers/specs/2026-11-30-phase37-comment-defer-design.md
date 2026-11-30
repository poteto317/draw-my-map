# Phase 37 での comment 権限・UI — 設計（#69）

対象: [かんばん #69](https://scrum-board-ajs5phscdq-an.a.run.app/items/69?project=5)  
親: Phase 37（#42）代替 **5B**（comment を Phase 37 でやる案）→ **Phase 38 へ移し実装済み**

## 決めたこと

1. **Phase 37 では comment 権限・UI を実装しない**（当時の見送り）。権限は view / edit のみ。
2. **comment は Phase 38（候補096・097）で実装済み**。本カード #69 は「Phase 37 での comment」を閉じ、Phase 38 正本（40 章）を指す。**非採用クローズではない**（#64–#68 と同型にしない）。
3. **コード変更なし。** 振る舞い変更なしのため検証は `npm run verify` のみ。
4. **非目標（本カード）**: Phase 37 への comment 後付け。#70（098 メンション）・#71–#77 のクローズは対象外。
5. **字母**: Phase 37 文脈の 5B。Phase 36 の 5B（#63）とは別。

## 根拠

- features 40 章・ROADMAP 候補096／097 で comment は実装済み。
- Phase 37 親設計は view/edit のみとし comment を #69／Phase 38 に残していた。本カードでその残を「実装済みクローズ」へ揃える。

## 文書更新

1. `docs/specifications/features.md`
   - 39 章冒頭例: `Phase 37 での comment（代替 5B・かんばん #69）は Phase 38 で実装済みとしてクローズ（40 章）。`
   - **39.1 表**に行例: `| 代替 5B（#69） | Phase 38 で実装済み（かんばん #69 クローズ）。正本は 40 章。設計は docs/superpowers/specs/2026-11-30-phase37-comment-defer-design.md |`（**「非採用」と書かない**）。
2. `docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md`
   - 見送り #69: **クローズ（Phase 38 で comment 実装済み。40 章）**。URL `ajs5phscdq`。
   - 決めたこと 5: `comment は Phase 38 で実装済み（#69 クローズ。正本は 40 章）`。
   - 非目標例: comment・解決管理は Phase 38 実装済み。**メンションは #70**。
3. `ROADMAP.md`
   - `[x] **Phase 37 での comment 権限・UI**（かんばん #69）— Phase 37 見送りだった代替 5B。Phase 37 では view/edit のみとし、comment は Phase 38（096・097）で実装済みとしてクローズ。コード変更なし（文書正本化）。`
   - 現在地／Phase 37 要約: `#64–#69` の文書正本化完了（#69 は実装済みクローズ）。候補094 行の comment 一文を追随。
4. L-203 同期: `docs/architecture/overview.md`（#69 クローズ表記）、`docs/README.md`（`#64–#69`）、`docs/superpowers/specs/2026-11-27-phase38-comments-design.md`（「見送った #69」→クローズ済み）。  
   `share-setup` / browser AP は現状で足りれば触らない（comment 手順の正本は **AQ**）。
5. 過去 defer 設計・計画は固定史料（触らない）。検証は計画 Task 2。
