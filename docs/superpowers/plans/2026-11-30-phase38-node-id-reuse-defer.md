# Phase 38 見送り #76: ノード ID 再利用の検出 — Implementation Plan

> **For agentic workers:** 文書のみ。コミットは commit-ja。worktree 不使用。ブランチ `docs/phase38-node-id-reuse-defer`。

**Goal:** #76 を非採用として文書正本化し、ID 再利用の検出・自動切り離しを実装しないことを明記する。

**Architecture:** コード変更なし。**Tech Stack:** Markdown  
**設計:** `docs/superpowers/specs/2026-11-30-phase38-node-id-reuse-defer-design.md`  
**知見:** L-203（`docs/specifications/features.md` / `ROADMAP.md` / `docs/architecture/overview.md` / `docs/setup/share-setup.md` / `docs/testing/browser-test-cases.md` AQ / `docs/README.md` / 親設計見送り #76 行）

## Global Constraints

- コード・DDL・API・MapDocument 不変。「非採用」明記。ホスト `ajs5phscdq`（#76 行のみ）。
- **現行維持**: `node_label_snapshot` 併記のみ。検出・自動切り離しなし。
- **非目標**: #77 クローズ、#71–#75 再クローズ、098 再実装、メール（#89）等。親 §2／§5.4 の叙述的非目標 bullet は現行維持のまま残す（見送りリスト #76 行のみクローズ。#71–#75 同型）。かんばん Done 対象外。
- 最終 `cd client && npm run verify`。

---

### Task 1: docs

**Files:**
- `docs/specifications/features.md`
- `ROADMAP.md`
- `docs/architecture/overview.md`
- `docs/setup/share-setup.md`
- `docs/testing/browser-test-cases.md`
- `docs/README.md`
- `docs/superpowers/specs/2026-11-27-phase38-comments-design.md`

**Steps:**
1. `features.md` — 章冒頭「次は見送り #76 以降」→「次は見送り #77 以降」。40.8:  
   `- ノード ID の再利用の検出（[#76](https://scrum-board-ajs5phscdq-an.a.run.app/items/76?project=5)）— **非採用**（かんばん #76 クローズ）。検出・自動切り離しはしない。\`node_label_snapshot\` 併記のみ。設計は \`docs/superpowers/specs/2026-11-30-phase38-node-id-reuse-defer-design.md\``  
   40.5: 「検出は [#76](jkcejsb6ka…)」→「検出は行わない（[#76](https://scrum-board-ajs5phscdq-an.a.run.app/items/76?project=5) 非採用クローズ）」。**#77 行は触らない。**
2. `ROADMAP.md` — #75 行直後:  
   `- [x] **コメント先ノード ID の再利用の検出**（かんばん #76）— 非採用クローズ。コード変更なし（文書正本化）。`  
   長文へ「、コメント先ノード ID の再利用の検出（#76）」挿入、括弧「ID 再利用の検出・」除去、「次の見送りは #77 以降（監査ログ。…）」。現在地 `#71–#76`／`#77 以降`。098「他の見送りは #77（#71–#76 は非採用クローズ）」。最終更新今日。
3. `docs/architecture/overview.md` — Phase 38 非目標に「ノード ID の再利用の検出（#76 非採用クローズ。検出・自動切り離しはせず `node_label_snapshot` 併記のみ）」を足す（40.8 同語彙）。
4. `docs/setup/share-setup.md` — 導入を見送り #77（＋#89/#90/#83）、#76 を非採用列挙へ。箇条を 40.8 同型（非採用クローズ・併記のみ）。
5. `docs/testing/browser-test-cases.md` AQ — #76 非採用済み、残り #77。
6. `docs/README.md` **必須** — `#71–#76` 非採用、「次の見送りは #77 以降」。
7. 親設計 **見送りリスト #76 行のみ**を設計雛形どおり。§2／§5.4 叙述 bullet は触らない。#77 触らない。
8. 本設計・本計画をコミット同梱。#71–#75 再編集禁止。

**完了条件:** #76 非採用揃い、#77 誤クローズなし、#71–#75 再クローズなし。

---

### Task 2: verify

1. `rg`: `次は見送り #76` / `次の見送りは #76` / `見送り #76–#77` / `#76〜#77` / `残り（#76` / `ID 再利用の検出・監査` / `#71–#75 非採用` / `jkcejsb6ka`+`items/76` / `検出は \[#76\]`。features 40.8 に非採用＋defer パス。overview・share-setup・README・親見送り行・AQ 追随。  
   除外: `docs/superpowers/{plans,specs}/2026-11-30-*-defer*.md`、現行 snapshot 併記の維持叙述、親 §2／§5.4 の叙述的非目標（意図的に残す）。
2. `cd client && npm run verify`。
