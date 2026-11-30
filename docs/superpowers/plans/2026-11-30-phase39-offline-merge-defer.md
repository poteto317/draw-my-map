# Phase 39 見送り #78: 長時間オフラインの完全マージ — Implementation Plan

> **For agentic workers:** 文書のみ。ブランチ `docs/phase39-offline-merge-defer`。設計: `docs/superpowers/specs/2026-11-30-phase39-offline-merge-defer-design.md`

**Goal:** #78 を非採用として文書正本化し、長時間オフライン編集の完全マージを実装しないことを明記する（2 分以内 Yjs 再同期／2 分超脱落を維持）。

**知見:** L-203（features / ROADMAP / overview / share-setup / browser-test-cases AR / README / Phase 39 親設計）

## Global Constraints

- コード・DDL・API・MapDocument・DO／Yjs 不変。「非採用」明記。ホスト `ajs5phscdq`（#78 行のみ。#79–#82 の誤ホストは触らない）。
- **現行維持**: 切断中入力ブロック、2 分以内再同期、2 分超脱落・再参加。
- **非目標**: #79–#82 クローズ、#66／#68／#83 再クローズ、#89／#90 クローズまたは実装、099／100 再実装。かんばん Done 対象外。
- 最終 `cd client && npm run verify`。

---

### Task 1: docs

**Files:** `docs/specifications/features.md`, `ROADMAP.md`, `docs/architecture/overview.md`, `docs/setup/share-setup.md`, `docs/testing/browser-test-cases.md`, `docs/README.md`, `docs/superpowers/specs/2026-11-27-phase39-realtime-collab-design.md`

**Steps:**
1. `features.md` — **41.1** 再接続を設計の固定置換文へ。**41.4** の #78 行を設計どおり（ホスト修正は #78 のみ。41 章冒頭は触らない）。
2. `ROADMAP.md` — **#83 行の直後**に `#78` 非採用行。設計どおり 54・55・536 行を置換。最終更新今日。
3. `overview.md` — `#78–#82` を **#78 クローズ**と **#79–#82 見送り**に分割（「見送り」語を落とさない）。
4. `share-setup.md` — Phase 39 箇条の #78 を設計の一行雛形へ。
5. AR — 前提を設計どおり分割。AR-04 期待を設計の固定文へ。
6. `README.md` **必須** — 104 行付近に設計どおり追記。93 行は任意。
7. Phase 39 親 — 見送り #78 を設計の全文雛形へ。決めたこと 12・§2・§15 追随。
8. 本設計・本計画をコミット同梱。#79–#82・#89・#90・#66・#68・#83 再編集禁止。

**完了条件:** #78 非採用揃い、#79–#82 未クローズ、短時間再接続方針を壊さない。

---

### Task 2: verify

検索ルートはリポジトリ直下。次を **除外パス**とする: `docs/superpowers/specs/2026-11-30-*-defer*.md`、`docs/superpowers/plans/2026-11-30-*-defer*.md`、`docs/superpowers/plans/2026-11-27-phase39-realtime-collab.md`（実装史料）、`.claude/`、`node_modules/`、`client/.next/`。

1. `rg` 否定（ヒットしたら失敗。パスは上記除外）:
   - `#78–#82` または `#78-#82`（クローズ分割前の同居。#78 クローズ後は `#79–#82` と分離表記）
   - `jkcejsb6ka` と `items/78` の同居（同一ファイル）
   - `見送り（#78` の未クローズ列挙（Phase 39 導入の「未実装」扱い）
   - `長時間オフラインの完全マージ（[#78](` で「非採用」語が無い行（41.4）
2. `rg`／目視の**肯定**（設計固定文の部分一致。無ければ失敗）:
   - `features.md` 41.1: `長時間オフラインの完全マージは [#78](` と `非採用クローズ` が同一箇条。41.4: `— **非採用**（かんばん #78 クローズ）` と `phase39-offline-merge-defer-design.md`
   - `ROADMAP.md`: `[x] **長時間オフラインの完全マージ**`。54/55/536 相当に `#78` 非採用／クローズと残り `#79–#82`（`#78–#82` 未分割禁止は否定側）
   - `overview.md`: `#79–#82` と「見送り」および #78 の非採用／クローズ
   - `share-setup.md`: `items/78` と `非採用クローズ` と `phase39-offline-merge-defer-design.md`
   - `browser-test-cases.md` AR 前提: `#78` 非採用クローズ済みと `#79–#82`。AR-04: `非採用クローズ`＋`items/78`
   - `README.md`: `Phase 39 は 099・100 完了（#78・#83 非採用クローズ済み。未実装の見送りは #79–#82）`（または同義で #78/#83 クローズと #79–#82）
   - Phase 39 親: 見送りリストに `— **クローズ**（非採用`＋`items/78`。決めたこと 12・§2・§15 に #78 のクローズ／非採用
3. `cd client && npm run verify`。
