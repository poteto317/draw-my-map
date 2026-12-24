# 箇条書きとファイルの取り込みの、プレビュー画面と確定の処理を共通化する

カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/188?project=5

## 問題

`OutlineImportPreviewScreen` と `ExchangeImportPreviewScreen` は、見出し・要約・警告・プレビュー・追加先の選択・ボタンの構造が同じ写しで、既に食い違っている。

- 親が見つからないとき、ファイルの取り込みは「子として追加」を無効にするが、箇条書きは選べるまま。
- 長い親ラベルの折り返しの指定は、箇条書きだけにある。

`useOutlineImport` と `useExchangeImport` の `submit` も、追加先の解決 → 挿入 → 親の展開までが同じ写しになっている。

## 決めたこと

- **親が見つからないときは、両方とも「子として追加」を選べるままにし、確定したときにエラーを出す。** 確定時のエラーは両方とも実装済みで、変えるのはファイルの取り込みのラジオボタンの `disabled` だけ。
  - 箇条書きの仕様（`docs/specifications/features.md` 13.6 節）がこの動作を定め、ファイルの取り込みの追加先も「13.6 節と同型」（35.2 節）なので、今の `disabled` のほうが仕様とずれている。
  - `disabled` にすると、先に「子として追加」を選んでいた人は、選んだまま無効になった項目を見ることになり、確定を押すまで理由が分からない点は変わらない。
  - どちらの動作でも、見つからない親へ追加されることは無い。候補なしとマップの置き換わりは `resolveForestImportInsertionTarget` が、今のマップに親の ID が無い場合は `insertNodeForest` が、どちらも `parent-missing` で拒む。
- **長い親ラベルは、両方とも折り返す。**
  - 実装後の実ブラウザの確認で、箇条書きの既存の指定（`break-words` と `[overflow-wrap:anywhere]` の併記）では折り返されず、ダイアログからはみ出すことが分かった。生成 CSS では `break-words` が後に出て勝ち、`<fieldset>` の最小幅（`min-content`）が縮まないため。ラベルの行は `[overflow-wrap:anywhere]` だけにする。箇条書きの取り込みでも、長いラベルが折り返されるようになる。
- **共通の画面 `ForestImportPreviewScreen` を作る。** 要約（文字列）と警告（「注意: 」を付ける前の文字列の一覧）を props で受け取り、それ以外は今の箇条書きの画面と同じ props にする。`OutlineImportPreviewScreen` と `ExchangeImportPreviewScreen` は、要約と警告を組み立てて共通の画面へ渡すだけにする。ダイアログから見た props は変えない。
- **`OutlineParentCandidate` の型は、値を作る関数と同じ `outlineParentCandidate.ts` へ移す。** 今は、箇条書きの画面のファイルをファイルの取り込みの画面が import している。
- **確定の共通部分は `hooks/submitForestImport.ts` の関数にする。** 追加先を解決し、挿入し、子として追加したときだけ親を展開して、件数または失敗の理由を返す。文言・通知・画面の状態の更新は、状態の持ち方が違うので各フックに残す。
- ファイルの読み込み・解析・競合の制御と、フック全体は統合しない。

## 保つ振る舞い

上の 2 点以外の表示・文言・`aria` 属性・フォーカス・押し続けとダブルクリックの防止・通知。失敗のときにマップ・選択・履歴・画面を変えないこと。

## テスト

- 両方の画面に同じ条件のテストを当てる（同じ表から 2 つの画面を描画する）: 親なし（文だけでラジオボタンなし）、親が見つからない（選べて `onTargetChange("child")` を呼ぶ）、長いラベル（折り返しの指定がある）、押し続けの Enter と Space、ダブルクリックの続き。折り返しは class の指定だけを確かめる。実際の折り返しは、実装後に実ブラウザで長いラベルの行の `scrollWidth <= clientWidth` を見る。
- `submitForestImport`: ルートへの追加では展開しない。子への追加では成功したときだけ親を展開する。親が見つからない（候補なし・マップの置き換わり）ときは挿入を呼ばない。挿入が失敗したとき（`parent-missing` を含む）は展開せず、理由を返す。
- `useExchangeImport`: 親が見つからない状態で子を選んで確定すると、ダイアログ内の `alert` が出て、画面は変わらず、ルートを選び直せば追加できる。既存のテストが確かめているので、変えずに通す。
- 既存のテストは変えずに通す。import 元の変更だけは許す。

## 文書

- `docs/architecture/components.md`・`hooks.md`: 共通の画面と関数の役割。
- `docs/specifications/features.md` 35.2 節（ファイルの取り込み）: 親が見つからないときの動作。箇条書き（13 章）の記述は変えない。

## 対象外

- 入力の画面、ダイアログの枠、2 つのフックの統合。
- `exchangeMessages.ts` の、箇条書きの文言をそのまま返す関数。ただし、共通の画面へ移って使われなくなる `EXCHANGE_ROOT_TARGET_LABEL` は消す。
