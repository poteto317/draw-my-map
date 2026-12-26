# domain の規則の重複をまとめ、責務ごとに分ける 実装プラン（#224）

> **For agentic workers:** `AGENTS.md` のとおり、タスクごとに新しいサブエージェントを 1 つずつ起動して進める。各タスクの後に、実装者とは別のサブエージェントがレビューする。

**Goal:** `client/src/domain` の規則の重複をまとめ、変わる理由の違う処理を分ける。動作は変えない。

**設計:** `docs/superpowers/specs/2026-12-26-domain-responsibilities.md`（以下「設計」。項目の番号は設計の「決めたこと」の番号）

## Global Constraints

- 画面の動作・文言・保存する値・JSON のキーの順・API の応答・公開している関数の結果を変えない。
- 設計の「対象外」に触らない。設計に無い整理は足さず、気づいたことは報告に書く。
- 新しい関数には直接のテストを先に書き、失敗（RED）を確かめてから実装する。既存の動作を固定するテストは、変更前のコードで通ることを確かめてから置き換える。
- 既存のテストの期待値を変えない。変えてよいのは import 先と、設計が決めた引数の形、`CommandDefinition` を直に組み立てる見本への 3 項目の追加だけ。移すだけのテストは件数と名前を保つ。
- まとめた関数は、使う側を 1 か所ずつ壊してテストが失敗することを確かめ、必ず元に戻す。
- 数値の計算は演算の順と式の形を変えない（L-236）。
- 再 export のためだけのファイルを残さない。循環 import を作らない。各タスクの終わりに、`client` で `node ../.claude/dev-flow/unused.cjs`（git 管理外の調査用。約 10 秒）を実行し、循環が変更前（`nodeTree.ts` と `nodeEditLock.ts` の 1 件）より増えていないことを確かめる。
- コメントは日本語で、理由だけを書く。規則の理由を書いた既存のコメントは、規則と一緒に移す。
- 各タスクの終わりに、`client` で触ったディレクトリのテスト（`npx jest <パス>`）、`npx tsc --noEmit`、触ったファイルの `npx eslint` を通す。コミットはしない。

## Task 1: 文書の任意項目と Yjs の分割（項目 1・2）

**Files:** 新規 `domain/persistence/mapDocumentRelatedEntities.ts`・`mapDocumentOptionalFields.ts`、`domain/collab/mapDocumentYjsWrite.ts`・`mapDocumentYjsRead.ts`・`mapDocumentYjsShared.ts`。変更 `domain/persistence/mapDocumentDecoder.ts`・`mapDocumentEncoder.ts`・`mapDocumentState.ts`、`domain/clipboard/subtreeClipboardCodec.ts`、`mapDocumentYjs` を import するファイル。削除 `domain/collab/mapDocumentYjs.ts`

**Interfaces:** Produces `normalizeMapDocumentRelatedEntities(raw: { relations?: unknown; groups?: unknown; branchLayouts?: unknown }, nodeIdSet: ReadonlySet<number>)`、`MapDocumentOptionalFields`、`normalizeMapDocumentOptionalFields(raw, nodes): MapDocumentResult<MapDocumentOptionalFields>`、`projectMapDocumentOptionalFields(fields)`、`createMapDocument(nodes, layoutMode, options)`

- [x] 変更前のコードで通る固定のテストを確かめ、無ければ足す: 既定値と同じ `layoutSpacing` を decoder が残すこと、version 1・2 で任意項目（不正な値を含む）を読まないこと、decoder・Yjs・clipboard の 3 か所それぞれで、relations と groups の ID が重なると relation が残り group が落ちること、書き出しの項目の順、Yjs の不正な任意項目が `invalid-document` になること
- [x] 正規化と書き出しの共有の関数を、直接のテストから作る
- [x] decoder・encoder・clipboard・Yjs を共有の関数へ置き換える
- [x] `mapDocumentYjs.ts` を 3 つに分ける。`-0` を 0 にすること、`keepParentId`、キャッシュで同じ参照を返すことのテストが残っていることを確かめる
- [x] 壊して検出を確かめる

## Task 2: AI の構造の提案（項目 3）

**Files:** 新規 `domain/shared/safeInteger.ts`、`domain/aiAssist/aiStructureProposalBuild.ts`・`aiStructureProposalApply.ts`・`aiStructureProposalMessages.ts`・`aiClassifyReorderValidation.ts`。変更 `aiStructureProposal.ts`・`aiAssistOutput.ts`、`domain/nodes/reorderAllSiblings.ts`、使う側

- [x] `shared/safeInteger.ts`（`isSafeInteger`・`isPositiveSafeInteger`）を直接のテストから作り、`domain/aiAssist/` の判定を置き換える
- [x] 適用の固定のテストを確かめ、無ければ足す: 種類の混ざった提案の適用の順、追加の ID の割り当ての順、`unchanged` の並べ替えを件数に数えないこと、途中の失敗の理由
- [x] 型・生成・適用・文言に分け、適用の種類ごとの処理を関数に分ける
- [x] 分類・並べ替えの検証を移し、`sameIdMultiset` を 1 つにする。`nodeById` は両方のファイルが使うので `nodes/nodeTree.ts` に置き、複製しない
- [x] テストを移した先のファイルに合わせて分け、件数を比べる

## Task 3: 名前・取り込み・検索（項目 4・5・6）

**Files:** 新規 `domain/shared/nameComparisonKey.ts`・`normalizeSingleLineName.ts`、`domain/exchange/collectForestItems.ts`、`domain/search/searchableUrl.ts`・`noteSnippet.ts`。変更 `domain/nodes/nodeTag.ts`・`nodeSource.ts`、`domain/mapLibrary/mapLibraryMetaModel.ts`、`domain/exchange/opmlCodec.ts`・`freemindCodec.ts`・`xmindCodec.ts`、`domain/search/crossMapSearch.ts`・`nodeLabelSearch.ts`、使う側、旧名をコメントで指す `domain/shared/forbiddenNameCharacter.ts`・`types/node.ts`

**Interfaces:** Produces `nameComparisonKey(name: string): string`、`normalizeSingleLineName(input: string, limits: { inputMaxLength: number; maxLength: number; countLength: (value: string) => number })`、`collectForestItems<T>(roots: readonly T[], reader: { childrenOf; labelOf; noteOf })`、`searchableUrls(url: string): readonly string[]`

- [x] 名前の固定のテストを確かめ、無ければ足す: 絵文字を含むフォルダー名の上限、絵文字 40 個の間に空白 180 個を入れた名前が `too-long` になること（先行判定は `string.length`）、出典の空のページが「無し」になること
- [x] 名前の鍵と正規化を作って置き換える
- [x] 取り込みの走査を作って置き換える。兄弟と深さの順、`parentIndex`、切り詰めの警告が 1 回だけ出ることのテストを確かめる
- [x] 検索の 2 つを分ける。`decodeURI` できない URL と、元と同じになる URL のテストを確かめる
- [x] 壊して検出を確かめる

## Task 4: ロック・木・配置（項目 7・8）

**Files:** 新規 `domain/nodes/nodeLockUpdate.ts`・`nodeEditMessages.ts`・`nodePinnedRunPlacement.ts`。変更 `domain/nodes/nodeEditLock.ts`・`nodeTree.ts`・`nodeSiblingSwapPlacement.ts`・`nodeCollapse.ts`・`nodeBranchLayoutEngine.ts`・`nodeLayoutPinnedAwarePlacement.ts`、`domain/aiAssist/aiBranchInput.ts`、ロックを確かめる各ファイル、文言の 7 ファイル、`collectSubtreeIds`（`nodeCollapse.ts` の方）の使う側（`MapEditor.tsx`・`useBranchCollapse.ts`・`useBranchFocus.ts`・`mapViewSnapshot.ts`。`nodeTree.ts` の同名の関数と取り違えない）、ロックの更新の使う側（`useNodes.ts` など）

**Interfaces:** Produces `isRejectedByLock(nodeIds: ReadonlyArray<number>, nodes: readonly Node[]): boolean`、`NODE_LOCKED_MESSAGE`、`resolvePinnedRunStart({ prevEnd: number | null, nextStart: number | null, size: number, gap: number })`

- [x] 変更前のコードで通る固定のテストを確かめ、無ければ足す: `assertNodesEditable` が、無い ID とロックが混ざると `node-missing` を返すこと、その混ざった対象が届く呼び出し側（`planRemoveGroup` など）が今と同じ結果になること、置き換える各関数がロックで `locked` を返すこと、7 か所の `locked` の文言（文字列を直に書いて比べる）
- [x] `isRejectedByLock` のテストに、無い ID とロックが混ざると `false` になることを入れる
- [x] ロックの更新を移し、判定と文言を置き換える
- [x] 親子の索引を `indexChildNodes` に置き換え、`nodeCollapse.ts` の関数の名前を変える
- [x] 開始位置の計算を作る。前だけ・後ろだけ・両側・収まらない・有限でない値・両側とも無い場合をテストし、2 つの配置で使う
- [x] `childrenHeightById` の、値が無いときの計算を消せるかを確かめる
- [x] 壊して検出を確かめる

## Task 5: コマンドの性質と小さい整理（項目 9・10）

**Files:** 新規 `domain/shared/uniqueByKey.ts`、`src/testing/` の選択の見本。変更 `domain/commands/commandTypes.ts`・`commandCatalog.ts`・`resolveCommandAvailability.ts`、`domain/map/` の可否の 5 ファイルと `mapCanvasSelectionGuards.ts`・`relationGroupModel.ts`、`domain/nodes/nodeMerge.ts`・`nodeNote.ts`・`nodeTag.ts`・`nodeSource.ts`・`nodeMapLink.ts`、`domain/persistence/mapDocumentNode.ts`、`CommandDefinition` を直に組み立てるテスト（`CommandPaletteDialog.test.tsx`・`DialogResultsFailure.test.tsx`）

- [x] 変更前の集合から、全コマンドの ID と 3 つの性質の表をテストに書き、可否の関数を通して変更前のコードで通ることを確かめる
- [x] 性質を `CommandDefinition` へ移し、集合を消す。定義を直接比べるテストも足す
- [x] 残りの整数の判定を `shared/safeInteger.ts` に、重複の除去を `shared/uniqueByKey.ts` に置き換え、可否の入力の型・テスト専用の関数・ずれたコメントを直す
- [x] `nodeMerge.ts` の 4 種の集め方を 1 つの関数にする。マップへのリンクの除外の位置と 3 つの件数のテストを確かめる
- [x] 壊して検出を確かめる

## Task 6: 文書と検証

Task 5 の後の責務の確認で、任意項目の同値判定と一覧、適用の順の表、`version` 引数、`nodeById`、`moveNodeSubtree` の索引も 1 か所にまとめた（設計の項目 1・3・7 に反映済み）。

- [x] `docs/architecture/`・`docs/specifications/`・コードのコメント（`collab-worker/` を含む）の、移した・消した・名前を変えたファイルと関数に触れている記述を直し、旧名を検索して残りが無いことを確かめる（`docs/superpowers/` と履歴は当時の記録なので変えない）
- [x] `ROADMAP.md` の「現在地」と「最終更新」、`docs/roadmap-history.md` を更新する
- [x] 循環 import が 0 件であることを Global Constraints の方法で確かめ、`client` で `npm run verify` を実行する
