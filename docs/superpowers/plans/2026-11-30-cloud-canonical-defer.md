# #66 クラウド正本化見送り — 実装計画（docs のみ）

> コミットは `/commit-ja` まで禁止。振る舞い変更なし。

**Goal:** 4B/4C 非採用を文書正本化。localStorage 正本（4A）＋明示共有アップロードを維持。

**設計:** `docs/superpowers/specs/2026-11-30-cloud-canonical-defer-design.md`

**知見:** L-203（features / ROADMAP / 親設計 / overview / share-setup / browser-test-cases を同変更で追随）。字母は Phase 37 文脈（Phase 36 の 4B と別）。

## Task 1: docs

1. `docs/specifications/features.md`
   - 39 章冒頭に #66 クローズ（#64/#65 に続く一文）。「#66–#69」の未実装列からクラウド正本化を外す。
   - 既存 `### 39.4 検証範囲` を `### 39.5 検証範囲` に改名し、その前に **`### 39.4 ローカル正本とクラウド（見送り 4B・4C）`** を新設（#64/#65 同型の表＋本設計リンク）。
   - **41 章冒頭**と **41.4 非目標**の #66 を「4B/4C 非採用クローズ」に更新。
2. `docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md` — **見送りリスト**・**決めたこと 4**・**非目標**の 3 箇所を #66 クローズ文言へ（#64/#65 同型）。
3. `docs/superpowers/specs/2026-11-27-phase39-realtime-collab-design.md` — **決めたこと**（#66/#68/#83 言及）・**見送り**・**非目標**で #66 のみクローズ済み、#68/#83 は残す。
4. `ROADMAP.md`
   - 追加行: `- [x] **クラウド正本化・共有時クラウド必須**（かんばん #66）— Phase 37 見送りだった代替 4B・4C。ログイン後クラウド正本・共有 ON 時のクラウド編集正本は非採用でクローズ。正本は localStorage（4A）＋明示共有アップロード。コード変更なし（文書正本化）。`
   - 現在地: 「Phase 37 見送り文書化は #66 まで完了。次の未完了見送りは #67」。
   - 候補094 行・Phase 37 要約・Phase 39 要約の見送り列・Phase 39 章導入を更新。残り見送りは #67–#69（および #68 等）と明示。
5. `docs/architecture/overview.md`・`docs/setup/share-setup.md`・`docs/testing/browser-test-cases.md` AP／AR。
6. 本設計・本計画をコミットに含める。

## Task 2: verify

1. 文書整合（先）: 次を `rg` し、未クローズ表記が残っていれば Task 1 を直す。  
   `次は #66` / `#66–#69 は未実装` / `#66–#69 などは未実装` / `#66–#69 未実装` / `クラウド正本化は #66` / `クラウド正本化（#66）`（クローズ済み文言への置換後はヒットしてよい）  
   判定: 「後続」「未実装」のまま残る #66 クラウド正本をゼロにする。
2. `cd client && npm run verify`（最終ゲート。文書を直したら再実行）。
