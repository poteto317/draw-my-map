# #160 機能別テスト
## Global Constraints
同名設計に従う。client/src の対象テストと専用ヘルパーのみ。対象ごとに既存テストを先に分割し未実装のヘルパー参照でREDを確認後、共通の準備と後始末を抽出。独自の処理は適用範囲を維持し、モックの登録順に注意。it 定義と describe の名前を維持。分割先は元の名前で始め .test.tsx で終える。ヘルパーも各1200行以下。対象Jestを --json --outputFile=/tmp/dmm160-N.json（Nはタスク番号）で実行し、/tmp/dmm160-base.json の元ファイルと fullName の多重集合を照合。型検査、対象lint、行数と it 定義数を確認。対象ごとにコミット。最後に親が client の npm run verify を実行する。
## Task 1
hooks/__tests__/useMapLibrary.test.tsx をライブラリ操作、バックアップ、複数タブなどで分割。Reactのモックを維持。
Interfaces: 他タスクと共用しない専用ヘルパー、集計結果。
## Task 2
components/map/__tests__/MapEditor.test.tsx を編集、表示、出力などで分割。副作用import順を維持。モック移動時は components/layout/__tests__/dynamicChunkLoading.test.tsx の参照先も実際の登録場所に追従させ、同じ検証を維持。
Interfaces: Task 1 と同様。
## Task 3
hooks/__tests__/useMapEditorCollab.test.tsx をセッション、同期、送信などで分割。動的importの検証を保持。
Interfaces: Task 1 と同様。
## Task 4
ROADMAP.md の現在地と該当項目に実績を記載し日付・進行中Phase・次項目を確認。
