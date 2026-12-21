# #159 ページテスト
## Global Constraints
同名設計書に従う。client/src のテストのみ。検証内容・件数を維持するため、既存テストを先に未実装の共通APIに接続してRED確認後に実装。変更ファイルlint、型検査、関連Jestを実行。変更前の全体は932スイート12938件。親が最後にclientで npm run verify。
## Task 1 deferred
client/src 内の deferred、createDeferred、deferredRead、deferredReady 全14件のローカル定義を testing/deferred.ts に統合。既存テストを実行。
Interfaces: deferred<T>() と必要な型を提供し、各ファイルのモックは未変更。親が単独コミット。
## Task 2 モック
app/testing/pageModuleMocks.ts と app/__tests__ の対象ファイルで6種類の共通モックを設計どおり置換。巻き上げと部分置換、独自処理、引数、リセット範囲を保持。変更前後のファイルごとの指定6種の行数（独自モックは維持し集計対象外）を測り半減を確認し、集計を /tmp/dmm159-counts.txt に残す。ページ系Jest全体で確認。
Interfaces: 集計結果と対象範囲を引き継ぐ。
## Task 3 記録
ROADMAP.md に実績と現在地を記載し日付、進行中Phase、次項目を確認する。
