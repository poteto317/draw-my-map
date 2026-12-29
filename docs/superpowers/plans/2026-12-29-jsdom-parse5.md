# Jest が使う parse5 を更新する実装計画

**目的**　[かんばん #215](https://scrum-board-ajs5phscdq-an.a.run.app/items/215?project=5) と[設計](../specs/2026-12-29-jsdom-parse5-design.md) に従い、開発用の依存に残る GHSA-wp8c-jm64-5g84 を取り除く。

**構成**　Node.js 24、npm、既存の Jest と jsdom を使用する。以下の npm コマンドは `client` から実行する。最初に `node -v` と `npm -v` を確認し、Node が `.nvmrc` 指定の 24 系でなければ切り替えてから両方の版を確認し直す。依存指定とロックファイルは同じコミットに含める。

## Global Constraints

- 本番依存、Jest、jsdom、既存の overrides、テストの設定は維持する。強制修正、依存の解決を緩めるオプション、テストの除外は行わない（L-1799）。
- 更新前に検査を追加し、旧版で失敗を確認する。ロックファイルの取得元、整合性情報、インストールスクリプトの有無を確認してから依存をインストールする（L-7829）。コミットは親が行う。
- 実際の環境をロックファイルと合わせるため、インストール後の検証には `npm ci` を使う（L-1599、L-8232）。監査や互換性の確認で問題が残る場合、完了扱いにしない。

## Review Focus

1. 二つの経路で実際に読む版とロックファイルの一致、jsdom の通常の HTML 処理、監査の結果を照合する（L-7594）。
2. 変更がテスト環境の `parse5` と `entities` に限られ、他のパッケージへ指定が広がらないことを確認する。

### Task 1: Jest の依存経路を修正版に更新する

**Files**　`client/package.json`、`client/package-lock.json`。

**Interfaces**　`jest-environment-jsdom` 配下の `jsdom` と `@types/jsdom` が `parse5` の修正版に解決される。既存の Jest テストとアプリの API はそのまま使える。

- [x] `node -v` と `npm -v` の結果を記録する。更新前に一時検査を作り、Node の `createRequire` で各経路から解決した `parse5` がロックファイルの開発依存と一致し、安定版の 8.1.1 以上に解決されることを検査する。7.3.0 で失敗を確認し、`npm audit` の報告と照合する。検査は作業記録に残す。上流の依存構造を固定する条件はアプリのテストに組み込まない。
- [x] `overrides` をテスト環境内に限定し、対象の `parse5` に `^8.1.1` を指定する。`npm install --package-lock-only --ignore-scripts` 後の差分で、変更パッケージが `parse5` と `entities` だけであることと、取得先・整合性情報と `hasInstallScript` の有無を確認する。
- [x] `npm ci`、`npm ls --depth=0`、`npm ls parse5 --all` 後に同じ検査を実行する。`npm audit` と `npm audit --omit=dev` の両方で報告 0 件を確認する。
- [x] `npm test -- --runInBand standaloneHtmlDocument createStandaloneHtmlExport editableTarget` で HTML の解析と DOM の操作を確認する。通常の HTML で文字参照とシリアライズも確認する。

### Task 2: 更新結果とロードマップを記録する

**Files**　`docs/roadmap-history.md`、`ROADMAP.md`。

**Interfaces**　Task 1 の実測結果を用い、テスト環境への対処と本番依存への影響を区別する。

- [x] 履歴に #215 と設計へのリンク、依存の範囲、検証結果を記載する。ロードマップの現在地・該当する項目・最終更新を合わせ、進行中の Phase、次の未完了項目、本番準備の保留を維持する。
- [x] `git diff --check` と履歴・リンクの照合を行う。親が `node -v` と `npm -v` の実測値を記録し、`npm ci` と `npm run verify` を PR 作成前とマージ前に実行する。クリーンインストール後に両方の監査を再確認する。
