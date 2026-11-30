# #63 スマホ専用ルート／自動切替なし — 実装計画（docs のみ）

> コミットは `/commit-ja` まで禁止。振る舞い変更なし。

**Goal:** 5B 見送りクローズ＋5C 方針の文書正本化。

**設計:** `docs/superpowers/specs/2026-11-30-phone-route-breakpoint-defer-design.md`

## Task 1: docs

1. features.md Phase36 ### 38.3 のみ更新。
2. inventory M 系注記。
3. 親 phase36 design の見送り/#63・§5.3 切り分け。
4. ROADMAP #63・現在地。
5. browser-test AO-03 1 行。

## Task 2: verify

`cd client && npm run verify` exit 0。
