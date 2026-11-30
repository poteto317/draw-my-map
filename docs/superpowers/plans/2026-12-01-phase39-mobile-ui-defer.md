# Phase 39 見送り #80: モバイル専用 UI — Implementation Plan

> **For agentic workers:** 文書のみ。ブランチ `docs/phase39-mobile-ui-defer`。設計: `docs/superpowers/specs/2026-12-01-phase39-mobile-ui-defer-design.md`

**Goal:** #80 を非採用として文書正本化し、共同編集向けモバイル専用 UI を実装しないことを明記する（レスポンシブ Web は維持）。

**知見:** L-203（features 41.4 / ROADMAP / overview / share-setup / browser-test-cases AR / README / Phase 39 親設計 §2・§15）

## Global Constraints

- コード・DDL・API・MapDocument・DO／Yjs 不変。「非採用」明記。ホスト `ajs5phscdq`（#80 行のみ。#81–#82 の誤ホストは触らない）。
- **現行維持**: 共同編集 UI のレスポンシブ表示。モバイル専用分岐なし。
- **非目標**: #81–#82 クローズ、#66／#68／#78／#79／#83 再クローズ、#89／#90 クローズまたは実装、099／100 再実装。かんばん Done 対象外。
- 最終 `cd client && npm run verify`。

---

### Task 1: docs

**Files:** `docs/specifications/features.md`, `ROADMAP.md`, `docs/architecture/overview.md`, `docs/setup/share-setup.md`, `docs/testing/browser-test-cases.md`, `docs/README.md`, `docs/superpowers/specs/2026-11-27-phase39-realtime-collab-design.md`

**Steps:**
1. `features.md` — **41.4** の #80 行を設計の固定全文へ（ホスト修正は #80 のみ）。
2. `ROADMAP.md` — **#79 行の直後**に `#80` 非採用行。設計どおり 54・55・536 行を置換。最終更新今日。
3. `overview.md` — `#80–#82 見送り` を **#80 クローズ**と **#81–#82 見送り**に分割。
4. `share-setup.md` — Phase 39 箇条の #80 を設計の一行雛形へ。
5. AR — 前提を設計どおり分割。
6. `README.md` **必須** — 104 行付近を設計どおり置換。
7. Phase 39 親 — 見送り #80 を設計の全文雛形へ。§2・§15 追随。
8. 本設計・本計画をコミット同梱。#81–#82・#89・#90・#66・#68・#78・#79・#83 再編集禁止。

**完了条件:** #80 非採用揃い、#81–#82 未クローズ、レスポンシブ方針を壊さない。

---

### Task 2: verify

検索ルートはリポジトリ直下。次を **除外パス**とする: `docs/superpowers/specs/2026-*-defer*.md`、`docs/superpowers/plans/2026-*-defer*.md`、`docs/superpowers/plans/2026-11-27-phase39-realtime-collab.md`（実装史料）、`.claude/`、`node_modules/`、`client/.next/`。

1. `rg` 否定（ヒットしたら失敗。パスは上記除外）:
   - `#80–#82` 同居の未分割表記（#80 クローズ後は `#81–#82` と分離）
   - `jkcejsb6ka` と `items/80` の同居（同一ファイル）
   - `モバイル専用 UI（[#80](` で「非採用」語が無い行（41.4・share-setup）
2. `rg`／目視の**肯定**（設計固定文の部分一致。無ければ失敗）:
   - `features.md` 41.4: `phase39-mobile-ui-defer-design.md` と `— **非採用**（かんばん #80 クローズ）`
   - `ROADMAP.md`: `[x] **モバイル専用 UI**` と残り `#81–#82`
   - `overview.md`: `#81–#82` と「見送り」および #80 の非採用／クローズ
   - `share-setup.md`: `items/80` と `非採用クローズ`
   - `browser-test-cases.md` AR 前提: `#80` 非採用クローズ済みと `#81–#82`
   - `README.md`: `#78・#79・#80・#83 非採用クローズ済み。未実装の見送りは #81–#82`
   - Phase 39 親: 見送りリストに `— **クローズ**（非採用`＋`items/80`
3. `cd client && npm run verify`。