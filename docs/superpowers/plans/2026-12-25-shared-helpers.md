# 同じ処理の写しをまとめる 実装計画（#196）

設計: `docs/superpowers/specs/2026-12-25-shared-helpers.md`

## Global Constraints

- 画面の動作・文言・保存する値・API の応答・公開している関数の形は変えない（設計で移すと決めた関数の置き場所は除く）。
- テストを先に足し、変更前のコードで通ること（新しい関数の直接のテストは、関数が無くて失敗すること）を確かめてから変える。
- まとめた関数を 1 か所ずつ壊し、使う側のテストが失敗することを確かめ、控えから戻す。
- 項目ごとにコミットを分けるので、1 つのファイルを 2 つの項目で変えるときは、別の hunk にする。
- サブエージェントはコミット・ステージ・ブランチ操作をしない。`docs/` と `ROADMAP.md` は Task 4 だけが変える。
- 知見: L-408（押し続け）、L-474（変換中）、L-752（環境変数と SDK）、L-044（不正な値）、L-669（壊れたメタデータに書かない）、L-017（ログ）。

## Task 1: 入力欄とボタンのキー操作（項目 1）

**Files:** `client/src/components/layout/imeKeyboard.ts`（新規）と、設計の項目 1 に挙げたファイル、それぞれのテスト

**Interfaces:** Produces `isImeKeyEvent(event: KeyboardEvent): boolean`、`suppressFormInputEnterKey(event: KeyboardEvent<HTMLElement>): void`（どちらも React のイベント）、`guardSingleClick(handler: (() => void) | undefined)`

- [x] `NodeTaskSection`・`NodeCustomAttributesSection` に、変換中（`isComposing`・`keyCode` 229）と押し続けの Enter で保存しないテストを足し、変更前で通す
- [x] `imeKeyboard.ts` の直接のテストを足し、失敗を確かめてから実装する
- [x] 写しを置き換え、関係するテストを通す
- [x] ボタンの押し続けを `preventRepeatedActivationClick` に、`MapLibraryTrashScreen`・`MapLibraryDeleteConfirm` を共有の `guardSingleClick` に置き換える
- [x] 壊して検出を確かめる

## Task 2: 画面の状態を変える操作と、値の検証（項目 2・4・5・6）

**Files:** `client/src/hooks/mapLibraryMetaActions.ts`・`stateChangeOutcome.ts`・`useMapTourActions.ts`・`useMapLearnActions.ts`・`useShareCommentsController.ts`、`client/src/domain/nodes/mapViewSnapshotShape.ts`（新規）、`client/src/domain/shared/codePointLength.ts`（新規）、設計の項目 4・6 に挙げたファイル、それぞれのテスト

**Interfaces:** Produces `isMapViewSnapshot(value: unknown): value is MapViewSnapshot`、`codePointLength(text: string): number`、`normalizeTourSnapshot(snapshot: MapViewSnapshot, nodes: readonly Node[], nodeIdSet: ReadonlySet<number>): MapViewSnapshot | null`、`applyStateChangeWithOutcome(applyStateChange, compute, notRunOutcome?)`

- [x] 項目 2: 7 つの操作のテストを見て、対象なし・変更なし・書き込み失敗・確かめる順・書き込みの回数で足りないものを足し、まとめる
- [x] 項目 4: 新しい 2 つの関数のテストを足して実装し、ツアーとブックマークの写しを置き換える。正規化は、形の検証より後ろだけを 1 つにする（追加・上書きの操作に形の検証を足さないことを確かめるテストを、変更前で通して足す）
- [x] 項目 5: ツアーの 8 つと学習の 3 つの操作のテストを見て、更新の関数が呼ばれないとき・反映できないとき・計画の失敗で足りないものを足す。`applyStateChangeWithOutcome` に省略できる引数を足し、置き換える
- [x] 項目 6: `isRecord`・`hasOnlyKeys` の写しを置き換える
- [x] 壊して検出を確かめる

## Task 3: サーバーの設定とテストの補助（項目 3・7）

**Files:** `client/src/server/common/readEnv.ts`・`openaiClientOptions.ts`（新規）、設計の項目 3 に挙げたファイル、`client/src/testing/shareCommentFixtures.ts`（新規）、設計の項目 7 に挙げたテスト

**Interfaces:** Produces `readEnv(env: Record<string, string | undefined>, name: string): string | undefined`、`OPENAI_BASE_URL`、`OpenAIClientOptions`、`createOpenAIClientOptions(apiKey: string, timeout: number): OpenAIClientOptions`

- [x] 項目 3: 直接のテストを足して実装し、置き換える。2 つの生成の関数が SDK に渡す設定の全項目を、既存のテストが見ているかを確かめ、無ければ足す。共有の設定のテストは文字どおりの値で比べる
- [x] 項目 7: `Blob` を読む写しと、共有のコメント・通知の見本を置き換える。テストの件数と名前が変わらないことを確かめる
- [x] 壊して検出を確かめる

## Task 4: 文書と検証

- [x] `docs/architecture/` の、移した関数に触れている記述と、`testing.md` の補助の一覧を直す
- [x] `ROADMAP.md` と `docs/roadmap-history.md` を更新する
- [x] `client` で `npm run verify` と同じ内容を実行する
