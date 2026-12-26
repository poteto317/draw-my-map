# domain の規則の重複をまとめ、責務ごとに分ける（#224）

## 目的

`client/src/domain` に、片方だけ直すと食い違う規則の重複と、変わる理由の違う処理が同居するファイルがある。規則を 1 か所にまとめ、ファイルを責務ごとに分ける。画面の動作・文言・保存する値・API の応答・公開している関数の結果は変えない。

パスは、特記が無ければ `client/src/domain/` からの相対。

## 決めたこと

### 1. 文書の任意項目の正規化と書き出し

「ノードの ID の集合を作る → relations → relations の ID を予約 → groups」の手順が、`persistence/mapDocumentDecoder.ts`・`collab/mapDocumentYjs.ts`・`clipboard/subtreeClipboardCodec.ts` の 3 か所にある。

- `persistence/mapDocumentRelatedEntities.ts` に `normalizeMapDocumentRelatedEntities({ relations, groups, branchLayouts }, nodeIdSet)` を置き、3 か所で使う。戻り値は `{ relations, groups, branchLayouts }`（無ければ `undefined`）。
- `persistence/mapDocumentOptionalFields.ts` に、8 項目（treeDirection・layoutSpacing・layoutStyle・branchLayouts・relations・groups・tour・learn）の型 `MapDocumentOptionalFields`・`normalizeMapDocumentOptionalFields(raw, nodes)`・`projectMapDocumentOptionalFields(fields)` を置く。`raw` は `{ readonly [K in keyof MapDocumentOptionalFields]?: unknown }`。結果は `MapDocumentResult` で、誤りの文言は今の関数が返すものをそのまま返す。
- decoder は、version 3 では共有の関数を使い、version 1・2 では任意項目を読まない（今の規則）。書き出しの項目の順は変えない。
  - 今の decoder は、`layoutSpacing` が既定値と同じでも文書に残す（`projectMapDocumentLayoutSpacing` は落とす）。この違いは残す。
- Yjs は、読む値を `doc` か `meta.get(…)` から組み立てる。各正規化は `undefined` を「無い」として扱うので、`has*` の旗は要らない。失敗は今と同じく `invalid-document` に変える。
- `persistence/mapDocumentEncoder.ts` の `projectMapDocument` は、位置の引数 10 個をやめると `createMapDocument(nodes, layoutMode, options)` と同じ形になるので、`createMapDocument` に合わせて消す。同じ 8 項目の `Pick` の型 3 つは `MapDocumentOptionalFields` にする。JSON のキーの順は変えない。
- 8 項目の同値判定（`history/mapHistory.ts` と `mapLibrary/mapConflict.ts` にある）は `areMapDocumentOptionalFieldsEqual` にまとめる。項目ごとの比較の表を型で必須にし、そのキーを `MAP_DOCUMENT_OPTIONAL_KEYS` として、Yjs の読み書きと `mapDocumentState.ts` で使う。ノードの比べ方（配列順か ID 順か）は使う側に残す。
- version の判定は decoder だけに置き、`normalizeMapDocumentTreeDirection` と `normalizeMapDocumentLayoutSpacing` の `version` 引数は消す。

### 2. Yjs の書き込みと読み取り

`collab/mapDocumentYjs.ts` を、項目 1 の後に分ける。関数は移すだけで中身を変えない。

- `collab/mapDocumentYjsWrite.ts`: 差分の書き込み。
- `collab/mapDocumentYjsRead.ts`: 読み取りと、キャッシュ付きの投影。
- `collab/mapDocumentYjsShared.ts`: キー名・`CollabCodecResult`・ノードの検証・任意項目の正規化の包み。

元のファイルは消し、使う側の import 先を変える（再 export はしない）。

### 3. AI の構造の提案

`aiAssist/aiStructureProposal.ts` を分ける。

- `aiStructureProposal.ts`: 提案と適用結果の型、種類ごとの適用の順の表（適用と、分類・並べ替えの検証で共有する）。
- `aiStructureProposalBuild.ts`: 鍵の生成と、AI の出力からの提案の生成。`structureInputFingerprintOf` は #198 で残すと決めたので、ここに置く。
- `aiStructureProposalApply.ts`: 鮮度の照合と適用。`applyAiStructureProposals` の種類ごとの処理は、種類ごとの関数に分ける。適用の順・ID の採番・失敗の理由と順・`unchanged` を数えないことは変えない。
- `aiStructureProposalMessages.ts`: 文言。

`aiAssist/aiAssistOutput.ts` の分類・並べ替えの検証（仮の適用を含む）は `aiAssist/aiClassifyReorderValidation.ts` へ移す。検証と `aiAssistOutput.ts` が使う `nodeById` は `nodes/nodeTree.ts` に置く。`sameIdMultiset` は `nodes/reorderAllSiblings.ts` のものを export して使う。`reorderAllSiblings` の計算は変えない（#217 で扱う）。

### 4. 名前の正規化と比較の鍵

- `shared/nameComparisonKey.ts` に `nameComparisonKey(name)` を置く。`nodeTagKey` と `mapFolderNameKey` は同じ変換なので消し、使う側を変える。規則の理由のコメントも移す。
- `shared/normalizeSingleLineName.ts` に `normalizeSingleLineName(input, { inputMaxLength, maxLength, countLength })` を置く。検査の順は今と同じ（trim → 空 → 入力の長さ → 空白のまとめ → 使えない文字 → 鍵が空 → 長さ）。理由は `empty`・`too-long`・`invalid`。タグ・出典のタイトル・出典のページ・フォルダー名で使う。
  - 入力の長さ（`inputMaxLength`）は、どれも `string.length` で比べる。`countLength` は、空白をまとめた後の `maxLength` の判定だけに使う。数え方は、フォルダー名だけ `codePointLength`、ほかは `string.length`。出典のページは、空なら「無し」として扱う今の規則を呼び出し側に残す。

### 5. 取り込みの走査

`exchange/collectForestItems.ts` に、根の一覧から深さ優先で `ForestItem[]` を作る `collectForestItems(roots, { childrenOf, labelOf, noteOf })` を置き、OPML・FreeMind・XMind で使う。順と `parentIndex` は変えない。メモの切り詰めと、警告を 1 回だけ出す規則は FreeMind と XMind だけのもので、2 つで共有する関数を同じファイルに置く。OPML は切り詰めない。

### 6. 検索

- `search/searchableUrl.ts`: URL から照合する文字列の一覧（元の形と `decodeURI` した形。正規化する前の文字列）を作る。正規化と重複の除去は呼び出し側に残す（`normalizeNodeSearchText` が `nodeLabelSearch.ts` にあり、正規化まで含めると循環 import になる）。`crossMapSearch.ts` と `nodeLabelSearch.ts` で使う。キャッシュは、単位が違うので各ファイルに残す。
- `search/noteSnippet.ts`: メモの抜粋と、正規化した位置から元の位置への対応。

### 7. ロックと木の補助

- `nodes/nodeLockUpdate.ts` に `lockSubtree`・`unlockSubtree`・`toggleNodeLock` を移し、`nodeTree.ts` と `nodeEditLock.ts` の循環 import を無くす。
- `nodeEditLock.ts` に `isRejectedByLock(ids, nodes)`（`assertNodesEditable` がロックを理由に拒否するか）を足し、`!check.ok && check.reason === "locked"` を置き換える。`assertNodesEditable` が `node-missing` を先に返すこと（対象の 1 つでも無ければ、ロックがあっても `false`）は変えない。`false` は編集できることを意味しないので、関数のコメントに「無い ID があれば `false`。編集できるかは `assertNodesEditable` で判定する」と書く。`node-missing` も分けて扱う所は変えない。
- 「ロックされたノードは編集できません。」の 7 か所を `nodes/nodeEditMessages.ts` の定数にする。
- 親から子の索引を手で作っている `nodeTree.ts` の `collectSubtreesIds` と `moveNodeSubtree`・`nodeSiblingSwapPlacement.ts`・`aiBranchInput.ts` は、`indexChildNodes` を使う。並び順が変わるか、辿る前提が違う所は変えない。
- `nodeCollapse.ts` の `collectSubtreeIds` は、`nodeTree.ts` の同名の関数と引数も戻り値も違うので `collectIndexedSubtreeIds` にする。

### 8. 配置

- 「ピン留めの兄弟の間に、固定していない兄弟の並びを置く開始位置」の計算が `nodeBranchLayoutEngine.ts` と `nodeLayoutPinnedAwarePlacement.ts` にある。`nodes/nodePinnedRunPlacement.ts` に `resolvePinnedRunStart({ prevEnd, nextStart, size, gap })` を置く。結果は `{ kind: "start", value }`・`{ kind: "unanchored" }`（両側にピンが無い）・`{ kind: "failed" }`。演算の順は今と同じにする（L-236）。両側にピンが無いときの位置は、呼び出し側に残す。区間の分け方と計測はまとめない。
- `nodeLayoutPinnedAwarePlacement.ts` の、`childrenHeightById` に値が無いときの計算は、全ノードの値を先に作っていることを確かめたうえで消す。確かめられなければ残す。

### 9. コマンドの性質

`commands/resolveCommandAvailability.ts` は、表示の制限・文書を変えるか・共同編集中の拒否を ID の集合 4 つで持つ。コマンドを足すときに集合への追加を忘れても型検査を通り、保護モードでも実行できてしまう。

`CommandDefinition` に `requiredViewMode: "map" | "outline" | null`・`mutatesDocument: boolean`・`blockedInCollab: boolean` を足し、`define` で必ず渡させる。集合は消す。今の集合に無いコマンド（`voice-input.*`・`learn.*`・`edit.undo` など）は、今と同じ動作になる値を明示する。

### 10. 小さい整理

- `isSafeInteger`（`aiAssistOutput.ts`・`aiBranchInput.ts`・`persistence/mapDocumentNode.ts`）と、1 以上の判定（`map/relationGroupModel.ts`・`nodes/nodeMapLink.ts`）を `shared/safeInteger.ts` に置く。`types/branchLayout.ts` は、`types/` から `domain/` を import しないので変えない。
- タグ・出典・マップへのリンクの「最初のものを残す重複の除去」を `shared/uniqueByKey.ts` にする。
- `map/` の 5 つの可否の入力の型は、`DocumentEditGuardInput` を使って書く。
- `map/mapCanvasSelectionGuards.ts` の、テストだけが使う `relationSelection`・`groupSelection` を `src/testing/` へ移す。
- `nodes/nodeMerge.ts` の、リンク・タグ・出典・マップへのリンクの「集める → 重複を除く → 上限を確かめる」を、同じファイルの 1 つの関数にする。検査の順は変えない。マップへのリンクだけは、集めた後・重複を除く前に、統合するノードを指すリンクを除く。`mapLinkSourceCount` は除く前、`mapLinkDuplicateCount` は除いた後、`mapLinkSelectedTargetCount` は両者の差で数える今の基準を変えない。
- 別の宣言に付いているコメント（`nodeMerge.ts`・`nodeNote.ts`）を正しい位置へ移す。

## 対象外

- 循環・到達の検査と、制御文字の除去。用途ごとに規則が違う。
- `DEFAULT_LAYOUT_SPACING` の置き場所。13 ファイルの import が変わるだけで、変わる理由は分かれない。
- カスタム属性の「長すぎる」の文言（256 文字と表示するが、上限は 30 文字）。動作の変更になる。
- `reorderAllSiblings` の高速化（#217）。

## テスト

- 新しく置く関数には、直接のテストを先に足す。
- まとめる前に、呼び出し側のテストが今の違い（既定値の `layoutSpacing` を残すこと、version 1・2 で任意項目を読まないこと、フォルダー名だけコードポイント数で数えること、ID の予約、`node-missing` とロックが混ざる場合）を守っているかを見て、無ければ変更前のコードで通るテストを足す。
- コマンドの性質は、全コマンドの ID と 3 つの性質の表を、変更前の集合から作ってテストに書き、変更後も同じであることを確かめる。
- 移すだけの関数は、既存のテストを新しい import 先で通す。テストの件数を変更の前後で比べる。
- まとめた関数を 1 か所ずつ壊し、使う側のテストが失敗することを確かめる。
