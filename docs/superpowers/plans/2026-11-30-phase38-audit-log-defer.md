# Phase 38 見送り #77: コメントの監査ログ・削除の取り消し — Implementation Plan

> **For agentic workers:** 文書のみ。ブランチ `docs/phase38-audit-log-defer`。設計: `docs/superpowers/specs/2026-11-30-phase38-audit-log-defer-design.md`

**Goal:** #77 を非採用として文書正本化し、コメント監査ログ・削除取り消しを実装しないことを明記する（物理削除維持）。

**知見:** L-203（features / ROADMAP / overview / share-setup / browser-test-cases AQ / README / 親設計見送り #77 行）

## Global Constraints

- コード・DDL・API・MapDocument 不変。「非採用」明記。ホスト `ajs5phscdq`（#77 行のみ）。
- **現行維持**: 物理削除のみ。履歴・復元なし。
- **非目標**: #71–#76 再クローズ、098 再実装、#81（Phase 39 共同編集監査）、メール（#89）等。親 §2／決めたこと 9 の叙述は残す（見送り行のみクローズ）。かんばん Done 対象外。
- 最終 `cd client && npm run verify`。

---

### Task 1: docs

**Files:** `docs/specifications/features.md`, `ROADMAP.md`, `docs/architecture/overview.md`, `docs/setup/share-setup.md`, `docs/testing/browser-test-cases.md`, `docs/README.md`, `docs/superpowers/specs/2026-11-27-phase38-comments-design.md`

**Steps:**
1. `features.md` — 章冒頭「次は見送り #77 以降」→「#71–#77 非採用クローズ済み（残りは #89・#90・#83）」。40.8:  
   `- コメントの監査ログ・削除の取り消し（[#77](https://scrum-board-ajs5phscdq-an.a.run.app/items/77?project=5)）— **非採用**（かんばん #77 クローズ）。物理削除のみ。設計は \`docs/superpowers/specs/2026-11-30-phase38-audit-log-defer-design.md\``
2. `ROADMAP.md` — #76 行直後に `#77` 非採用行。長文へ「、コメントの監査ログ・削除の取り消し（#77）」挿入、括弧「監査ログ。」除去。「次の未実装の見送りはメール配信 #89・ミュート #90・ポーリング #83（#71–#77 は非採用クローズ）」へ（「未実装のまま」を残す）。現在地 `#71–#77`。098「他の見送りはメール配信 #89・ミュート #90・ポーリング #83（未実装のまま。#71–#77 は非採用クローズ）」。最終更新今日。
3. `overview.md` — Phase 38 非目標に #77「コメントの監査ログ・削除の取り消し（非採用クローズ。物理削除のみ）」（#81 と混同しない）。
4. `share-setup.md` — 導入から #77 を外し（残り #89・#90・#83）、#77 を非採用列挙＋箇条を 40.8 同型。
5. AQ — #77 を非採用済み、残り #89・#90・#83。
6. `README.md` **必須** — `#71–#77`、次は #89 等。
7. 親設計見送り #77 行のみ雛形どおり。§2／決めたこと 9 叙述は触らない。
8. 本設計・本計画をコミット同梱。#71–#76 再編集禁止。

**完了条件:** #77 非採用揃い、#71–#76 再クローズなし、#81 と混同しない。

---

### Task 2: verify

1. `rg`: `次は見送り #77` / `次の見送りは #77` / `見送り #77、`（導入で単独の未クローズ） / `残り（#77` / `#71–#76 非採用` / `jkcejsb6ka`+`items/77` / `監査ログ。メール`（括弧残存）。features 40.8 #77 に非採用＋defer パス。overview・share-setup・README・親・AQ 追随。  
   除外: `2026-11-30-*-defer*.md`、親 §2／決めたこと 9 の物理削除叙述、Phase 39 #81 監査ログ。
2. `cd client && npm run verify`。
