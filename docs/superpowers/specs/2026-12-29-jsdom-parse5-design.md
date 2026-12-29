# Jest のテスト環境で使う parse5 の更新

[かんばん #215](https://scrum-board-ajs5phscdq-an.a.run.app/items/215?project=5)

`client` の `jest-environment-jsdom` 30.5.2 は、`jsdom` 26.1.0 と `@types/jsdom` 21.1.7 の両方から `parse5` 7.3.0 を参照している。[GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84) の対象に含まれ、[8.1.1 で修正された](https://github.com/inikulin/parse5/releases/tag/v8.1.1)。この経路は開発用の依存に限られる。

## 決めたこと

- `client/package.json` の [npm overrides](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#overrides) で、Jest のテスト環境から参照する対象範囲の `parse5` を `^8.1.1` に上げる。実行用と型定義用の両方を含める。本番の依存と既存の他の指定を維持する。
- Jest と jsdom は現在の組み合わせを保つ。jsdom のメジャー更新は DOM 全体の仕様と対応する Node の版に影響する。強制的な自動修正による Jest 環境のダウングレードも行わない。
- `package-lock.json` の差分を `parse5` と、その版が要求する `entities` に限定する。Node 24 で jsdom から ES モジュールの `parse5` を読み込めることを実測する。アプリの動作や Jest の変換設定は変えない。
- 上流の更新で両経路とも対象外の版に解決できるようになったら、指定を外した状態でロックファイルを再生成して以下の確認をやり直す。

## 受け入れ条件

`client` で `npm install --package-lock-only --ignore-scripts` を実行し、変更されたパッケージと取得先、整合性情報、`hasInstallScript` の有無を確認する。確認したロックファイルを使って `npm ci` を実行した後に `npm ls parse5 --all` と実際の読み込み先を照合する。`npm audit` と `npm audit --omit=dev` がどちらも 0 件になり、ロックファイルの変更が対象の依存に収まることを確かめる。Jest から実際に HTML を読み書きするテストを実行し、`npm run verify` の全工程の成功を確認する。
