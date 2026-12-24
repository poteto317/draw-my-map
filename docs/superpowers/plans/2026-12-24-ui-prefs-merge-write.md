# #187 UI 設定を「最新を読んでから変えた項目だけ差し替える」保存にする — 実装計画

**Goal:** 別のタブで変えた UI 設定を消さないようにし、保存先の解決とメモリの代替を1つにまとめる。

設計書: `docs/superpowers/specs/2026-12-24-ui-prefs-merge-write.md`

## Global Constraints

- 作業は `client/` 内。テストを先に書き、失敗を確かめてから実装する。既存のテストは、設計書が置き換えると書いた1件のほかは変えない。
- 保存の形式（キー、項目、値の範囲、修復の規則）を変えない。
- 書く直前に最新を読み、変えた項目だけを差し替える（L-921）。読めないときは書かない（L-669）。ストレージの例外を外へ出さない（L-056）。
- 感度とミニマップは書き込みに失敗しても画面に反映し、Dock は成功したときだけ反映する。
- フックから `window.localStorage` を直接参照しない。
- コミットは実装者が行わず、メインセッションが責務ごとに行う。

## Task 1: 保存先の解決を1つにまとめる

**Files**
- 追加: `client/src/services/persistence/localPrefsStorage.ts`、`client/src/services/persistence/__tests__/localPrefsStorage.test.ts`
- 変更: `client/src/services/layoutSnapStorage.ts`、`client/src/hooks/useLayoutSnapPrefs.ts`、`client/src/hooks/useUiPrefs.ts`（解決の置き換えだけ）
- テスト（追加のみ）: `client/src/hooks/__tests__/useLayoutSnapPrefs.test.tsx`、`client/src/hooks/__tests__/useUiPrefs.test.tsx`

**Interfaces（後続が使う）**

```ts
/** localStorage。使えないときは、ページを開いている間だけ値を保つメモリの代替（常に同じもの） */
export function resolveLocalPrefsStorage(): MapLibraryStorage;
```

- [x] `localPrefsStorage.test.ts` を書く: 使えるときは `window.localStorage` を返す。`window.localStorage` の getter を例外にすると、2回の呼び出しが同じ代替を返し、`setItem` した値を `getItem` で読め、`length`・`key`・`removeItem` が働く。例外にした getter はテスト後に元へ戻し、代替に書いた値も消す。
- [x] `useLayoutSnapPrefs.test.tsx` に、`window.localStorage` の getter が例外のとき、引数なしで描画して `setShowGrid(true)` した後も `prefs.showGrid` が `true` のままであることを足す。
- [x] `useUiPrefs.test.tsx` に、同じ条件で引数なしで描画し、感度を変えて `unmount` した後、もう一度描画しても変えた感度が読めることを足す（`rerender` だけでは state が値を保つので、直す前でも通ってしまう）。
- [x] フックの2つのテストは、getter を戻す前に、代替に書いた値を `resolveLocalPrefsStorage().removeItem(<キー>)` で消す。
- [x] `localPrefsStorage.test.ts` が、モジュールが無いために失敗することを確かめる。フックの2つのテストは、後始末の行と `localPrefsStorage` の import を足す前に実行し、値が既定に戻るために失敗することを確かめる（import があると、モジュールが無いという別の理由で落ちる）。
- [x] `resolveLocalPrefsStorage` を、`getBrowserMapLibraryStorage()` が `null` ならモジュールに1つだけ持つ代替（初回に作る）を返す形で実装する。代替を作る関数は同じファイルに置き、公開しない。
- [x] `layoutSnapStorage.ts` の `createInMemoryMapLibraryStorage`・`resolveLayoutSnapStorage` と `useUiPrefs.ts` の `resolveUiPrefsStorage` を消し、2つのフックの既定引数を `resolveLocalPrefsStorage()` にする。
- [x] `npx jest src/services src/hooks/__tests__/useLayoutSnapPrefs.test.tsx src/hooks/__tests__/useUiPrefs.test.tsx`、`npx tsc --noEmit`、変更ファイルの `npx eslint` が通る。

## Task 2: 最新を読んで変えた項目だけを差し替える

**Files**
- 変更: `client/src/domain/uiPrefs/uiPrefsCodec.ts`、`client/src/services/persistence/uiPrefsStorage.ts`、`client/src/hooks/useUiPrefs.ts`
- テスト（追加のみ）: `client/src/domain/uiPrefs/__tests__/uiPrefsCodec.test.ts`、`client/src/services/persistence/__tests__/uiPrefsStorage.test.ts`、`client/src/hooks/__tests__/useUiPrefs.test.tsx`

**Interfaces**

```ts
// uiPrefsCodec: 無い・壊れているときに使う値を渡せるようにする（省略時は今と同じ既定値）
export function decodeUiPrefs(raw: string | null, fallback?: UiPrefsV1): DecodeUiPrefsResult;

// uiPrefsStorage
export type UiPrefsPatch = Partial<Omit<UiPrefsV1, "version">>;
export type UiPrefsWriteResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "quota" | "write-error" | "read-error" };
/** 無い・壊れている・読めないときは fallback（省略時は既定値）を返す */
export function readUiPrefs(storage: MapLibraryStorage, fallback?: UiPrefsV1): UiPrefsReadResult;
/** 書く直前に最新を読み、patch の項目だけを差し替えて書く。読み取りの例外では書かない */
export function updateUiPrefs(
  storage: MapLibraryStorage,
  patch: UiPrefsPatch,
  fallback: UiPrefsV1,
): UiPrefsWriteResult;
```

`useUiPrefs` の戻り値の型と `SetDockLayoutResult` は変えない。

- [x] コーデックのテストを足す: `null` と壊れた JSON とオブジェクトでない JSON で `fallback` の値になる。読めた文書では `fallback` を使わない。
- [x] `updateUiPrefs` のテストを足す（設計書の「テスト」の `updateUiPrefs` の項目すべて）。
- [x] `useUiPrefs` のテストを足す（設計書の「テスト」の `useUiPrefs` の項目すべて）。別のタブの書き込みは、描画の後に渡した `storage` の `setItem` を直接呼んで再現する（イベントを送らない場合に、別の項目を変えても残ることを見る）。誤った実装でも通ることを防ぐため、次のように書く。
  - 解除後: `storage.getItem` を `jest.spyOn` し、`unmount` 後のイベントで呼ばれないことを見る。
  - 関係の無いキー: 先に UI 設定の保存値を別の値へ書き換えてから、別のキーのイベントを送る。
  - 壊れた値・読み取りの例外: 3項目とも既定値でない保存値から描画し、画面の値が保たれることを見る。描画後に読み取りを例外にするには、`createRecordingStorage` に渡した `options` の `failGetItem` を後から `true` にする。
  - `key: null`: 保存値を別の値に書き換えて送ると反映される。保存値を消して送ると画面の値を保つ。
  - 読み取りが例外のときの変更: 感度とミニマップは画面に反映され、`setDockLayout` は `ok: false` を返して配置が変わらず、`setItem` は呼ばれない。
- [x] 失敗することを確かめる。直す前に失敗するのは、`fallback`、`updateUiPrefs`、「別のタブの変更が残る」3件、`storage` イベントでの反映（`key: null` を含む）、読み取りの例外で `setItem` を呼ばないこと。関係の無いキー・壊れた値・解除後・同じ `act` での連続した変更は、直す前から通ってよい回帰の確認とする。
- [x] コーデックとサービスを実装する。`updateUiPrefs` は `getItem` の例外で `read-error` を返し、`decodeUiPrefs(raw, fallback).document` に `patch` を重ねて `writeUiPrefs` で書く。
- [x] `useUiPrefs` を直す。
  - 手元の文書（`documentRef`）と、3項目をまとめて組み立てる関数群を消す。
  - 画面の設定と、同期で更新する `prefsRef` を1つの関数で一緒に進める（同じ `act` の中の連続した変更で前の変更を失わないため）。
  - 感度とミニマップ: 画面へ反映してから `updateUiPrefs`。Dock: `updateUiPrefs` が成功したときだけ反映。
  - `subscribeStorageEvent` を effect で購読し、キーが `UI_PREFS_STORAGE_KEY` か `null` のときだけ `readUiPrefs(storage, prefsRef.current)` の結果を反映する。
- [x] `npx jest src/domain/uiPrefs src/services/persistence src/hooks/__tests__/useUiPrefs.test.tsx src/components/map/__tests__/MapEditorDock.test.tsx`、`npx tsc --noEmit`、変更ファイルの `npx eslint` が通る。

## Task 3: Dock のカスタマイズのキャンセルで保存しない

**Files**: `client/src/hooks/useDockCustomizeSession.ts`、`client/src/hooks/__tests__/useDockCustomizeSession.test.tsx`

- [x] 「cancelCustomize は適用前スナップショットへ復元して閉じる」を「cancelCustomize は保存せずに閉じる」に置き換える: 下書きを変え、開いている間に `visibleSlotIds` が別の値になっても（`rerender`）、キャンセルで `setDockLayout` が呼ばれず、閉じる。開き直すと下書きは今の `visibleSlotIds` になる。開いている間の `visibleSlotIds` の変化で下書きが変わらないことも確かめる。
- [x] 失敗することを確かめる。
- [x] `applyBaselineRef` と `restoreBaseline` を消し、`cancelCustomize` は閉じるだけにする。コメントを今の動作に合わせる。
- [x] `npx jest src/hooks/__tests__/useDockCustomizeSession.test.tsx src/components/map/__tests__/MapEditorDock.test.tsx`、`npx tsc --noEmit`、変更ファイルの `npx eslint` が通る。

## Task 4: 文書と全体の検証

- [x] `docs/architecture/services.md` の `services/persistence/` に `localPrefsStorage.ts` と `uiPrefsStorage.ts`、`docs/architecture/hooks.md` に `useUiPrefs.ts` と `useDockCustomizeSession.ts` の項目を足す（既にあれば直す）。書き込みの規則、別のタブの反映、読めないときの扱いを書く。
- [x] `docs/testing/browser-test-cases.md` の AS 節の末尾に、2つのタブで Dock と感度を別々に変えて両方が残ることの確認を、既存の書式で足す。
- [x] `ROADMAP.md` の「現在地」の直近の完了内容を #187 に替え、#185 の記載を `docs/roadmap-history.md` の「改善と検証の記録」の先頭へ移す。「最終更新」の日付、進行中の Phase、次の未完了項目を確かめる。
- [x] `client` で `npm run verify` を実行し、成功を確かめる。

## Task 5: 操作の途中で Dock を入れ替えない（ローカルレビュー第1周の指摘）

**Files**
- 追加: `client/src/hooks/useHeldWhile.ts`、`client/src/hooks/__tests__/useHeldWhile.test.ts`
- 変更: `client/src/components/map/MapEditor.tsx`、`client/src/components/share/ShareNotificationsControl.tsx`
- テスト（追加のみ）: `client/src/components/map/__tests__/MapEditorDock.test.tsx`、`client/src/components/share/__tests__/ShareNotificationsControl.test.tsx`

**Interfaces**

```ts
/** held の間は、held になる直前の値を返し続ける。終わると最新の値を返す */
export function useHeldWhile<T>(value: T, held: boolean): T;
```

- [x] `useHeldWhile` のテストを書く: held でなければ最新を返す。held の間に値が変わっても直前の値を返す。held が終わると最新を返す。もう一度 held になると、その直前の値を保つ。held で始まったときは最初の値を保つ。
- [x] `MapEditorDock.test.tsx` に、設計書の「テスト」の「Dock の並びを保つこと」の項目をすべて足す。別のタブの変更は、`localStorage` を書き換えて `storage` イベントを送って再現する。
- [x] 失敗することを確かめる（印刷設定のダイアログが消えて `inert` が残る、音声入力の停止ボタンが消える）。カスタマイズ中とすぐに反映する場合は、直す前から通ってよい回帰の確認とする。
- [x] `useHeldWhile` を、描画中に ref を読み書きせず、state の描画中の調整で実装する。
- [x] `MapEditor.tsx` の `buildEditorDockSlots` に渡す `visibleSlotIds` を、`editorModalsBlockEditing || listening` の間は保つ。`useDockCustomizeSession` には最新の値を渡し続ける。
- [x] `ShareNotificationsControl` が外れたときに `onClose` を呼び、受信箱の開閉の状態を閉じた状態へ戻す。
- [x] `docs/architecture/hooks.md` に `useHeldWhile.ts` の項目を足す。
- [x] `npx jest src/hooks/__tests__/useHeldWhile.test.ts src/components/map/__tests__ src/components/share`、`npx tsc --noEmit`、変更ファイルの `npx eslint` が通る。
- [x] `client` で `npm run verify` をもう一度実行し、成功を確かめる。
