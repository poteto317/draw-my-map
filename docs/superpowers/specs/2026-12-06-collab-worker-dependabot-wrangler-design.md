# collab-worker を Dependabot の対象に加え、wrangler を脆弱性修正版へ上げる（設計）

- カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/101?project=5
- 種別: セキュリティ修正（重要度 中）
- 参照知見: L-1538（peer で結ばれた依存を Dependabot の断片 PR のままマージして `npm ci` が壊れる）、L-1599（npm audit の修正の受け入れをローカルの `npm install` 前提にすると CI の `npm ci` とずれる）、L-1380（先送りする脆弱性は依存の経路を残す）

## 背景

- `.github/dependabot.yml` の `updates` は `directory: /client` の 1 件だけで、`collab-worker` は自動更新の対象外である。
- `collab-worker` の `wrangler` は lockfile で 4.168.0 に固定されており、`npm audit` が `wrangler` → `miniflare` → `ws`（GHSA-37g9-w4hg-h9qr、high）を報告する。修正版の `wrangler` 4.171.0 は `package.json` の範囲（`^4.51.0`）に入る。
- `collab-worker/package.json` の `overrides` は `@cloudflare/workers-types` を直接の devDependency と同じ `^4.20251122.0` に指定している。一見効果が無いが、実際には `wrangler` の任意の peer（4.168.0 は `^5.20261123.1`、4.171.0 は `^5.20261201.1`）と直接依存の `^4` の衝突を抑えている。`overrides` を消して `npm install` すると `ERESOLVE ... peerOptional @cloudflare/workers-types@"^5.20261201.1" from wrangler@4.171.0` で失敗する（設計レビューで確認）。同じ lockfile での `npm ci` は通るため、`npm ci` だけでは見落とす。

## 要件

1. `.github/dependabot.yml` に `directory: /collab-worker` の npm の更新を加える。間隔と PR の上限は `/client` と同じ（`weekly`、`open-pull-requests-limit: 5`）。
2. `/collab-worker` の更新では、devDependencies のマイナー・パッチを 1 つのグループにまとめる（`groups` の `dependency-type: development`、`update-types: [minor, patch]`）。本番の依存（`yjs`・`lib0`・`y-protocols`）とメジャー更新はグループに入れず、個別の PR にする。
3. `wrangler` を 4.171.0 以上へ上げる。`package.json` の指定を `^4.171.0` にし、`package-lock.json` を更新する。
4. `@cloudflare/workers-types` を `wrangler` の peer に合う `^5.20261201.1` 以上（npm が `package.json` に書く実際の版でよい）へ上げ、`package.json` の `overrides` を削除する。`overrides` を消した状態で `npm install` が ERESOLVE にならないこと。
5. lockfile の差分は、`wrangler` とその依存（`miniflare`・`ws`・`workerd`・`@cloudflare/workerd-*`・`@cloudflare/workers-utils` など）の更新、`@cloudflare/workers-types` の 4→5、`overrides` の削除に伴う変化だけにする。それ以外の差分（jest の連鎖など）は入れない。
6. 完了条件: `collab-worker` で `npm audit` が `wrangler`・`miniflare`・`ws` を報告しない（`cross-spawn`（critical）と jest の連鎖（moderate）は残る見込み。関連カードで扱う）。`overrides` の無い状態で `npm install` が通る。`npm ci`、`npm test`、`npm run typecheck` が通る。`npx wrangler deploy --dry-run` で Worker のバンドルが作れる。

## 方針

- `cd collab-worker` で `overrides` を消し、`npm install --save-dev wrangler@^4.171.0 @cloudflare/workers-types@^5.20261201.1` で更新する。`npm audit fix` は使わない（jest の連鎖など対象外のパッケージまで変わるため）。
- 続けて `npm install` を実行し、ERESOLVE にならず lockfile と `package.json` が同期していることを確かめる。その後、`git diff collab-worker/package-lock.json` で、変わったパッケージが `wrangler` とその依存（`miniflare`・`ws`・`workerd`・`@cloudflare/*` など）と `@cloudflare/workers-types` だけであることを確かめる。
- 同期の確認は `rm -rf node_modules && npm ci` で行う。

## 決めたこと

- **jest の連鎖（`glob`・`minimatch`・`test-exclude` など）と `cross-spawn` はこのカードで直さない。** 関連カード「npm audit の範囲内修正（ws・cross-spawn）と jest 連鎖の glob・minimatch を解消する」で扱う。これらはすべて dev 依存の jest・ts-jest の経路から入る（`jest` → `@jest/core` → `jest-changed-files` → `execa@5` → `cross-spawn`、`ts-jest` → `@jest/transform` → `babel-plugin-istanbul` → `test-exclude@7` → `glob@10`（→ `foreground-child` → `cross-spawn`）・`minimatch`）。このため、完了条件の `npm audit` は「`wrangler`・`miniflare`・`ws` を報告しない」とし、0 件は求めない。
- **Dependabot のグループは dev 依存のマイナー・パッチだけ。** 本番の依存（Yjs 系）は共同編集のプロトコルに直接関わるので、1 つずつ PR で確かめる。メジャー更新は破壊的変更を含むので、グループに入れない。マイナー・パッチの断片化はグループで防ぐ。peer で結ばれた依存のメジャーの断片 PR（例: jest 31 と ts-jest・@types/jest、`@cloudflare/workers-types` と `wrangler` の peer）は、L-1538 の運用どおり個別にはマージせず、一括の PR で揃えてから断片の PR を閉じる。
- **`@cloudflare/workers-types` は `overrides` で抑えずに 5 へ上げる。** `overrides` を残す案もあるが、`wrangler` の peer と直接依存の食い違いを隠し続け、Dependabot が workers-types を 5 へ上げる PR では `overrides` の `^4` とぶつかる（EOVERRIDE）見込みがある。5 へ上げても `npm run typecheck` が通ることを設計レビューで確認した。
- `/client` の設定は変えない（グループ化の要否は別の判断）。
- CI で `npm ci` と検証を自動で走らせることは、関連カード「CI を追加し、依存更新 PR で npm ci と verify を自動実行する」で扱う。

## テスト

- 設定ファイルと lockfile の変更なので、新しいユニットテストは作らない。
- `.github/dependabot.yml` が YAML として読め、`updates` に `/client` と `/collab-worker` の 2 件があることを、`python3 -c 'import yaml…'` などで確かめる（PyYAML が無ければ `ruby -ryaml` か `node` で確かめる）。
- `collab-worker` で `npm ci`、`npm test`、`npm run typecheck`、`npm audit`（`wrangler`・`miniflare`・`ws` が出ないこと）、`npx wrangler deploy --dry-run --outdir <一時ディレクトリ>`。
- `client` は変えないので `npm run verify` は対象外。

## 変更するファイル

- `.github/dependabot.yml`
- `collab-worker/package.json`
- `collab-worker/package-lock.json`
- `ROADMAP.md`（「現在地」に #101 の行）
- `collab-worker/README.md`（「依存の更新」節と、テスト手順の `npm ci` と Node.js 22.12 以上の前提。ローカルレビューで追加）

## 対象外

- jest の連鎖と `cross-spawn` の脆弱性（関連カードで扱う）
- CI の追加（関連カードで扱う）
- `/client` の Dependabot 設定の変更
