# #68 共有自動更新・ポーリング見送り — 実装計画（docs のみ）

> コミットは `/commit-ja` まで禁止。振る舞い変更なし。

**Goal:** 7B/7C 非採用を文書正本化。明示「共有を更新」（7A）を維持。Phase 39 DO は対象外。#83 はクローズしない。コメント RT 表記は #83 のみ。

**設計:** `docs/superpowers/specs/2026-11-30-share-auto-sync-defer-design.md`

**知見:** L-203（features / ROADMAP / phase37・phase38・phase39 親設計 / overview / share-setup / browser-test-cases を同変更で追随）。

## Task 1: docs

1. `docs/specifications/features.md` — 39 冒頭＋**39.2 表**に 7B/7C 非採用行（本設計リンク必須・#67 同型）。40.7・41 冒頭・41.4 で **#68 と #83 を分割**。
2. `docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md` — **見送りリスト #68 行**を **クローズ**＋本設計リンク。決めたこと 7・非目標を #68 クローズ／Phase 39 実装済みに分割。URL `ajs5phscdq`。
3. `docs/superpowers/specs/2026-11-27-phase39-realtime-collab-design.md` — 決めたこと・見送り・非目標で #68 クローズ（#83 残す）。
4. `docs/superpowers/specs/2026-11-27-phase38-comments-design.md` — コメント RT 見送りを #83 のみ（#68 外す。「Phase 37 #68 と同じ方針」等も #83 専用へ）。
5. `ROADMAP.md` — 設計どおりの `[x] #68` 行全文。現在地（#64–#68 完了・「次は #68」削除）。候補094・Phase37 要約・Phase39 要約・**Phase39 章導入（見送り未実装列）**。#69 親リストは触らない。
6. `docs/architecture/overview.md` — **Phase 37 非目標**の `自動公開・ポーリング（#68）` をクローズ表記に。Phase 39 の `#68 / #78–#83` を #68 クローズと `#78–#83` に分離。  
   `docs/setup/share-setup.md` — `#68 などは未実装` 等をクローズ。コメント行は #83 のみ。  
   `docs/testing/browser-test-cases.md` AP／AR — `#68（自動同期等）は対象外` / `#68 ポーリング` 等をクローズ済みに。
7. 本設計・本計画をコミットに含める。過去 defer 設計・計画は触らない。

## Task 2: verify

1. `rg`（先）パターン例: `次は #68` / `次の未完了見送りは #68` / `#67 まで完了` / `#68 は未実装` / `#68 などは未実装` / `残りの見送り.*#68` / `残り見送りは自動更新・ポーリング（#68）` / `#68 / #78–#83` / `#68.*/#83`（未分割同居） / `見送り（#68 自動更新` / `AP`/`AR` 内の `#68.*対象外` 未クローズ。  
   **除外（ヒットして合格）:** `docs/superpowers/{plans,specs}/2026-11-30-*-defer*.md`。  
   判定: 正本 docs で 7B/7C・#68 未クローズゼロ。
2. `cd client && npm run verify`（最終。直したら再実行）。
