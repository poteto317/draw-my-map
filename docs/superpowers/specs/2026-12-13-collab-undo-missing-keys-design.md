# 共同編集の Undo で必須キーが消えても投影と保存を止めない（設計）

- カード: 「共同編集で同時に書いたキーを勝った側が Undo するとキーが消え、投影と保存が止まる」
- 種別: 不具合修正
- 範囲: `client` だけ。`collab-worker` は変えない
- 関連: #120（`2026-12-05-collab-ydoc-diff-write-design.md`）、#121（`2026-12-12-collab-client-receive-worker-doc-design.md`）

## 背景

### 原因

Y.Map の同じキーに 2 人が並行して書くと、片方だけが勝つ。勝った側が Undo すると、Yjs（13.6.33）の `redoItem` は「元の値」を戻そうとするが、元の値と現在の値の間に他の client の item があるので戻すのをやめる（`client/node_modules/yjs/src/structs/Item.js:213-221`、`return null`）。その後、勝った側の item は削除される。負けた側の item は統合の時点で削除済みなので、**キーに値が 1 つも無くなる**。Redo でも、Undo や Redo の書き込みと相手の書き込みが並行すると同じことが起きる（下の表）。

UndoManager は `nodes` と `meta` を追跡し、`ignoreRemoteMapChanges` は既定の `false`（`client/src/domain/collab/collabUndoManager.ts:24-26`）。

「削除の取り消し」でも同じことが起きる。A がノードを削除し、B が同じノードのフィールドを並行して変え、A が Undo すると、ノードの Y.Map は作り直されるが、**B が変えたフィールドだけが欠ける**。同じキーを 2 人が「書いた」という意識がなくても起きる。

### 影響

`yDocToMapDocument`（`client/src/domain/collab/mapDocumentYjs.ts:388`）は必須キーが欠けると失敗する。

| 場所 | 起きること |
| --- | --- |
| `collabDocumentSession.ts:107-108` | 全員の画面への投影が黙って止まる |
| `collabDocumentSession.ts:174` | 参加・再接続が `pending` のままになり、`active` にならない |
| `server/collab/collabService.ts:305` | 終了時の書き出しが失敗する |
| `server/collab/collabService.ts:174` | 退避した成果物（`:419` で無検証のまま R2 に保存）からの再開が失敗する |

### 復号の場所

Y.Doc を MapDocument に読むのは `yDocToMapDocument` だけで、ブラウザと Next サーバー（`server/collab/collabDocumentCodec.ts` の `decodeYjsUpdate`）が共有する。`collab-worker` は Y.Doc の大きさを数えて update を中継・書き出すだけで（`collab-worker/src/CollabRoom.ts:248` の `handleExport`）、client のコードを共有せず、`nodes`・`meta` の中身を読まない。

### 再現結果

実物の yjs と `createCollabUndoManager` で、2 つの Y.Doc の update を交換して確認した（clientID の大小の両方）。失敗するのは常に並行の書き込みで勝った側（削除の取り消しでは削除した側）の Undo または Redo である。下の Redo の 2 行は A が勝つ場合で、A の最初の編集が B に届いてから進める。

| 操作 | 欠けるキー | 結果 |
| --- | --- | --- |
| 2 人がそれぞれノードを追加し、勝った側が Undo | `meta.nextId` | `decode-error` |
| A が削除、B が追加し、`nextId` で勝った側が Undo | `meta.nextId` | `decode-error` |
| 同じノードのラベルを両方が変更 | `label` | `invalid-document` |
| 同じノードの移動を両方が実行 | `x`・`y` | `invalid-document` |
| 大きさ・重要度を両方が変更 | `width`・`height`・`importance` | `invalid-document` |
| 同じノードの親を両方が変更 | `parentId` | `invalid-document` |
| レイアウトモードを両方が変更 | `meta.layoutMode` | `invalid-document` |
| A がノードを削除、B がそのノードを編集、A が Undo | B が変えたフィールド（`parentId`・`x`・`y`・`width`・`height`・`label`・`importance`） | `invalid-document` |
| A が編集して Undo、その Undo と並行して B が編集、同期の後に A が Redo | 同上（`label` で確認）。Redo の直後に欠け、続けて Undo すると値が戻る | `invalid-document` |
| A が編集して Undo、同期、A が Redo、その Redo と並行して B が編集、同期の後に A が Undo | 同上（`label` で確認） | `invalid-document` |

並行でない上書き（A が書き、B が受け取ってから書き、A が Undo）では欠けない（B の値が残る）。

### 欠けうるキーの全体

| 対象 | キー | 欠けるか |
| --- | --- | --- |
| `meta` | `nextId`、`layoutMode` | 欠ける（今回直す） |
| `meta` | `version` | 欠けない。書くのはセッション最初の書き込みだけで、Undo の対象外（`collabDocumentSession.ts` の `COLLAB_INITIAL_LOCAL_ORIGIN`） |
| ノード | `parentId`、`x`、`y`、`width`、`height`、`label`、`importance` | 欠ける（今回直す） |
| ノード | `id` | 欠けない。新しい Y.Map を作るときにしか書かない |
| ノード・`meta` の任意キー | `note`、`task`、`relations` など | 欠ける。投影は止まらない（「限界」を参照） |
| `nodes` の中のノード全体 | Y.Map | 2 人が同じ id のノードを追加し、勝った側が Undo すると両方消える。投影は止まらない |
| 共有型 `nodes`・`meta` | — | ルートの共有型は削除できないので欠けない |

セッション最初の書き込みは Undo しないので、Undo だけで全ノードが無くなることはない。ただし、他の参加者の削除と Undo が重なるとノードが 0 件になり、終了時の保存が `export-empty` になる場合がある。2 人が別々のノードを同時に削除しても同じ状態になりうるため、本変更の対象外とする。

## 決めたこと

1. **読むときに補う。** `yDocToMapDocument` は、欠けた必須キーを固定の既定値で補ってから、今までどおり検証・親子の補正をする。
2. **Y.Doc へは書き戻さない。** 投影では書き込みをしない。次にその client が編集を push すると、差分書き込み（`setIfChanged`）が自然に値を入れる。
3. **補うのはキーが無いときだけ。** キーがあって値が不正な場合は、今までどおり `invalid-document` / `decode-error` にする。
4. **補う処理は純粋な関数にする。** `client/src/domain/collab/fillMissingCollabNodeFields.ts`（新規）に置き、`repairMapDocumentGraph.ts` と同じく Y.Doc に依存させない。
5. **UndoManager の設定は変えない。**
6. **配備は Next だけ。** Worker の変更と配備順の制約は無い。

### キーごとの規則

| キー | 欠けたときの値 |
| --- | --- |
| `label` | `""` |
| `x`、`y` | `0` |
| `width` | `RECT_WIDTH`（100） |
| `height` | `RECT_HEIGHT`（60）。イラスト付きは今までどおり `getIllustratedNodeMinHeight` で下限まで広がる |
| `importance` | `DEFAULT_NODE_IMPORTANCE`（`"medium"`） |
| `parentId` | `null`（ルート） |
| `meta.layoutMode` | `"manual"`（配置を自動で動かさない） |
| `meta.nextId` | 欠けてよいものとして検証を通す。値は投影に出ず、次の push が `initialNextId(nodes)` を書く |
| `id`、`meta.version` | 補わない |

補う順は「キーを補う → `normalizeMapDocumentNode` → `repairMapDocumentGraph`」とする。

### 書き戻しと Undo

投影で補うだけなので、Undo の履歴は増えず、Redo も消えない。次の push で入る値は、その編集の Undo 項目に含まれる。その編集を Undo するとキーはまた欠けるが、同じ規則で同じ値に投影される（実物の yjs で「欠ける → 無関係な編集 → Undo → 再び欠ける」を確認した）。`parentId` は、欠けたノードには生の数値が無いので、#120 の `selectRawParentIdsToKeep` の対象にならず、`null` がそのまま書かれる。

## 収束の根拠

- CRDT により、update を交換し終えた全員の Y.Doc は同じになる。
- 補う値は定数だけで、clientID・時刻・手元の文書・配列の順序に依存しない。
- よって、同じ版の client と Next サーバーは同じ投影を得る。
- 補った後の親子の補正は、今までの規則のままで決定的である。

## 限界

- **他の参加者の値は戻らない。** ラベルを 2 人が変えて勝った側が Undo または Redo で欠けを起こすと、元のラベルでも相手のラベルでもなく**空文字**になる。位置は `(0, 0)`、大きさは 100×60、重要度は中、親は無し（ルート）になる。
- **削除の取り消しでは、相手が並行して変えた項目が上の既定値になる。** 例: B が移動していたノードを A が削除して Undo すると、ノードは `(0, 0)` に戻る。
- **レイアウトモードは `manual` になる。** Undo 前の値が `auto` だった場合も `manual` になる。
- **任意のキーは黙って消える。** `note`・`task`・`relations`・`groups` などは、2 人が並行して書き、勝った側が Undo または Redo すると、元の値ではなくキーごと消える（`relations` は全件消えることを確認した）。今回は扱わない。
- **同じ id で追加した 2 つのノードは、勝った側の Undo で両方消える。** 今回は扱わない。
- **補った既定値が相手の値に勝つことがある。** 次の push は、欠けたままのキーをすべて書く（編集していないノードの分も含む）。これと並行して別の人が同じキーに本当の値を書くと（例: A が空になったラベルを打ち直す間に B がノードを移動する）、clientID の大小で既定値が残ることがある。並行の間だけに起きるため、今回は扱わない（既定値の書き込みを省くと、古いタブが読めないままになる）。
- **古いタブは再読み込みまで直らない。** ただし、新しい client が何か編集を push してキーが入れば、古いタブも読めるようになる。
- 既に壊れている部屋と、R2 に退避済みの成果物は、この修正で読めるようになる。

## 採用しなかった案

| 案 | 理由 |
| --- | --- |
| `ignoreRemoteMapChanges: true` にする | 1 行でキーの欠落は防げるが、並行でない上書きでも Undo が相手の新しい値を消す（実物で確認した）。experimental の設定でもある |
| Undo する側が、操作前の値を控えて欠けたキーを書き戻す | 元の値に戻せる利点はあるが、操作ごとの控え、Redo との干渉、複数の Undo 項目の管理が要る。読み側の補完は、古い client と退避済みの成果物のために結局必要になる。値の復元は別カードの候補にする |
| 投影のたびに補った値を Y.Doc へ書く | 全員が同時に書き、Undo 履歴や Redo に影響しうる。#120 の「補正は読む側だけ」の方針にも合わない |
| Y.Doc の削除済み item から直前の値を読む | GC の有無が client ごとに違い、投影が一致しない |
| Worker で欠けを直す | Worker は文書の中身を読まない設計で、責務と配備の範囲が広がる |

## テスト

実装より先に追加し、失敗することを確かめる（`client/src/domain/collab/__tests__/`）。

1. `mapDocumentYjs.test.ts` に、2 つの Y.Doc と `createCollabUndoManager` を使う再現テストを足す。clientID を固定し、大小の両方を回す。全員の投影が一致し、下の値になることを確かめる。
   - ラベル・位置・大きさ・重要度・親を 2 人が変え、勝った側が Undo
   - `layoutMode` を 2 人が変え、勝った側が Undo
   - 2 人がノードを追加し、勝った側が Undo（`nextId` の欠落）
   - A が削除、B が編集、A が Undo
   - Redo 経由の欠落。次の 2 つの順を、どちらも A が勝つ clientID で回す（A の最初の編集は B に届いてから進める）
     - A が編集して Undo → その Undo と並行して B が編集 → 同期 → A が Redo。Redo と同期の直後に投影が既定値になることを確かめ、続けて Undo すると値が戻ることも確かめる
     - A が編集して Undo → 同期 → A が Redo → その Redo と並行して B が編集 → 同期 → A が Undo。Undo と同期の直後に投影が既定値になることを確かめる
2. 欠けた状態から `projected` を push すると Y.Doc にキーが入り、その Undo の後も同じ投影になる。
3. キーがあって値が不正な場合は失敗のまま（既存の decode のテストが通ること）。`id` と `version` の欠落は失敗のままにする。
4. `fillMissingCollabNodeFields` の単体テスト: 欠けが無ければ入力を変えず、ある値は上書きしない。
5. `server/collab` で、欠けた update を `decodeYjsUpdate` と `recompactYjsUpdate` が成功させる。

最後に `client` で `npm run verify` を実行する。
