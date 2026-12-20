# #144 全マップ検索の再利用と更新表示

## Global Constraints
同日の search-cache 設計に従う。Jest で先に RED を確認する。検索の一致優先順、抜粋の元表記、件数、保護モードとフォーカスを維持する。永続化や全接頭辞の事前正規化を行わない。

## Task 1 検索対象の正規化結果の再利用
- client/src/domain/search/crossMapSearch.ts 周辺でノード単位に正規化済みフィールドを保持する。不要なノードを解放できるようにする。長文抜粋は元文字列と正規化後の位置対応を使う。
- 異なる検索語による2回目以降に検索語以外の normalize が0回であることを全フィールドと長文で検証。NFKCで長さが変わる文字、絵文字、更新後の検索を確認する。関連 Jest と型検査を実行。
- Interfaces は既存の searchCrossMapCorpus の引数と返却形式を維持。

## Task 2 入力優先と検索中の表示
- CrossMapSearchDialog で useDeferredValue を使い、更新中は前回の結果を薄く残して「検索中」と示す。選択状態を読み上げず、クリック・ホバー・矢印・Enter の旧結果への操作を無効にする。最新結果で再開する。
- 更新待ちと完了をテストで再現し、IME、Escape、読み上げと最新結果への移動を確認。関連 Jest と型検査を実行し機能仕様書を更新する。
- Interfaces は既存ダイアログの操作と更新中のみ選択不可の表示。

## Task 3 ROADMAP.md
前2タスクの Interfaces に合わせ完了記録、現在地、進行中Phase、次の未完了項目、最終更新を確認・更新する。親が client で npm run verify を実行する。各責務とテストをまとめてコミットする。
