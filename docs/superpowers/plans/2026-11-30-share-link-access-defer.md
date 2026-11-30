# #67 閲覧リンク招待・パスワード見送り — 実装計画（docs のみ）

> コミットは `/commit-ja` まで禁止。振る舞い変更なし。

**Goal:** 6B/6C 非採用を文書正本化。トークン URL・閲覧ログイン不要（6A）を維持。

**設計:** `docs/superpowers/specs/2026-11-30-share-link-access-defer-design.md`

**知見:** L-203（`docs/specifications/features.md` / ROADMAP / 親設計 / overview / share-setup / browser-test-cases を同変更で追随）。字母は Phase 37 文脈。6C≠2C、6B≠Phase38/39 参加ログイン。

## Task 1: docs

1. `docs/specifications/features.md` — 39 章冒頭（#67 クローズ・#68 残り・#69 を見送り一括から除外）＋ **39.2 表に 6B/6C 非採用行のみ**（本設計リンク。**新節は作らない**）。
2. `docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md` — **見送りリスト・決めたこと 6・非目標**の 3 箇所。URL `ajs5phscdq`。
3. `ROADMAP.md` — 設計どおりの `[x] #67` 行全文、現在地、**Phase 37 要約**、**候補094 行**（#67–#69 一括の修正）。候補095 行に招待文言が無ければ触らない。次は #68。
4. `docs/architecture/overview.md`・`docs/setup/share-setup.md`・`docs/testing/browser-test-cases.md` AP。`share-setup` で招待・パスワードと有効期限 UI が同一行なら **行分割**し、**6B/6C（#67）だけクローズ**・有効期限 UI は見送りのまま（#67 で巻かない）。
5. 本設計・本計画をコミットに含める。

## Task 2: verify

1. `rg`（先）: `次は #67` / `招待限定・自動同期は #67–#69` / `#67–#69 などは未実装` / `#67–#69` の未実装一括 / `#67–#69` と comment の同居 / `#67 は後続` / `招待限定・パスワード付きは #67` / `パスワード付きリンク（#67）`（クローズ表記への置換後はヒットしてよい）。  
   判定: 招待・6B/6C が未クローズのまま残るヒットをゼロにする（手順書・本計画内のパターン列挙は除く）。
2. `cd client && npm run verify`（最終ゲート。文書を直したら再実行）。
