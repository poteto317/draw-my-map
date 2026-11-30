# Phase 38 見送り #72: コメント編集・リッチ機能 — Implementation Plan

> **For agentic workers:** 文書のみ。コミットは commit-ja。worktree 不使用。ブランチ `docs/phase38-comment-rich-defer`。

**Goal:** #72 を非採用として文書正本化し、コメントの編集・入れ子返信・リアクション・添付・Markdown 描画を実装しないことを明記する。

**Architecture:** コード変更なし。設計どおり docs / ROADMAP のみ。

**Tech Stack:** Markdown

**設計:** `docs/superpowers/specs/2026-11-30-phase38-comment-rich-defer-design.md`

**知見:** L-203（`docs/specifications/features.md` / `ROADMAP.md` / phase38 親設計 / `docs/architecture/overview.md` / `docs/setup/share-setup.md` / `docs/testing/browser-test-cases.md` の AQ / 必要なら `docs/README.md` を同変更で追随）。

## Global Constraints

- コード・テスト・DDL を変えない。振る舞い変更なし。
- 「非採用」と明記（#69 の実装済みクローズと同型にしない）。
- URL ホストは `ajs5phscdq`（本カードで直すのは #72 行。他見送り番号の旧ホストは範囲外）。
- **現行維持**: スレッド＋1 段返信のみ、本文はプレーンテキスト、編集 UI・リアクション・添付・Markdown 描画は追加しない。
- コメントの正本は **サーバー D1・共有マップ限定**。098（通知）をコメント正本の決定主体として書かない。
- **非目標（本カード）**: #73–#77 のクローズ、098 の再実装、メール（#89）等。かんばん Done 更新はリポジトリ外（対象外）。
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
1. `docs/specifications/features.md` — 40 章非目標（40.8）の #72（編集・入れ子返信・リアクション・添付・Markdown 描画）を **非採用クローズ** と明記（URL `ajs5phscdq`）。40.2 の「編集」「表示」行の #72 参照も同ホスト・非採用に揃える。章冒頭の「次は見送り #72 以降」等があれば「次は #73 以降」へ。**#73–#77 の行は触らない。**
2. `ROADMAP.md` — `#64–#71` 型で新行を追加:  
   `- [x] **コメントの編集・入れ子返信・リアクション・添付・Markdown 描画**（かんばん #72）— 非採用クローズ。コード変更なし（文書正本化）。`  
   （#71 行の直後など Phase 38 見送りの並びが自然な位置）。現在地・Phase 38 要約を「次の見送りは #73 以降」にし、#89・#90（必要なら #83）は未実装のまま残す。
3. `docs/architecture/overview.md` — Phase 38 非目標に #72 非採用を足す（L-203）。
4. `docs/setup/share-setup.md`・`docs/testing/browser-test-cases.md` の **AQ 前提の見送り叙述**を #72 非採用クローズに揃える。必要なら `docs/README.md` も「次は #72」→「次は #73 以降」へ。
5. 親設計 `docs/superpowers/specs/2026-11-27-phase38-comments-design.md` の見送り **#72 行のみ**をクローズ表記にし、URL ホストを `ajs5phscdq` へ直す（#73–#77・他行は本カードでは触らない）。
6. 本設計・本計画をコミットに含める。**過去 defer 設計・計画は触らない。**

**完了条件:** 上記正本に #72 非採用が揃い、#73–#77 を誤クローズしていない。

---

### Task 2: verify

**Steps:**
1. `rg`（先）パターン例: `次は見送り #72` / `次の未完了は見送り #72` / `次の見送りは #72` / `#72` で未クローズの見送り叙述 / 親設計・正本 docs 内の `jkcejsb6ka` かつ `#72` / `編集・入れ子` で非採用未記載。  
   **除外（ヒットして合格）:** `docs/superpowers/{plans,specs}/2026-11-30-*-defer*.md`（本設計・本計画を含む）。  
   判定: 正本 docs で #72 未クローズゼロ。現行「1 段返信・プレーンテキスト」叙述と矛盾しない。
2. `cd client && npm run verify`（最終。直したら再実行）。

**完了条件:** rg 判定合格かつ verify 成功。
