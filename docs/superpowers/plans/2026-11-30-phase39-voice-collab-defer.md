# Phase 39 見送り #79: 音声の同時編集チャネル — Implementation Plan

> **For agentic workers:** 文書のみ。ブランチ `docs/phase39-voice-collab-defer`。設計: `docs/superpowers/specs/2026-11-30-phase39-voice-collab-defer-design.md`

**Goal:** #79 を非採用として文書正本化し、共同編集セッション上の音声チャネルを実装しないことを明記する（単独編集の Phase 36 音声入力は維持）。

**知見:** L-203（features 41.4 / ROADMAP / overview / share-setup / browser-test-cases AR / README / Phase 39 親設計 §2・§15）

## Global Constraints

- コード・DDL・API・MapDocument・DO／Yjs 不変。「非採用」明記。ホスト `ajs5phscdq`（#79 行のみ。#80–#82 の誤ホストは触らない）。
- **現行維持**: 共同編集中の音声 start 拒否（inventory E5・`collabVoiceBlocked`）。
- **非目標**: #80–#82 クローズ、#66／#68／#78／#83 再クローズ、#89／#90 クローズまたは実装、099／100 再実装。かんばん Done 対象外。
- 最終 `cd client && npm run verify`。

---

### Task 1: docs

**Files:** `docs/specifications/features.md`, `ROADMAP.md`, `docs/architecture/overview.md`, `docs/setup/share-setup.md`, `docs/testing/browser-test-cases.md`, `docs/README.md`, `docs/superpowers/specs/2026-11-27-phase39-realtime-collab-design.md`

**Steps:**
1. `features.md` — **41.4** でポインタ軌跡を分離し、#79 行を設計の固定全文へ（ホスト修正は #79 のみ）。
2. `ROADMAP.md` — **#78 行の直後**に `#79` 非採用行。設計どおり 54・55・536 行を置換。最終更新今日。
3. `overview.md` — `#79–#82 見送り` を **#79 クローズ**と **#80–#82 見送り**に分割（「見送り」語を落とさない）。
4. `share-setup.md` — Phase 39 箇条の #79 を設計の一行雛形へ。
5. AR — 前提を設計どおり分割。**AR-07** を新設し期待を設計の固定文へ。
6. `README.md` **必須** — 104 行付近を設計どおり置換。93 行は任意。
7. Phase 39 親 — 見送り #79 を設計の全文雛形へ。§2・§15 追随。
8. 本設計・本計画をコミット同梱。#80–#82・#89・#90・#66・#68・#78・#83 再編集禁止。

**完了条件:** #79 非採用揃い、#80–#82 未クローズ、Phase 36 音声入力方針を壊さない。

---

### Task 2: verify

検索ルートはリポジトリ直下。次を **除外パス**とする: `docs/superpowers/specs/2026-11-30-*-defer*.md`、`docs/superpowers/plans/2026-11-30-*-defer*.md`、`docs/superpowers/plans/2026-11-27-phase39-realtime-collab.md`（実装史料）、`.claude/`、`node_modules/`、`client/.next/`。

1. `rg` 否定（ヒットしたら失敗。パスは上記除外）:
   - `#79–#82` または `#79-#82`（#79 クローズ後は `#80–#82` と分離表記）
   - `jkcejsb6ka` と `items/79` の同居（同一ファイル）
   - `音声の同時編集チャネル（[#79](` で「非採用」語が無い行（41.4・share-setup）
   - `見送り（#79` の未クローズ列挙（Phase 39 導入の「未実装」扱い）
2. `rg`／目視の**肯定**（設計固定文の部分一致。無ければ失敗）:
   - `features.md` 41.4: `音声の同時編集チャネル（[#79](` と `— **非採用**（かんばん #79 クローズ）` と `phase39-voice-collab-defer-design.md`
   - `ROADMAP.md`: `[x] **音声の同時編集チャネル**`。54/55/536 相当に `#79` 非採用／クローズと残り `#80–#82`
   - `overview.md`: `#80–#82` と「見送り」および #79 の非採用／クローズ
   - `share-setup.md`: `items/79` と `非採用クローズ` と `phase39-voice-collab-defer-design.md`
   - `browser-test-cases.md` AR 前提: `#79` 非採用クローズ済みと `#80–#82`。AR-07: `非採用クローズ`＋`items/79`
   - `README.md`: `Phase 39 は 099・100 完了（#78・#79・#83 非採用クローズ済み。未実装の見送りは #80–#82）`
   - Phase 39 親: 見送りリストに `— **クローズ**（非採用`＋`items/79`。§2・§15 に #79 のクローズ／非採用
3. `cd client && npm run verify`。