# Phase 38 見送り #73: view リンクでのコメント閲覧 — Implementation Plan

> **For agentic workers:** 文書のみ。コミットは commit-ja。worktree 不使用。ブランチ `docs/phase38-view-comments-defer`。

**Goal:** #73 を非採用として文書正本化し、view リンクでのコメント閲覧・投稿・通知 UI を実装しないことを明記する。

**Architecture:** コード変更なし。設計どおり docs / ROADMAP のみ。

**Tech Stack:** Markdown

**設計:** `docs/superpowers/specs/2026-11-30-phase38-view-comments-defer-design.md`

**知見:** L-203（`docs/specifications/features.md` / `ROADMAP.md` / phase38 親設計 / `docs/architecture/overview.md` / `docs/setup/share-setup.md` / `docs/testing/browser-test-cases.md` の AQ / 必要なら `docs/README.md` を同変更で追随）。

## Global Constraints

- コード・テスト・DDL を変えない。振る舞い変更なし。
- 「非採用」と明記（#69 の実装済みクローズと同型にしない）。
- URL ホストは `ajs5phscdq`（本カードで直すのは #73 行。他見送り番号の旧ホストは範囲外）。
- **現行維持**: view リンクではコメント／通知 UI 未マウント・コメント API 404。コメントは comment リンクまたは所有者シェルのみ。
- コメントの正本は **サーバー D1・共有マップ限定**。view 公開範囲をコメント本文まで広げない。
- **非目標（本カード）**: #74–#77 のクローズ、**#71・#72 の再クローズ**、098 の再実装、メール（#89）等。かんばん Done 更新はリポジトリ外（対象外）。
- 最終に `cd client && npm run verify`。

---

### Task 1: docs

**Files:**
- `docs/specifications/features.md`
- `ROADMAP.md`
- `docs/architecture/overview.md`
- `docs/setup/share-setup.md`
- `docs/testing/browser-test-cases.md`（AQ）
- `docs/README.md`（必要時）
- `docs/superpowers/specs/2026-11-27-phase38-comments-design.md`

**Steps:**
1. `docs/specifications/features.md` — 40 章非目標（40.8）の #73（view リンクでのコメント閲覧・通知 UI）を **非採用クローズ** と明記（URL `ajs5phscdq`）。章冒頭の「次は見送り #73 以降」等があれば「次は #74 以降」へ。**#74–#77 の行は触らない。**
2. `ROADMAP.md` — `#71`/`#72` 型で新行を追加:  
   `- [x] **閲覧リンク（view）でのコメント閲覧**（かんばん #73）— 非採用クローズ。コード変更なし（文書正本化）。`  
   （#72 行の直後など Phase 38 見送りの並びが自然な位置）。現在地・Phase 38 要約（括弧内の「view リンクでの閲覧」含む）を「次の見送りは #74 以降」にし、**長文の「#71/#72 は非採用で文書正本化済み」へ #73 を追記**する。**098 行の「他の見送りは #73〜#77」を「#74〜#77（#71–#73 は非採用クローズ）」へ直す**。#89・#90（必要なら #83）は未実装のまま残す。
3. `docs/architecture/overview.md` — Phase 38 非目標に #73 を「view リンクでのコメント閲覧・投稿・通知 UI（非採用クローズ）」で足す（L-203）。
4. `docs/setup/share-setup.md` — #73 箇条書きを **features 40.8 と同型**（「view リンクでのコメント閲覧・通知 UI」＋非採用クローズ）にし、**導入文「見送り #73–#77」を「#74–#77」へ進め #73 を非採用列挙へ移す**。`docs/testing/browser-test-cases.md` の AQ 前提は、#71/#72 と同型で「見送りのうち … 非採用クローズ済み」へ **#73 を移し**、**残りを #74〜#77** 起点にする。必要なら `docs/README.md` も「次は #73」→「次は #74 以降」へ。
5. 親設計 `docs/superpowers/specs/2026-11-27-phase38-comments-design.md` の見送り **#73 行のみ**を、設計「文書更新 4」の全文雛形どおりに置き換え（リンク・非採用三者・defer 設計パス・ホスト `ajs5phscdq`）。#74–#77・他行は触らない。
6. 本設計・本計画をコミットに含める。**過去 defer 設計・計画は触らない。#71・#72 のクローズ行は再編集しない。**

**完了条件:** 上記正本に #73 非採用が揃い、#74–#77 を誤クローズしておらず、#71・#72 行を再クローズしていない。

---

### Task 2: verify

**Steps:**
1. `rg`（先）パターン例: `次は見送り #73` / `次の未完了は見送り #73` / `次の見送りは #73` / `見送り #73–#77` / `#73〜#77` / `残り（#73` / 親設計・正本 docs 内の `jkcejsb6ka` かつ `#73`。  
   **除外（ヒットして合格）:** `docs/superpowers/{plans,specs}/2026-11-30-*-defer*.md`（本設計・本計画を含む）、現行振る舞いの説明文（「view リンクではコメント不可」等の維持叙述）。  
   判定: 正本 docs で #73 を未クローズの見送りとして残す叙述がゼロ。
2. `cd client && npm run verify`（最終。直したら再実行）。

**完了条件:** rg 判定合格かつ verify 成功。
