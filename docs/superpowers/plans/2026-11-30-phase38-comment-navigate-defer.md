# Phase 38 見送り #75: コメント先ノードへの移動 — Implementation Plan

> **For agentic workers:** 文書のみ。コミットは commit-ja。worktree 不使用。ブランチ `docs/phase38-comment-navigate-defer`。

**Goal:** #75 を非採用として文書正本化し、コメントからのノードへ移動（中央表示・パン・折りたたみの自動展開）を実装しないことを明記する。

**Architecture:** コード変更なし。**Tech Stack:** Markdown  
**設計:** `docs/superpowers/specs/2026-11-30-phase38-comment-navigate-defer-design.md`  
**知見:** L-203（`docs/specifications/features.md` / `ROADMAP.md` / `docs/architecture/overview.md` / `docs/setup/share-setup.md` / `docs/testing/browser-test-cases.md` AQ / `docs/README.md` / 親設計 `2026-11-27-phase38-comments-design.md`）

## Global Constraints

- コード・テスト・DDL・API・MapDocument 不変。「非採用」明記。ホスト `ajs5phscdq`（#75 行のみ）。
- **現行維持**: 選択強調のみ。中央表示・パン・折りたたみの自動展開なし。所有者ダイアログに移動ボタンなし。
- **非目標**: #76–#77 クローズ、#71–#74 再クローズ、098 の再実装、メール（#89）等。かんばん Done 更新はリポジトリ外（対象外）。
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
1. `docs/specifications/features.md` — 章冒頭「次は見送り #75 以降」→「次は見送り #76 以降」。40.8:  
   `- コメントからノードへの移動（選択・中央表示・パン・折りたたみの自動展開。[#75](https://scrum-board-ajs5phscdq-an.a.run.app/items/75?project=5)）— **非採用**（かんばん #75 クローズ）。選択強調のみ。閲覧・所有者シェルとも。所有者ダイアログにノードへ移動ボタンなし。通知一覧は threadId フォーカスのみ（ノードへ移動しない）。設計は \`docs/superpowers/specs/2026-11-30-phase38-comment-navigate-defer-design.md\``  
   40.4「ノードの選択」の #75 を `ajs5phscdq` にし、行末を「（中央表示・パン・折りたたみの自動展開は [#75](https://scrum-board-ajs5phscdq-an.a.run.app/items/75?project=5) 非採用クローズ）」に揃える。40.7 所有者通知の #75 も同ホストで「非目標」→「非採用クローズ」と矛盾しない表記。**#76–#77 行は触らない。**
2. `ROADMAP.md` — #74 行直後に追加:  
   `- [x] **コメント先ノードへの移動**（かんばん #75）— 非採用クローズ。コード変更なし（文書正本化）。`  
   Phase 38 長文要約: 「、コメントからノードへの移動（#75）」を非採用列挙へ挿入し、括弧内「ノードへの移動・」を除去して「次の見送りは #76 以降（ID 再利用の検出・監査ログ。…）」。現在地の「#71–#74／#75 以降」→「#71–#75／#76 以降」。098 完了行の「他の見送りは #75〜#77」→「#76〜#77（#71–#75 は非採用クローズ）」。最終更新は今日。
3. `docs/architecture/overview.md` — Phase 38 非目標に #75「コメントからノードへの移動（選択・中央表示・パン・折りたたみの自動展開。非採用クローズ。選択強調のみ）」を足す（features 40.8 と同語彙）。
4. `docs/setup/share-setup.md` — 導入 #76–#77、#75 箇条を 40.8 同型で非採用クローズ。
5. `docs/testing/browser-test-cases.md` AQ — #75 を非採用済み、残り #76〜#77。
6. `docs/README.md` **必須** — `#71–#75`／`#76 以降`、語彙はノードへの移動。
7. 親設計 #75 行のみ設計雛形どおり。#76–#77 触らない。
8. 本設計・本計画をコミット同梱。#71–#74 再編集禁止。

**完了条件:** #75 非採用揃い、#76–#77 誤クローズなし、#71–#74 再クローズなし。

---

### Task 2: verify

1. `rg`: `次は見送り #75` / `次の見送りは #75` / `見送り #75–#77` / `#75〜#77` / `残り（#75` / `ノードへの移動・ID` / `#71–#74 非採用` / 正本 `jkcejsb6ka`+`items/75`。  
   追加: features 40.8 #75 に `非採用` と defer パス。ROADMAP 長文に #75 列挙。`docs/architecture/overview.md` に #75 非採用語彙。`docs/setup/share-setup.md` 導入が `#76`。`docs/README.md` が `#76 以降`。親設計 #75 が `クローズ`。AQ が `残り（#76`。  
   除外: `docs/superpowers/{plans,specs}/2026-11-30-*-defer*.md`、現行「選択強調のみ」維持叙述。
2. `cd client && npm run verify`。
