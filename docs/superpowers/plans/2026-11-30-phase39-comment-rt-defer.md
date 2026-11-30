# Phase 39 見送り #83: コメントのリアルタイム同期 — Implementation Plan

> **For agentic workers:** 文書のみ。ブランチ `docs/phase39-comment-rt-defer`。設計: `docs/superpowers/specs/2026-11-30-phase39-comment-rt-defer-design.md`

**Goal:** #83 を非採用として文書正本化し、コメント／通知のリアルタイム同期・ポーリング・Notification API を実装しないことを明記する（手動再読込維持。Phase 39 文書 DO／Yjs は不変）。

**知見:** L-203（features / ROADMAP / overview / share-setup / browser-test-cases AQ・AR / README / Phase 38・39 親設計）

## Global Constraints

- コード・DDL・API・MapDocument・DO／Yjs 不変。「非採用」明記。ホスト `ajs5phscdq`（#83 行のみ。#78–#82 の誤ホストは触らない）。
- **現行維持**: 手動再読込・開いたとき・自分の書込み直後のみ。
- **非目標**: #78–#82 クローズ、#68／#71–#77 再クローズ、#89／#90 クローズまたは実装、098／099／100 再実装。かんばん Done 対象外。
- 最終 `cd client && npm run verify`。

---

### Task 1: docs

**Files:** `docs/specifications/features.md`, `ROADMAP.md`, `docs/architecture/overview.md`, `docs/setup/share-setup.md`, `docs/testing/browser-test-cases.md`, `docs/README.md`, `docs/superpowers/specs/2026-11-27-phase38-comments-design.md`, `docs/superpowers/specs/2026-11-27-phase39-realtime-collab-design.md`

**Steps:**
1. `features.md` — 「未実装の見送りは #89・#90・#83」→設計どおり「#83 非採用クローズ済み（未実装の見送りはメール #89・ミュート #90）」。40.7 のポーリング／プッシュ #83 を非採用クローズ表現へ。40.8・41 章冒頭・41.4 を設計どおり同型（**— **非採用**（かんばん #83 クローズ）…**）。
2. `ROADMAP.md` — 候補100直後に設計どおり `#83` 非採用行。現在地・Phase 38／39 長文・098 から未実装 #83 を外し、#83 クローズと残りメール #89・ミュート #90／#78–#82 を明記。最終更新今日。
3. `overview.md` — Phase 38 非目標 #83 を非採用クローズ。Phase 39 の `#78–#83` を **#83 クローズ**と **#78–#82** に分割。
4. `share-setup.md` — 導入から未実装 #83 を外し非採用列挙へ。Phase 38／39 箇条を 40.8 同型。
5. AQ／AR — #83 を非採用済み。残りメール #89・ミュート #90（AR は #78–#82 見送り＋#83 クローズ）。
6. `README.md` **必須** — 93・104 付近で #83 非採用、残りメール #89・ミュート #90。
7. Phase 38 親 — 18 行の #83/#64 同居を分割し #83 をクローズ雛形へ。決めたこと 12・§2 の #83 を非採用クローズへ。
8. Phase 39 親 — 見送り #83 行クローズ（ホスト修正は #83 のみ）。決めたこと 1・11・§2 追随。
9. 本設計・本計画をコミット同梱。#78–#82・#89・#90・#68・#71–#77 再編集禁止。

**完了条件:** #83 非採用揃い、#89・#90 未実装のまま、#78–#82 未クローズ。設計どおり **#83 と #64／#68 の同居表記を戻さない**（カード #68 は操作しない）。

---

### Task 2: verify

検索ルートはリポジトリ直下。次を **除外パス**とする: `docs/superpowers/specs/2026-11-30-*-defer*.md`、`docs/superpowers/plans/2026-11-30-*-defer*.md`、`docs/superpowers/plans/2026-11-27-phase39-realtime-collab.md`（実装史料。Task 1 対象外）、`.claude/`、`node_modules/`、`client/.next/`。

1. `rg` 否定（ヒットしたら失敗。パスは上記除外）:
   - `#78–#83` または `#78-#83`
   - `jkcejsb6ka` と `items/83` の同居（同一ファイル）
   - `未実装の見送りはメール配信 #89・ミュート #90・ポーリング #83`
   - `未実装の見送りは #89・#90・#83`
   - `ポーリング（#83）は未実装`
   - `未実装の見送り [#83]` / `未実装の見送り.*#83`（share-setup 導入のリンク形含む）
   - `ポーリング [#83](`（AQ／AR 前提の未クローズ列挙）
   - `コメントのリアルタイム化・ポーリングは非目標（#83）`（クローズ語無しの旧文）
2. `rg`／目視の**肯定**（各ファイルに #83 の **非採用** または **クローズ** があること。無ければ失敗）:
   - `docs/specifications/features.md`（40.8 と 41.4。defer 設計パスも）
   - `ROADMAP.md`（Phase 39 の `[x] **コメントのリアルタイム同期**` 行）
   - `docs/architecture/overview.md`（Phase 38 と Phase 39 の両方。Phase 39 は `#78–#82` と #83 クローズが分離）
   - `docs/setup/share-setup.md`
   - `docs/testing/browser-test-cases.md`（AQ と AR）
   - `docs/README.md`
   - Phase 38／39 親設計の #83 行
3. `cd client && npm run verify`。
