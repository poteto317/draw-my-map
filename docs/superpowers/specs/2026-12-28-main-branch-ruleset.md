# main にブランチの保護（ruleset）を設定する（かんばん #210）

## 背景

- リポジトリ（`poteto317/draw-my-map`、public、デフォルトブランチ `main`）に、ブランチ保護も Repository Ruleset も設定されていない（2026-12-28 時点の `GET /repos/poteto317/draw-my-map/rulesets` は `[]`、`GET /repos/poteto317/draw-my-map/branches/main/protection` は HTTP 404）。
- 必須チェックの設定は CI の追加（#102）のときに「マージ後にユーザーが行う（未実施）」とされ、そのまま残っていた。
- 書き込み権限のある利用者やツールの誤操作で、`main` への force push や削除ができ、履歴を失うおそれがある。
- 2026-12-26 にリポジトリの所有者が、GitHub Actions を無効のままにすると決めた（#209、正本は `docs/development/developer-guide.md` の 1.4）。カード #210 の「決定（2026-12-26）」に基づき、CI の必須チェック（`client`・`collab-worker`）は設定しない。Actions が無効なまま必須チェックにするとマージできなくなるためである。

## 目的

`main` への force push と削除を禁止する GitHub Repository Ruleset を有効化し、Rebase マージを使う現在の運用がそのまま通ることを確かめる。あわせて、現在の保護方針を開発者向けガイドとロードマップに反映する。

## 要件

1. GitHub API で `poteto317/draw-my-map` に Repository Ruleset を 1 件作成し、有効化する。
   - 作成前に `GET /repos/poteto317/draw-my-map/rulesets` で、終了コード 0・HTTP 200・応答が JSON 配列 `[]` であることを確かめたときだけ作成へ進む。取得失敗（非 0 終了、HTTP 200 以外、認証エラー）、空出力、JSON 配列以外の応答、既存 ruleset の存在（`protect-main` を含む 1 件以上）はいずれも重複作成せず停止し、内容を確認する（L-002）。
   - 作成する ruleset の設定値:
     - `name`: `"protect-main"`
     - `target`: `"branch"`
     - `enforcement`: `"active"`
     - `conditions`: `{ "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } }`
     - `rules`: `[{ "type": "deletion" }, { "type": "non_fast_forward" }]`
     - `bypass_actors`: `[]`（管理者を含め、誤操作による force push・削除を防ぐ）
   - `POST /repos/poteto317/draw-my-map/rulesets` の終了コード 0 および HTTP 201・作成された数値 `id` の取得を確認する。失敗した場合は要件 2〜4 へ進まず停止する（L-001）。
2. 作成後、以下の API 応答を再取得して設定が意図どおり反映されていることを確かめる（L-001）。3 つの `GET` がいずれも終了コード 0・HTTP 200・期待する JSON 形式であり、かつ内容が一致することを確認する。いずれか失敗または不一致の場合は、作成した `id` と各 `GET` の結果を報告したうえで、要件 3・4（設定済みとしての文書更新）へ進まず停止する。
   - `GET /repos/poteto317/draw-my-map/rulesets`: 配列長が 1 件で、`id` が `POST` で返った `id` と一致し、`name` が `"protect-main"`・`enforcement` が `"active"` であること。
   - `GET /repos/poteto317/draw-my-map/rulesets/<id>`: `name`、`target`、`enforcement`、`conditions.ref_name`、`rules`（`deletion` と `non_fast_forward` の 2 件のみ）、`bypass_actors`（`[]`）が要件 1 と一致すること。
   - `GET /repos/poteto317/draw-my-map/rules/branches/main`: `main` に `deletion` と `non_fast_forward` の 2 ルールのみが適用されていること。
3. `docs/development/developer-guide.md` の 1.4 節に正本として、次を簡潔に追記する（L-355）。
   - `main` には force push と削除を禁止する Repository Ruleset（`protect-main`）を設定しており、管理者を含めた bypass を許可していないこと。
   - GitHub Actions が無効の方針（#209）のため、CI の必須チェックは設定していないこと。
   - Rebase マージ（`--admin` などの迂回なし）はそのまま通ること。
4. `ROADMAP.md` と `docs/roadmap-history.md` を更新する。
   - `ROADMAP.md` の「現在地」1 行目（`#229` の行）を、今回の `#210` の要約と `docs/development/developer-guide.md#14-github-actions-とローカル検証` へのリンクだけに置き換える（L-355。ruleset 名・ルール種別・`bypass_actors`・Actions 無効の理由などの詳細は正本以外に重複記載しない）。「最終更新」は `2026-12-28` のままにする。チェックボックスや他の行は変えない。
   - `docs/roadmap-history.md` の「改善と検証の記録」先頭に、`ROADMAP.md` から外した `#229` の行を移す（既存の行は書き換えない）。
5. 本変更の Pull Request を `pr-merge` 時に Rebase マージ（`--admin` 等の迂回オプションなし）でマージすることで、ruleset 有効下で Rebase マージの運用が通ることを実地で確認する。マージが拒否された場合は `--admin` 等で迂回せず停止・報告し、検証完了扱いにしない（L-001）。

## 対象外

- CI の必須チェック（`required_status_checks`）の設定（カード #210 の 2026-12-26 決定により対象外）。
- PR 必須ルール（`pull_request`）やレビュー承認必須ルールなど、カードに記載のない ruleset ルールの追加。
- GitHub Actions の再開、`.github/workflows/ci.yml`・`.github/dependabot.yml`・`scripts/` の変更。
- 過去の記録（`docs/roadmap-history.md` の `#102` などの既存行、`docs/superpowers/` の既存文書）の書き換え。
- アプリケーションコード（`client/`、`collab-worker/`）の変更。

## 決めたこと

- **対象ブランチ指定に `~DEFAULT_BRANCH` を使う。** 将来デフォルトブランチ名が変わっても保護対象が追従し、`main` に対してそのまま適用される。適用結果は `GET /repos/poteto317/draw-my-map/rules/branches/main` で確認する。
- **`bypass_actors` は `[]` にする。** このリポジトリは個人運用であり、管理者にバイパスを許すと、まさに防ぎたい管理者トークンやツールの誤操作による force push・削除を防げない。
- **正本は `docs/development/developer-guide.md` の 1.4 に集約する（L-355）。** Actions 無効の方針と同じ節に置くことで、PR の保護・検証方針を 1 か所で確認できるようにする。
- **破壊的コマンドを設計・手順に含めない（L-072）。** Ruleset の動作確認のために `main` への force push や削除を試したりしない。API の再取得と、本 PR の通常の Rebase マージで検証する。
- **自動テストは追加しない。** リポジトリ内の変更は Markdown だけであり、外部設定（GitHub Repository Ruleset）は API の再取得と PR の Rebase マージで確かめる。`AGENTS.md` の規約に従い、完了時には `client` で `npm run verify` を実行する。
