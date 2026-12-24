# 新しいマップの保存手順を 1 つの関数にまとめる

カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/190?project=5

## 問題

`useMapLibrary` の `createMap`・`saveCurrentAsNewMap`・`createMapFromTemplate` が、ID の決定 → 索引の書き込み → 開いた日時の記録 → セッションの確定を、それぞれに書いている。後の 2 つには、本体の書き込みと、索引の書き込みに失敗したときの本体の削除もあり、ほぼ同じ内容になっている。ブラウザの保存先への書き込みと後始末がフックの中にあり、手順を変えると 3 か所を直すことになる。

`addMapEntry` は追加したマップを開いているマップにするので、後の 2 つが続けて呼ぶ `setCurrentMap` は何も変えない。

## 決めたこと

- **`services/persistence/newMapTransaction.ts` に `writeNewMap` を置く。** ID を決め、本体（無しも可）と索引を書き、索引の書き込みに失敗したら書いた本体を消す。

  ```ts
  writeNewMap(storage: MapLibraryStorage, input: {
    index: MapIndexV1;
    name: string; // 検証済みの名前
    nowIso: string;
    generateId: () => string;
    bodyJson: string | null; // null なら本体を書かない
  }): { ok: true; id: string; index: MapIndexV1 } | { ok: false; reason: "id-unavailable" | "write-failed" }
  ```

  使用済みの ID を避ける規則も、この関数に含める。避けるのは、索引にある ID、本体が残っている ID、ID と `nowIso` の組の表示ブックマークが残っている ID（ブックマークのキーは ID と作成日時の組）。
- **フックには内部の関数を 2 つ置く。** 1 つは `writeNewMap` を呼び、失敗を通知に変え、開いた日時を記録し、セッションを確定する。もう 1 つは、`createMap` と `createMapFromTemplate` に共通する前段（名前の検証 → flush → flush の後の索引の読み直し）を行ってから 1 つ目を呼ぶ。`saveCurrentAsNewMap` は flush しないので、2 つ目を使わない。
- **経路ごとの違いは各操作に残す。**
  - `createMap`: 今のマップを flush し、本体を書かない。
  - `createMapFromTemplate`: 今のマップを flush し、テンプレートの本体を書く。
  - `saveCurrentAsNewMap`: 今のマップを flush しない（元のマップを変えずに別名で保存するため）。渡された本体を書く。
- flush が `failed` のときだけ中止し、`conflict` では作成を続ける（今と同じ。`switchMap` と枝の操作は `conflict` でも中止するので、揃えない）。
- 名前の検証は flush の前に行う（今と同じ）。索引は flush の後のものを使う（今と同じ）。
- 使わなくなる `setCurrentMap` の呼び出しをやめる。`addMapEntry` と `setCurrentMap` は変えない。

## 保つ振る舞い

操作の結果・通知の文言・書き込みの順序・flush の有無と、その結果（`failed`・`conflict`）の扱い・失敗したときに画面とセッションを変えないこと。開いた日時の記録に失敗しても、作成は成功のまま警告だけを出すこと。

## テスト

- `writeNewMap`: 本体ありとなしの成功（書かれたキーと索引の中身）、本体の書き込みの失敗（索引を書かない）、索引の書き込みの失敗（本体が残らない。本体なしでは何も消さない）、使用済みの ID を避けること（索引・本体・表示ブックマークをそれぞれ）、使える ID が無いこと（何も書かない）。
- `useMapLibrary`: 今は無い次のテストを、置き換えの前に足す。
  - `createMap`: 索引の書き込みに失敗したとき、本体のキーが 1 つも増えない。
  - `saveCurrentAsNewMap`: 本体の書き込みの失敗と、索引の書き込みの失敗のそれぞれで、本体と索引が増えず、`view` が変わらない。
  - `createMapFromTemplate`: 索引の書き込みに失敗したとき `view` が変わらない。flush が `failed` なら何も書かず、`conflict` なら作成が続く。flush で保存した後の索引を基準にする（元のマップの `updatedAt` が巻き戻らない）。
  - `createMap`・`createMapFromTemplate`: 不正な名前なら、登録した flush が呼ばれない。
- 既存のテストは変えずに通す。

## 文書

- `docs/architecture/services.md`: `newMapTransaction` を足す。
- `docs/architecture/hooks.md`: `useMapLibrary` の作成と別名保存の説明を合わせる。`pickNewMapId` が `mapLibraryState.ts` にあるという古い記述を直す（実際は `mapLibraryStorage.ts`）。
- `docs/architecture/state.md`: 「責務の分担」の保存の担当に `newMapTransaction` を足す。

## 対象外

- 最後の 1 つを削除したときに作る「無題のマップ」（`mapDeleteTransaction`）。索引へ足すのではなく置き換え、ゴミ箱への書き込みと一緒に行う。
- 枝の切り出しと、ゴミ箱・バックアップからの復元。どちらも複数のキーをまとめて戻す専用の手順（`branchMoveTransaction`・`mapTrashTransaction`・`libraryRestoreTransaction`）がある。
- 索引の書き込みに失敗した後の、本体の削除の失敗の扱い（今と同じく結果に出さない。残った本体の ID は、次に作るときに避ける）。

使用済みの ID を避ける規則は、対象外にした `mapDeleteTransaction`・`mapTrashTransaction`・`libraryRestoreTransaction`・`useMapLibraryBranchActions` にもそれぞれある。規則を変えるときは、これらも直す。
