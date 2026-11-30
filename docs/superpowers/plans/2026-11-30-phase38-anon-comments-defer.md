# Phase 38 見送り #74: 未ログイン（匿名）コメント投稿 — Implementation Plan

> **For agentic workers:** 文書のみ。コミットは commit-ja。worktree 不使用。ブランチ `docs/phase38-anon-comments-defer`。

**Goal:** #74 を非採用として文書正本化し、未ログイン（匿名）でのコメント投稿・通知受信を実装しないことを明記する。

**Architecture:** コード変更なし。設計どおり docs / ROADMAP のみ。

**Tech Stack:** Markdown

**設計:** `docs/superpowers/specs/2026-11-30-phase38-anon-comments-defer-design.md`

**知見:** L-203（`docs/specifications/features.md` / `ROADMAP.md` / phase38 親設計 / `docs/architecture/overview.md` / `docs/setup/share-setup.md` / `docs/testing/browser-test-cases.md` の AQ / `docs/README.md` を同変更で追随）。

## Global Constraints

- コード・テスト・DDL を変えない。振る舞い変更なし。
- 「非採用」と明記（#69 の実装済みクローズと同型にしない）。
- URL ホストは `ajs5phscdq`（本カードで直すのは #74 行。他見送り番号の旧ホストは範囲外）。
- **現行維持**: 一覧閲覧はログイン不要、投稿・返信・解決・削除は Google ログイン必須。匿名・自己申告名の投稿は追加しない。通知受信もログイン必須。
- コメントの正本は **サーバー D1・共有マップ限定**。
- **非目標（本カード）**: #75–#77 のクローズ、**#71–#73 の再クローズ**、098 の再実装、メール（#89）等。かんばん Done 更新はリポジトリ外（対象外）。
- 最終に `cd client && npm run verify`。

---

### Task 1: docs

**Files:**
- `docs/specifications/features.md`
- `ROADMAP.md`
- `docs/architecture/overview.md`
- `docs/setup/share-setup.md`
- `docs/testing/browser-test-cases.md`（AQ）
- `docs/README.md`
- `docs/superpowers/specs/2026-11-27-phase38-comments-design.md`

**Steps:**
1. `docs/specifications/features.md` — (a) 章冒頭 Phase 38 表（約 97 行）の「次は見送り #74 以降」→「#75 以降」。(b) 40.8 の #74 行を #71–#73 同型で全文置換:  
   `- 未ログイン（匿名）投稿・通知受信（[#74](https://scrum-board-ajs5phscdq-an.a.run.app/items/74?project=5)）— **非採用**（かんばん #74 クローズ）。投稿・返信・解決・削除と通知受信は Google ログイン必須のまま。設計は \`docs/superpowers/specs/2026-11-30-phase38-anon-comments-defer-design.md\``  
   **#75–#77 の行は触らない。**
2. `ROADMAP.md` — #73 行の直後に追加:  
   `- [x] **未ログイン（匿名）でのコメント投稿**（かんばん #74）— 非採用クローズ。コード変更なし（文書正本化）。`  
   53 行長文: 「コメントのローカル保存・書き出し（#71）、…閲覧（#73）は非採用で文書正本化済み」へ **「、未ログイン（匿名）でのコメント投稿（#74）」を追記**し、「は非採用で文書正本化済み」の直前に #74 が並ぶ形にする。括弧内から「匿名投稿・」を除去し「次の見送りは #75 以降（ノードへの移動・ID 再利用の検出・監査ログ。…）」。55 行: `#71–#74`／`#75 以降`。098 行: 「#75〜#77（#71–#74 は非採用クローズ）」。**最終更新**の日付を今日に更新。#89・#90・#83 は未実装のまま。
3. `docs/architecture/overview.md` — Phase 38 非目標に #74「未ログイン（匿名）投稿・通知受信（非採用クローズ）」を足す。
4. `docs/setup/share-setup.md` — #74 箇条書きを features 40.8 と同型（匿名投稿・通知受信＋非採用クローズ）にし、導入文「#74–#77」→「#75–#77」、#74 を非採用列挙へ。
5. `docs/testing/browser-test-cases.md` — AQ 前提で #74 を非採用済みへ移し残り #75〜#77。
6. `docs/README.md` — **必須**: 「#71–#74 非採用」「次は #75 以降」、#74 語彙は「匿名投稿・通知受信」。
7. 親設計の **#74 行のみ**を設計「文書更新 4」の全文雛形どおり（ホスト `ajs5phscdq`）。#75–#77・他行は触らない。
8. 本設計・本計画をコミットに含める。**過去 defer・#71–#73 クローズ行は再編集しない。**

**完了条件:** 正本に #74 非採用が揃い、#75–#77 を誤クローズせず、#71–#73 を再クローズしていない。

---

### Task 2: verify

**Steps:**
1. `rg` 例: `次は見送り #74` / `次の見送りは #74` / `見送り #74–#77` / `#74〜#77` / `残り（#74` / `匿名投稿・ノードへの移動` / `#71–#73 非採用`（#74 未反映） / 正本の `jkcejsb6ka` かつ `#74`。  
   追加確認: `features.md` 40.8 の #74 行に `非採用` と defer 設計パスがあること。ROADMAP 53 行に「（#74）」が非採用列挙に含まれること。  
   **除外:** `docs/superpowers/{plans,specs}/2026-11-30-*-defer*.md`、現行「未ログインは書込み不可」の維持叙述。  
   判定: 正本で #74 未クローズ見送り叙述ゼロ。
2. `cd client && npm run verify`。

**完了条件:** rg 合格かつ verify 成功。
