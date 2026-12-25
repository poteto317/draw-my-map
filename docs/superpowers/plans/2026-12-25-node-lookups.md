# ノードごと・選択ごとの全件の探し直しをなくす 実装計画

> サブエージェント駆動（`superpowers:subagent-driven-development`）で進める。

**Goal:** 7 か所の計算を、件数に比例する計算（5 は複製をしない比較）に変える。結果は変えない。

**設計:** `docs/superpowers/specs/2026-12-25-node-lookups.md`

## Global Constraints

- 設計書の「保つ振る舞い」を変えない。既存のテストの期待する結果を変えない（消す `sortedChildNodes` のテストだけは `indexChildNodes` に書き換える）。
- 項目ごとにコミットを分けるので、1 つのファイルに 2 つの項目の変更を混ぜない。
- TDD。退行のテストは変更前のコードで失敗することを確かめる。時間で判定するテストは書かない。
- コメントは日本語。コミットはメインセッションが、Task 3 の計測で採否を決めた後に、項目ごとに行う。

## Task 1・2: 計算の置き換え（Task 1 は項目 1〜4、Task 2 は項目 5〜7）

**Files（パスは `client/src/domain/` から。テストは同じ階層の `__tests__/`）:**

- 書き出し: `exchange/closedNodeForest.ts`・`exchange/opmlCodec.ts`・`nodes/nodeTree.ts`、`closedNodeForest.test.ts`・`opmlCodec.test.ts`・`csvTsvCodec.test.ts`
- 選択: `nodes/selectionLayoutShared.ts`・`nodes/nodeLabelUpdate.ts`・`nodes/nodeImportanceUpdate.ts`、`selectionLayoutShared.test.ts`（無ければ作る）・`nodeLabelUpdate.test.ts`・`nodeImportanceUpdate.test.ts`
- AI 支援: `aiAssist/aiAssistEntryAvailability.ts` とテスト
- 配置方向: `nodes/nodeBranchLayout.ts` とテスト
- 共同編集: `collab/mapDocumentYjs.ts`、`mapDocumentYjs.test.ts`
- 強調表示: `nodes/nodeTree.ts`・`nodes/highlightSets.ts` とテスト
- 統合: `nodes/nodeMerge.ts` とテスト

**Interfaces:**

- 作る: `indexChildNodes(nodes: readonly Node[]): ReadonlyMap<number, readonly Node[]>`（`nodeTree.ts`）、`collectSubtreesIds(nodes: readonly Node[], rootIds: Iterable<number>): Set<number>`（`nodeTree.ts`）。消す: `sortedChildNodes`。ほかの公開の関数の形は変えない。

項目ごとに次を行う。

- [x] 設計書の「テスト」にある、結果が変わらないことのテストを足し、変更前のコードで通ることを確かめる。
- [x] 設計書の「テスト」にある、操作の回数の退行のテストを足し、変更前のコードで失敗することを確かめる。
- [x] 実装を置き換え、項目に関係するテストを通す。
- [x] 実装を 1 か所ずつ壊し（子の順を逆にする、最初でなく最後のノードを引く、塞ぐ理由の順を入れ替える、求めた方向を記録しない、指定の表をノードごとに作る、付け替える子を配列順に並べる、`-0` をそのまま書く、など）、失敗するテストを確かめて戻す。

## Task 3: 計測・文書・全体の検証

- [x] 項目ごとに変更前後を同じ条件（1・2・5・6・7 は 3,000 件、3 は 3,000 件で根を選択、4 は 1,000 件・指定 300 件と 3,000 件・指定 1 件）で測る。混雑の影響を避けるため命令数（`/usr/bin/time -l`）で判定し、時間は参考にする。値を PR の本文に書く。改善が見られない項目（4 は設計書の条件）は変更を戻し、設計書に値と理由を書く。
- [x] 設計書の「文書」のとおりに更新する。
- [x] `client` で `npm run verify` を実行する。
