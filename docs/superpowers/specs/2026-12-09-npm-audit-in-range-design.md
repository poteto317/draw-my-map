# npm audit の範囲内修正（ws・cross-spawn）と jest 連鎖の glob・minimatch の解消（設計）

- カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/107?project=5
- 種別: セキュリティ（重要度 低）。依存関係の lockfile の更新と `overrides` の追加
- 参照知見:
  - L-591・L-355（同じ事実の写しが一部古いまま残る）。この設計書では、#101 の行の「関連カードで扱う」に、#107 で扱った結果への参照を足し、古い予告のまま残さないことの根拠にする。

## 背景

- 2026-12-09 時点の `npm audit`（ブランチ `fix/npm-audit-in-range` を切った時点の main）は次のとおり。
  - `client`: 26 件（moderate 24、high 1、critical 1）。`npm audit --omit=dev` は 1 件（high、`ws`）。
    - high: `ws` 8.22.2（GHSA-37g9-w4hg-h9qr。8.0.0〜8.22.2）。
    - critical: `cross-spawn` 7.0.6（GHSA-ghv9-86vm-4v8m ほか。<7.1.0・<7.1.1）。
    - moderate: `glob`（13.0.7 と、`test-exclude` 配下の 10.5.0。<=14.0.5 の 3 件）、`minimatch`（9.0.9・10.2.4・10.2.6・11.0.9。<=11.0.9 の 3 件）と、それらに依存する jest・typescript-eslint の各パッケージ。
  - `collab-worker`: 19 件（moderate 18、critical 1）。`npm audit --omit=dev` は 0 件。critical は `cross-spawn`、残りは jest 連鎖の `glob`・`minimatch`。
- スクラッチのコピーで `npm audit fix --package-lock-only` を試した結果:
  - `client`: `ws` 8.23.1、`cross-spawn` 7.1.2、`typescript-eslint`（`@typescript-eslint/*`）8.56.1 → 8.75.0、`minimatch` 11.0.9 → 11.0.12 になり、残りは moderate 18 件（すべて jest 連鎖の `glob`・`minimatch` とその依存元）。`npm audit --omit=dev` は 0 件。
  - `collab-worker`: `cross-spawn` が直り、残りは moderate 18 件（jest 連鎖）。
- 残る 18 件の原因:
  - jest 30.5.2 の `@jest/reporters`・`jest-config`・`jest-runtime` が `glob@^13`（13.0.7。修正版は 14.0.6 以降）に、`glob@13` が `minimatch@^10.2.2`（10.2.6。修正版は 11.0.10 以降）に依存している。
  - `babel-plugin-istanbul` 8.0.0 → `test-exclude` 7.0.2 が `glob@^10.4.1`（10.5.0）と `minimatch@^10.2.2` に依存し、`glob@10` は `minimatch@^9` に依存している。
  - jest の最新は 30.5.2 で、上流の修正版はまだ無い。`npm audit fix --force` は jest 30.4.2 へのダウングレードを提案するが、使わない（カードの指示）。
- 修正版の候補:
  - `glob` 14.0.9（依存は `minimatch@^11.0.8`。engines は node 18・20・>=22）。15.0.3 は node 20・>=22。
  - `minimatch` 11.0.12。
  - `minimatch@3.1.5`（eslint のプラグイン経由）は、指摘の範囲（>=7.0.0）の外なので触らない。
- `test-exclude@7.0.2` は `const { glob } = require('glob')` と `glob.sync(...)`、`minimatch` の named export を使い、jest は `glob.glob.sync(...)` を使う。glob 14.0.9 と minimatch 11.0.12 にも同じ API（`glob`・`glob.sync`・`globSync`、`minimatch` の named export）があるが、実行時の互換はテストとカバレッジの収集で確かめる（要件 3）。
- minimatch 11.0.12 の engines は node 20・>=22（glob 14 の依存なので実質の下限も node 20）。`.nvmrc` は 24 で、CI も 24 を使うので問題ない。
- `cross-spawn` は開発ツールの実行時だけ、glob・minimatch は jest のテスト・カバレッジ収集だけで使われる。`ws` は本番の依存 `openai` の optional な経路にあり lockfile 上は devOptional のため `npm audit --omit=dev` に出るが、アプリが実行時に使うかは確かめていない（実行経路外とは断定しない）。
- 依存の更新の既存ルール: `collab-worker/README.md` の「依存の更新」は「脆弱性の修正は `npm audit fix` を使わず、対象のパッケージだけを上げる。lockfile の差分が対象とその依存だけかを確かめる」としている。スクラッチのコピーで `npm update ws cross-spawn --package-lock-only` を試すと、`client` でも `ws` 8.23.1・`cross-spawn` 7.1.2 だけが上がり、`typescript-eslint` は 8.56.1 のままだった（`npm audit fix` は `typescript-eslint` を 8.75.0 まで上げる）。
- スクラッチのコピーの `client` に `"overrides": { "glob@>=9 <14.0.6": "^14.0.9", "minimatch@>=7 <11.0.10": "^11.0.12" }` を入れて `npm install --package-lock-only` を試すと、キーは受理され、lockfile の glob はすべて 14.0.9、minimatch は 11.0.12（`minimatch@3.1.5` はそのまま）になり、`npm audit` は 0 件だった（node_modules への実際の導入とテストは未実施）。npm は overrides のキーの範囲を、入っている版ではなく依存元が要求する範囲（`^13.0.6`・`^10.4.1`・`^10.2.2`・`^9` など）と照合するので、範囲が交わる依存元はすべて置き換わり、`^3.1.2` を要求する依存元は対象外になる。

## 要件

1. `client` と `collab-worker` で、`npm audit fix` ではなく対象のパッケージだけを上げる（`collab-worker` は `collab-worker/README.md` の既存ルールに従う。`client` には同じルールは無いが、`typescript-eslint` などの無関係な更新を混ぜず差分を最小にするため同じ方法にする。カードの「`npm audit fix`」は、目的（`ws`・`cross-spawn` を範囲内の修正版にする）と完了条件をこの方法で満たす。この判断は PR の本文にもカードの文言と並べて書く）。`client` は `npm update ws cross-spawn`、`collab-worker` は `npm update cross-spawn`。package.json の依存の指定は変えず、lockfile の差分が対象とその依存だけであることを `git diff` で確かめる（`typescript-eslint` など無関係な更新を入れない）。
2. jest 連鎖の `glob`・`minimatch` を、両ディレクトリの `package.json` に次の `overrides` を足して修正版へ固定する（キーは確定。照合は依存元の要求範囲に対して行われる）。

   ```json
   "overrides": {
     "glob@>=9 <14.0.6": "^14.0.9",
     "minimatch@>=7 <11.0.10": "^11.0.12"
   }
   ```

   `npm ls glob minimatch` で、glob がすべて 14.0.9、minimatch が 11.0.12 と 3.1.5（対象外）だけになることを確かめる。キーが受理されない、または効かない場合は、依存元の範囲を列挙したキー（`glob@^13`・`glob@^10`・`minimatch@^10`・`minimatch@^9`）に置き換えて試し、それでも駄目なら要件 4 の扱いにする。
3. overrides を入れたうえで、jest が動くことを確かめる。
   - 通常のテスト: `client` の `npm run verify`、`collab-worker` の `npm test` と `npm run typecheck`。
   - カバレッジの収集（`babel-plugin-istanbul` → `test-exclude` の経路は `--coverage` のときだけ通る）: `client` で `npx jest --coverage --coverageReporters=text-summary <少数のテストファイル>`、`collab-worker` でも同様に 1 回流し、エラー無くカバレッジの集計が出ることを確かめる。
4. overrides の採否はディレクトリ単位で判断する。ディレクトリの中では glob と minimatch の 2 つを一括で入れるか、一括で外す。そのディレクトリで jest が動かない（テストやカバレッジの収集が失敗する）場合は、そのディレクトリの overrides を入れずに、失敗の内容と残った指摘を ROADMAP の行と PR に記録する（テストやカバレッジを止めて通すことはしない。完了条件を緩めず、残りを正直に記録する）。この場合でも要件 1 は行う。
5. 完了条件: 両ディレクトリで `npm audit --omit=dev` が 0 件、`npm audit` に `ws`・`cross-spawn` が出ない、`client` の `npm run verify` と `collab-worker` の `npm test`・`npm run typecheck` が通る。overrides を入れたディレクトリは `npm audit` が 0 件（入れなかったディレクトリは、残った指摘が jest 連鎖の glob・minimatch だけであること）。
6. `ROADMAP.md` の「現在地」に「ロードマップ外・かんばん #107」の行を足し、「最終更新」を更新する。#101 の行の「関連カード … で扱う」の後ろに「（#107 で対応。結果は #107 の行）」を足し、結果の詳細は #107 の行に書く。
7. `npm ci` で lockfile から入れ直しても同じ結果になることを確かめる（`rm -rf node_modules && npm ci` の後に `npm ls glob minimatch ws cross-spawn` と `npm audit`）。

## 方針

- 作業の順序: 対象だけの `npm update` → lockfile の差分の確認（`npm audit`・`npm ls`）→ overrides の追加 → `npm install`（lockfile を更新）→ `npm ls` で効いた範囲を確認 → テストとカバレッジ → `rm -rf node_modules && npm ci` で再確認。各ディレクトリで同じ順に行う。
- `package.json` の変更は `overrides` の追加だけにする（依存の指定・scripts は変えない）。
- overrides のキーには、なぜ固定しているか（jest 30.5.2 の上流が glob 13・minimatch 10 に依存していて修正版が無い）を書く場所が package.json に無いため、正本を `ROADMAP.md` の #107 の行 1 か所にする（外す条件も書く。両ディレクトリの glob と collab-worker の minimatch は「jest が glob 14.0.6 以降・minimatch 11.0.10 以降に依存する版を出したら外す」。client の minimatch は、`typescript-eslint` 8.56.1 の `@typescript-eslint/typescript-estree`（`minimatch@^10.2.2`）も overrides で置き換わるため、加えて `typescript-eslint` を minimatch 11.0.10 以降に依存する版へ上げたあとに外す。実装後の最終レビューで判明した）。PR は結果の記録にとどめ、理由と外す条件は「ROADMAP の #107 の行を参照」とする。
- `collab-worker/README.md` の「`@cloudflare/workers-types` は wrangler の peer に合わせる（`overrides` で抑えない）」は peer の衝突を抑える overrides の禁止で、今回の脆弱性の修正版への固定とは別件なので矛盾しない。`collab-worker/README.md`・`SECURITY.md` への追記はしない（カードの範囲外。写しを増やさない。L-355）。
- 写しの確認（L-591）: `grep -rn --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=superpowers --exclude-dir=.claude -e overrides -e "npm audit" -e "cross-spawn" -e "minimatch" --include=*.md --include=*.yml .` で、この変更で古くなる記述を洗い出す。設計時点の grep では、該当は `ROADMAP.md` の #101 の行（要件 6 で参照を足す）と `collab-worker/README.md:66-67`（ルールの記述で、変更不要）だけだった。プランの最後の確認コマンドにする。

## テスト

- 依存の更新なので、新しいユニットテストは足さない。既存のテスト（`npm run verify`・`npm test`）とカバレッジの収集で確かめる。
- 確認の出力（`npm audit` の件数、`npm ls glob minimatch ws cross-spawn` の版、カバレッジの集計の有無）を PR の「テスト方法」に書く。

## 決めたこと

- `npm audit fix --force`（jest のダウングレード）も `npm audit fix` も使わず、対象だけを `npm update` で上げる（既存ルールに合わせ、`typescript-eslint` などの無関係な更新を混ぜない）。
- glob・minimatch は上流の修正を待たずに overrides で固定を試す。動かなければ overrides を入れずに残りを記録する。
- overrides は脆弱な範囲の版だけに効かせ、`minimatch@3` など対象外の版を巻き込まない。
