# main にブランチの保護（ruleset）を設定する 実装プラン

**Goal:** `main` への force push と削除を禁止する Repository Ruleset を有効化し、保護方針を文書に反映し、本 PR の Rebase マージがそのまま通ることを確かめる（かんばん #210）。

**設計書:** [2026-12-28-main-branch-ruleset.md](../specs/2026-12-28-main-branch-ruleset.md)

## Global Constraints

- GitHub API で作成する ruleset の設定値は `Task 1` の JSON 定義（設計書 要件 1）のみとし、`required_status_checks`・`pull_request` などのルールは含めない。
- 事前確認・作成・事後確認の各 API 呼び出しで、終了コードと HTTP ステータス・JSON 形式を検証する。取得失敗・空出力・想定外の形式を「既存 0 件（`[]`）」や「成功」とみなさず停止する（L-001, L-002）。
- 破壊的コマンド（`main` への force push や削除の試行など）は実行しない（L-072）。
- リポジトリ内の変更は Markdown のみ。正本は `docs/development/developer-guide.md` の 1.4 とし、他文書には詳細を書き写さない（L-355）。
- 過去の記録（`docs/roadmap-history.md` の既存行、`docs/superpowers/` の既存文書）は書き換えない。
- 実装はタスクごとに新しいサブエージェントが行い、別のサブエージェントで二段階レビュー（仕様適合・コード品質）を行う。コミットはしない。

## Task 1: GitHub Repository Ruleset の作成と API 検証

**Target:** GitHub API（`poteto317/draw-my-map`）

- [ ] 事前確認（RED）: `gh api -i repos/poteto317/draw-my-map/rulesets` を実行し、終了コード 0・HTTP 200・本文が JSON 配列 `[]` であることを確認する。取得失敗、空出力、JSON 配列以外の応答、または 1 件以上の既存 ruleset がある場合は作成せず停止し報告する（L-002）。
- [ ] `gh api -i -X POST repos/poteto317/draw-my-map/rulesets --input -` で次の JSON を送信して `protect-main` を作成する（終了コード 0、応答ヘッダーの HTTP 201、本文 JSON に数値 `id` が含まれることを確認。失敗時は Task 2・3 へ進まず停止する）（L-001）:

  ```json
  {
    "name": "protect-main",
    "target": "branch",
    "enforcement": "active",
    "conditions": {
      "ref_name": {
        "include": ["~DEFAULT_BRANCH"],
        "exclude": []
      }
    },
    "rules": [
      { "type": "deletion" },
      { "type": "non_fast_forward" }
    ],
    "bypass_actors": []
  }
  ```

- [ ] 事後確認（GREEN）: 以下の 3 つの `GET` を `gh api -i` で実行し（先頭 `/` なしの `repos/...` 表記に統一）、いずれも終了コード 0・HTTP 200・期待する JSON 形式かつ内容一致を確認する。1 つでも失敗・不一致なら、作成済みの `id` と各 `GET` の結果（失敗理由・不一致内容）を必ず報告したうえで Task 2・3 へ進まず停止する（L-001）:
  - `gh api -i repos/poteto317/draw-my-map/rulesets`: 配列長が 1 件で、`id` が `POST` で返った `id` と一致し、`name` が `"protect-main"`・`enforcement` が `"active"` であること。
  - `gh api -i repos/poteto317/draw-my-map/rulesets/<id>`: `name`=`"protect-main"`, `target`=`"branch"`, `enforcement`=`"active"`, `conditions.ref_name`=`{"include":["~DEFAULT_BRANCH"],"exclude":[]}`, `rules` が `deletion` と `non_fast_forward` の 2 件のみ、`bypass_actors` が `[]` であること。
  - `gh api -i repos/poteto317/draw-my-map/rules/branches/main`: `main` に適用されるルールが `deletion` と `non_fast_forward` の 2 件のみであること。
- [ ] 作成した ruleset の `id` と各 API 確認結果を返す（PR 本文へ記載するため）。

## Task 2: `docs/development/developer-guide.md` の更新

**Files:** `docs/development/developer-guide.md`
**Depends on:** Task 1 の成功と API 検証通過

- [ ] `### 1.4 GitHub Actions とローカル検証` の末尾（`### 1.5` の直前）に小見出し `#### main ブランチの保護` を設け、設計書 要件 3 の 3 点を正本として 1 段落で追加する（L-355）。
- [ ] `git diff -- docs/development/developer-guide.md` で既存の 1.4 の記述や 1.5 の見出しを壊していないことを確認する。

## Task 3: `ROADMAP.md` と `docs/roadmap-history.md` の更新

**Files:** `ROADMAP.md`、`docs/roadmap-history.md`
**Depends on:** Task 1・Task 2 の完了

- [ ] `ROADMAP.md` の「現在地」1 行目（`#229` の行）を、`#210` の要約と `[開発者向けガイドの 1.4](docs/development/developer-guide.md#14-github-actions-とローカル検証)` へのリンクだけに置き換える（L-355。ruleset 名・ルール種別・`bypass_actors`・Actions 無効の理由などの詳細は書き写さない）。「最終更新」は `2026-12-28` のままにする。チェックボックスや他の行は変更しない。
- [ ] `docs/roadmap-history.md` の「改善と検証の記録」の先頭に、`ROADMAP.md` から外した `#229` の行を移す（既存の行は書き換えない）。
- [ ] `git diff -- ROADMAP.md docs/roadmap-history.md` で、置換対象が「現在地」1 行目のみであること、既存行・チェックボックス・他行が未変更であること、`ROADMAP.md` に正本の詳細が重複記載されていないことを確認する。

## 最終検証

- [ ] `git diff --check` が成功すること。
- [ ] `git status --short` で変更ファイルが Markdown のみ（設計書・プラン・`docs/development/developer-guide.md`・`ROADMAP.md`・`docs/roadmap-history.md`）であること。
- [ ] `client/` ディレクトリで `npm run verify` が成功すること（`AGENTS.md` 規約）。`node -v` の出力も控える。
- [ ] 本 PR の `pr-merge` 時に、通常の Rebase マージ（`--admin` 等の迂回なし）が通ることを実地で確認する。拒否された場合は迂回せず停止・報告し、検証完了扱いにしない（L-001）。
