# #159 ページ系テストの共通化
client/src/app/__tests__ の文字計測、Pixi、JSON保存、イラスト生成、PNG変換、画像保存の共通モックを app/testing/pageModuleMocks.ts に集める。jest.mock は対象ファイルに残し、巻き上げ可能な jest.requireActual でファクトリを呼ぶ。実モジュールの部分置換、引数、テストごとの初期化、独自の Pixi init や専用フックの差し替えを維持。共通モック部分の前置き（登録、関連するローカル宣言と新規import、空行とコメントを除く）を各対象ファイルで半分以下にする。独自モックは集計外。
client/src 全体の deferred（createDeferred、deferredRead、deferredReady を含む）全14件を client/src/testing/deferred.ts に統合し resolve/reject を維持。タイマーなど用途固有の Promise は対象外。アプリ本体・テスト件数と検証内容を変えない。前後の件数、モック行数、全体verifyで確認する。
