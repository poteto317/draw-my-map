# #69 Phase 37 comment 見送り — 実装計画（docs のみ）

> コミットは `/commit-ja` まで禁止。振る舞い変更なし。

**Goal:** #69 を「Phase 37 ではやらず Phase 38 で実装済み」として文書クローズ（非採用ではない）。コード変更なし。

**設計:** `docs/superpowers/specs/2026-11-30-phase37-comment-defer-design.md`

**知見:** L-203（features / ROADMAP / phase37・phase38 親設計 / overview / docs/README を同変更で追随。share-setup・browser AP は要否確認のみ）。字母は Phase 37 の 5B（#63 の 5B と別）。

## Task 1: docs

1. `docs/specifications/features.md` — 39 冒頭に #69 クローズ一文＋**39.1 に 5B 行**（設計の行例。「非採用」禁止）。
2. `docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md` — 見送りリスト・決めたこと 5・非目標（メンション #70）。URL `ajs5phscdq`。
3. `ROADMAP.md` — `[x] #69` 行全文（#68 行の直後）、現在地・Phase37 要約を `#64–#69`、候補094 追随。
4. `docs/architecture/overview.md`・`docs/README.md`・`docs/superpowers/specs/2026-11-27-phase38-comments-design.md`。share-setup／browser AP は変更不要なら触らない。
5. 本設計・本計画をコミットに含める。**過去 defer 設計・計画は触らない。**

## Task 2: verify

1. `rg`（先）: `comment は #69 / Phase 38`（未クローズ） / `見送り（#64–#69）` / `#64–#68` の文書正本化完了（現在地が古い場合） / `jkcejsb6ka` の #69 / `見送った #69`。  
   **除外:** `docs/superpowers/{plans,specs}/2026-11-30-*-defer*.md`。  
   判定: 正本で #69 未クローズゼロ。
2. `cd client && npm run verify`。
