# 名前に使えない文字の判定を 1 つにまとめる

カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/192?project=5

## 問題

タグ名・出典のタイトルとページ・フォルダー名は、制御文字と見えない書式文字を同じ規則で拒否する。その判定（`INVISIBLE_FORMAT`・`isAllowedInvisibleCodePoint`・`isControlCodeUnit`・`hasForbiddenCharacter`）の写しが、`domain/nodes/nodeTag.ts`・`domain/nodes/nodeSource.ts`・`domain/mapLibrary/mapLibraryMetaModel.ts` にある。許す文字を変えたときに 1 つだけ直し漏れると、タグでは使える文字がフォルダー名では拒否される。

## 決めたこと

- **`domain/shared/forbiddenNameCharacter.ts` に `hasForbiddenNameCharacter(value: string): boolean` を置く。** 3 つのモデルから使い、それぞれの写しを消す。正規表現と 2 つの補助の関数は公開しない。
- 判定の内容は今と同じ。
  - 拒否: 制御文字 `U+0000`〜`U+0008`・`U+000E`〜`U+001F`・`U+007F`〜`U+009F`。見えない書式文字（`Default_Ignorable_Code_Point` と `U+FFF9`〜`U+FFFB`）。
  - 許可: `U+200D`・`U+FE0E`・`U+FE0F`（絵文字に要る）。
  - `U+0009`〜`U+000D` は拒否しない。呼び出し側が先に空白としてまとめるため。この前提を関数のコメントに書く。
- 理由の説明（知見の番号を含む）は、今 `nodeTag.ts` にあるコメントを新しいファイルへ移す。
- 長さの上限・空白のまとめ・空の鍵の判定・失敗の理由は、各モデルに残す。

## テスト

- `hasForbiddenNameCharacter`: 制御文字の範囲の両端とその外側（`U+0000`、`U+0008`／`U+0009`、`U+000D`／`U+000E`、`U+001F`／`U+0020`、`U+007E`／`U+007F`、`U+009F`／`U+00A0`）、見えない書式文字（`U+200B`・`U+00AD`・`U+2060`・`U+FFF9`・`U+FFFB`・サロゲートペアの `U+E0001`）と外側（`U+FFF8` は `Default_Ignorable_Code_Point` に含まれるので拒否、`U+FFFC` は許可）、許可する 3 文字とその隣（`U+200C`・`U+200E`・`U+FE0D` は拒否、`U+FE10` は許可）、絵文字の連結、空文字列、使えない文字が末尾にある場合。
- 3 つのモデルの既存のテストは変えずに通す。それぞれが判定を使っていることは、呼び出しを外したときに既存のテストが失敗することで確かめる。検出するテストが無いものは足す。

## 文書

- `docs/architecture/domain.md`（`domain/shared/` の説明と、`nodeTag.ts` などの記述）。

## 対象外

- `nodeNoteMarkdownUrl.ts`（URL の検査なので、タブや改行も拒否する。処理は変えず、`nodeTag.ts` の判定を指すコメントの参照先だけを直す）、マップ名・ファイル名・箇条書き・AI の出力の制御文字の扱い（拒否ではなく置き換えや除去で、範囲も違う）。
- 重複を判定する鍵（`nodeTagKey` と `mapFolderNameKey`）。許可した 3 文字を除く処理を含むので、許す文字を変えるときは一緒に見直す必要がある。このことを新しい関数のコメントに書く。
