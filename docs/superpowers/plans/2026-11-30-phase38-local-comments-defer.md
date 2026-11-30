# Phase 38 見送り #71: ローカルコメント保存 — Implementation Plan

> **For agentic workers:** 文書のみ。コミットは commit-ja。worktree 不使用。ブランチ `docs/phase38-local-comments-defer`。

**Goal:** #71 を非採用として文書正本化し、ローカル保存・書き出しを実装しないことを明記する。

**Architecture:** コード変更なし。設計どおり docs / ROADMAP のみ。

**Tech Stack:** Markdown

**設計:** `docs/superpowers/specs/2026-11-30-phase38-local-comments-defer-design.md`

**知見:** L-203（`docs/specifications/features.md` / `ROADMAP.md` / phase38 親設計 / `docs/architecture/overview.md` / `docs/setup/share-setup.md` / `docs/testing/browser-test-cases.md` の AQ / 必要なら `docs/README.md` を同変更で追随）。

## Global Constraints

- コード・テスト・DDL を変えない。振る舞い変更なし。
- 「非採用」と明記（#69 の実装済みクローズと同型にしない）。
- URL ホストは `ajs5phscdq`（本カードで直すのは #71 行。他見送り番号の旧ホストは範囲外）。
- **未共有マップ・ローカルだけのノードへのコメント**（親設計 §2／features 40.8 の別非目標）は新規範囲にも追随変更にもしない。
- JSON・OPML・画像の書き出しは **現行どおり MapDocument のみ**（コメント本文・スレッドを含めない）を維持する叙述にする。
- コメントの正本は **サーバー D1・共有マップ限定**。098（通知）をコメント正本の決定主体として書かない。
- **非目標（本カード）**: #72–#77 のクローズ、098 の再実装、メール（#89）等。かんばん Done 更新はリポジトリ外（対象外）。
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
1. `docs/specifications/features.md` — 40 章非目標（40.8）の #71（ローカル保存・JSON・OPML・画像への書き出し）を **非採用クローズ** と明記（URL `ajs5phscdq`）。章冒頭の「次は見送り #71 以降」等があれば「次は #72 以降」へ。**未共有マップ・ローカルだけのノード**の行は触らない。
2. `ROADMAP.md` — `#64–#68` 型で新行を追加:  
   `- [x] **コメントのローカル保存・書き出し**（かんばん #71）— 非採用クローズ。コード変更なし（文書正本化）。`  
   （098 行の直後など Phase 38 見送りの並びが自然な位置）。現在地・Phase 38 要約を「次の見送りは #72 以降」にし、#89・#90（必要なら #83）は未実装のまま残す。
3. `docs/architecture/overview.md` — Phase 38 非目標に #71 非採用を足す（L-203）。
4. `docs/setup/share-setup.md`・`docs/testing/browser-test-cases.md` の **AQ 前提の見送り叙述**を #71 非採用クローズに揃える。必要なら `docs/README.md` も「次は #71」→「次は #72 以降」へ。
5. 親設計 `docs/superpowers/specs/2026-11-27-phase38-comments-design.md` の見送り **#71 行のみ**をクローズ表記にし、URL ホストを `ajs5phscdq` へ直す（#72–#77・#70 行は本カードでは触らない）。
6. 本設計・本計画をコミットに含める。**過去 defer 設計・計画は触らない。**

**完了条件:** 上記正本に #71 非採用が揃い、未共有マップ行・#72–#77 を誤クローズしていない。

---

### Task 2: verify

**Steps:**
1. `rg`（先）パターン例: `次は見送り #71` / `次の未完了は見送り #71` / `次の見送りは #71` / `#71` で未クローズの見送り叙述 / 親設計・正本 docs 内の `jkcejsb6ka` かつ `#71` / `ローカル保存・書き出し` で非採用未記載。  
   **除外（ヒットして合格）:** `docs/superpowers/{plans,specs}/2026-11-30-*-defer*.md`（本設計・本計画を含む）。  
   判定: 正本 docs で #71 未クローズゼロ。書き出し叙述が「コメントを含めない／MapDocument のみ」と矛盾しない。
2. `cd client && npm run verify`（最終。直したら再実行）。

**完了条件:** rg 判定合格かつ verify 成功。
