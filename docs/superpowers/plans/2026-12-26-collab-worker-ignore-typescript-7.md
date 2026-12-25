# カード #200 実装プラン: collab-worker の Dependabot で TypeScript 7 以降を無視する

- 対象カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/200?project=5
- 設計書: なし（設定 1 項目と文書 1 項目だけの変更のため。決めたことはこのプランに書く）
- 実行方式: サブエージェント駆動（`AGENTS.md` 準拠）

## Goal

`ts-jest` が TypeScript 7 に対応するまで、`/collab-worker` に取り込めない更新 PR が届かないようにする。

## 決めたこと

- `update-types: version-update:semver-major` ではなく `versions: [">=7"]` を使う。`ts-jest` 29.4.15 の peer は `typescript >=4.3 <7` で、6 系は取り込めるため、5 系から 6 系への更新 PR は届くままにする。
- `versions` による ignore は、セキュリティ更新の PR にも効く可能性がある（公式ガイドは、`ignore` がバージョン更新とセキュリティ更新の両方の PR に働くと説明している）。`typescript` は開発時だけの依存で、Dependabot alerts は ignore と別に届くため、受け入れる。
- `/client` は変えない（7 系を無視する指示は PR #34 のコメントで Dependabot に登録済み）。
- `package.json` と lockfile は変えない。

## Global Constraints

- コメントと文書は日本語で書き、既存のコメント・箇条書きの書き方に合わせる。
- 範囲外のずれ（README の wrangler の peer の説明など）は直さない。
- コミットは後続の `commit-ja` で行う。

## Task 1: ignore と文書を追加する

対象: `.github/dependabot.yml`、`collab-worker/README.md`

- [x] 変更前に下の検査を実行し、失敗（RED）を確かめる。
- [x] `.github/dependabot.yml` の `/collab-worker` の `open-pull-requests-limit` と `groups` の間に次を加える（`/client` と同じ位置）。

```yaml
    ignore:
      # ts-jest の peer が typescript <7 のため、TypeScript 7 以降は npm ci が ERESOLVE で失敗する（PR #213）。
      # ts-jest が TypeScript 7 に対応したら外す。確かめ方と手順は collab-worker/README.md の「依存の更新」を参照（L-1538）。
      - dependency-name: typescript
        versions: [">=7"]
```

- [x] `collab-worker/README.md` の「依存の更新」の、peer で結ばれた依存の項目の次に 1 項目を加える。

```markdown
- `typescript` の 7 以降は、`ts-jest` の peer（`typescript <7`）を満たせないため `.github/dependabot.yml` の `ignore` で止めている。`ts-jest` が TypeScript 7 に対応したら（`npm view ts-jest peerDependencies.typescript` で確かめる）、`ignore` を外して `ts-jest` と一緒に上げる
```

- [x] 検査を実行し、成功（GREEN）を確かめる。

検査（リポジトリのルートで実行。YAML の読み取りに Ruby の標準ライブラリを使う）:

```bash
ruby -ryaml -e '
u = YAML.load_file(".github/dependabot.yml")["updates"]
c = u.find { |x| x["directory"] == "/collab-worker" }
k = u.find { |x| x["directory"] == "/client" }
raise "ignore" unless c["ignore"] == [{ "dependency-name" => "typescript", "versions" => [">=7"] }]
raise "groups" unless c["groups"].keys == ["collab-worker-dev-minor-patch"] && c["open-pull-requests-limit"] == 5
raise "client" unless k["ignore"].map { |x| x["dependency-name"] } == ["@types/node"]
raise "updates" unless u.size == 3
puts "ok"'
grep -n 'ts-jest が TypeScript 7 に対応したら' .github/dependabot.yml
grep -n 'npm view ts-jest peerDependencies.typescript' collab-worker/README.md
```

あわせて `git diff` で、README の追記が「依存の更新」の peer の項目の直後にあることを目で確かめる。

設定ファイルだけの変更のため、常設の自動テストは足さない。

## Task 2: 進捗と最終の確認

- [x] `ROADMAP.md` の「現在地」の #199 の項目を、`docs/roadmap-history.md` の「改善と検証の記録」の先頭へ移す。「現在地」の先頭は #200 の完了内容にする（履歴には #200 を書かない）。Dependabot が実際に 7 系を止めるかは、次の週次の実行まで未確認であることも書く。
- [x] `ROADMAP.md` の「最終更新」を 2026-12-26 にする。次の未完了項目と Phase のチェックボックスは変えない。
- [x] `git diff --check` と検査をもう一度実行する。`client/` と `collab-worker/` のコードは変えないため、`npm run verify` の対象は無い。
- [ ] マージ後: PR #213 の未解決のスレッドに、対応したコミットを返信して Resolve する。
