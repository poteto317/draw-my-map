# 共同編集の Y.Doc 書き込みを差分にし、文書全体の大きさに上限を設ける（設計）

- カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/120?project=5
- 種別: セキュリティ修正（重要度 中）
- 関連: 1 通の上限と awareness の clientID の制限は #100（https://scrum-board-ajs5phscdq-an.a.run.app/items/100?project=5 ）で、このカードの後に実装する。close コードを client へ渡す仕組みと、再接続しないコードの判定はこのカードで入れ、#100 はそれに `4400` を足す。

## 背景

### client は編集のたびに文書全体を書き直している

`client/src/domain/collab/mapDocumentYjs.ts` の `writeDocumentIntoYDoc` は、`nodes` の全キーを `delete` してから、全ノードの Y.Map を作り直して `set` する。`meta` も全キーを `set` し直す。`pushLocalDocument`（`client/src/services/collab/collabDocumentSession.ts:137-146`）は、編集が確定するたびに呼ばれる（`client/src/components/map/MapEditor.tsx:1150`）。

Yjs では、Y.Map のキーを上書き・削除しても、元の item は削除済みの struct（tombstone）として残る。中身は GC で消えるが、struct は消えない。計測（Node 上の yjs 13.6.33、`--expose-gc` で GC した後のヒープ。以下同じ）:

| 条件 | struct の数 | `encodeStateAsUpdate` | 1 回の update |
| --- | --- | --- | --- |
| 全書き直し、500 ノード、編集 0 回 | 約 3,000 | 54 KB | — |
| 全書き直し、500 ノード、編集 1,000 回 | 約 1,003,000 | 6.2 MB | 約 139 KB（ラベル等を含む別条件） |
| 差分書き込み、500 ノード、編集 1,000 回 | 約 4,000 | 66 KB | 45 B |

全書き直しでは、編集 1 回でノード数ぶんの struct が増える。500 ノードの地図を 1,000 回編集すると、受け手（Worker と同じ適用経路）のヒープは約 160 MB になる。Worker のメモリは isolate ごとに 128 MB（https://developers.cloudflare.com/workers/platform/limits/ ）なので、**正当な編集だけで約 700 回で超える**。超えると isolate が作り直され、DO のメモリ上の Y.Doc は失われる。

### Worker は文書の大きさを見ていない

`collab-worker/src/CollabRoom.ts` の `onSocketMessage`（223-298 行）は、レート制限（文書は 40 回/秒）を通った sync メッセージを `handleSyncMessage`（`yjsProtocol.ts:57-71`）でそのまま適用し、`doc.on("update")`（91-94 行）で接続中の全員へ配信する（origin が `null` の適用なので、送った本人にも送り返す）。edit リンクを持つ参加者は、大きな update を送り続けて DO のメモリを使い切らせることができる。TTL 退避（`evacuateAndDestroy`）は `encodeStateAsUpdate` の結果を丸ごと Next（`/api/collab/evacuate`、body の上限なし）経由で R2 に書く。

### ヒープの使い方（上限の値の根拠）

| 条件 | ヒープ / struct | ヒープ / update の byte |
| --- | --- | --- |
| 生きた Map のキー（1 つの Map に 5 万〜20 万キー） | 440〜460 B | 37〜41 B |
| 入れ子の Map（2 万個 × 5 キー） | 約 480 B | 約 30 B |
| 全書き直しの tombstone（500 ノード × 300 回） | 約 160 B | 約 29 B |
| フィールドの上書きの tombstone（500 ノード、1 回で 250 ノードの `y` を変更、1,000 回） | 約 210 B | state 1 byte あたり約 21 B（state は struct 1 個あたり約 10 B） |
| 長い文字列（4 MB を 1 つの値に） | — | ほぼ 1〜2 B（update 自体の確保と区別できず、正確な値は出せなかった） |

数値は条件によって 2 倍ほど変わる。workerd も V8 だが、workerd での実測ではない。

### 正当な文書の大きさ

- 開始と参加の API は、JSON の body を `SHARE_MAX_BODY_BYTES = 256 * 1024`（`client/src/server/share/shareBody.ts:4`）で切る（`handleCollabApi.ts:85`）。開始時の `documentJson` はこの中に文字列として入る。
- 計測では、1,150 ノード（JSON 145 KB）の文書は、差分書き込みで state 220 KB・struct 約 10,300 個になった（ノード 1 個あたり約 9 個）。開始できる最大（JSON で 256 KiB 弱、約 2,000 ノード）に延ばすと、state 約 390 KB・struct 約 18,000 個の見込み。
- 同じ 1,150 ノードの文書に、差分書き込みで 1 万回の編集（ラベルの追記と、x・y の変更を交互）をすると、struct は +15,000 個、state は 370 KB になった。
- 自動レイアウト（`layoutMode: "auto"`）では、ノードの追加や高さの変化で多くのノードの `x`・`y` が変わる（`client/src/domain/nodes/layoutNodesIfChanged.ts`）。1 回の編集で 250 ノードの `y` が変わると仮定すると、struct は 1 回あたり約 190 個増える（計測）。実際に何ノード動くかは確かめていない。
- イラストは 1 枚 100,000 文字の data URL まで（`MAX_ILLUSTRATION_DATA_URL_LENGTH`、`client/src/config/illustration.ts`）で、ノードに入る。

### 既存の文書を Worker へ戻す経路

1. **Worker の作り直し後の再接続。** DO が作り直されると Y.Doc は空になる（`CollabRoom.ts:87`。文書を storage に保存していない）。client が再接続すると、Worker は認証後に step1 を送る（273 行）。client は `handleCollabSyncMessage`（`client/src/services/collab/collabYjsProtocol.ts`）で、Worker に無いものすべてを 1 通の step2 で返す（`collabDocumentSession.ts:124-130`）。再接続では同じ Y.Doc を使い続ける（`useMapEditorCollab.ts:273` の `createCollabDocumentSession` で作り、`runtime.ws.connect` で再接続）ので、step2 はその client の全 state になる。複数の client が順に step2 を返すと、2 通目以降の大半は Worker がすでに持っている内容になる。
2. **seedFromArtifact。** `collabService.ts:157-171` は、前回の成果物（R2 の Yjs update）をそのまま seed にし、`handleCollabApi.ts:99-113` の body の上限を通らない。過去の全書き直しで膨らんだ成果物は、膨らんだまま新しいルームに入る。なお、UI の中では `seedFromArtifact` を指定する呼び出しは見つからなかった（`client/src/services/collab/collabApiClient.ts` が指定できるだけ）。
3. **共同編集の終了。** `endSession` は Worker の `export` を `decodeYjsUpdate`（`client/src/server/collab/collabDocumentCodec.ts`）で MapDocument の JSON に戻す。JSON に戻すと tombstone は消える。

### client は close コードを見ていない

`browserCollabWsTransport.ts` は `close` イベントのコードを捨てて `onClose()` を呼ぶ。`collabWsSession.ts:95-107` は、一度でも受理された接続なら、どの切断でも `reconnecting` にする。`useMapEditorCollab.ts` は `reconnecting` の間、チケットを取り直して再接続し、つながると `reconnectingSince` を `null` に戻す（`planCollabConnectionTransition.ts`）。Worker が大きすぎる update を理由に閉じても、client は再接続して同じ内容を step2 で送り直すことを繰り返す。

## 要件

1. **client の書き込みを差分にする。** `writeDocumentIntoYDoc` は、今の Y.Doc と比べて値が変わったフィールドだけを `set` する。文書から無くなったフィールド・ノード・meta のキーは `delete` する。Y.Doc に無いノードだけ、新しい Y.Map を作る。同じ内容を書いたときは、Y.Doc を変えず update も出さない。値の比較は、キーの順序によらない深い比較にする。比べる値は、保存する値と同じく `cloneJsonValue` を通したものにする。値が `undefined` のフィールドは、無いものとして `delete` する。Y.Doc のノードのキーにある値が Y.Map でない（壊れたリモートの書き込み）ときは、そのノードを新しい Y.Map で作り直す。
   - **attach 後の最初の書き込みは Undo の対象にしない。** client の Y.Doc は空から始まり、最初の `pushLocalDocument` で全ノードを作る。これを Undo できると、最初まで戻したときに他者のノードの親まで消え、文書が検証（`validateMapDocumentGraph`）に通らなくなる。
2. **差分書き込みでも、投影の結果は変わらない。** `applyMapDocumentToYDoc` の後の `yDocToMapDocument` は、書いた文書と同じ文書を返す（今の往復のテストと同じ）。検証（`normalizeDocument`）に失敗したときは、今と同じく Y.Doc を変えない。
3. **Worker の文書の上限。** sync の step2・update を適用する前に、適用後の文書の大きさを見積もる。次のどちらかを超えるなら適用せずに `4413`・理由 `document-too-large` で閉じ、`ws-message-rejected reason=document-too-large` をログに出す。
   - struct の数: `COLLAB_MAX_DOC_STRUCTS = 150_000`
   - `encodeStateAsUpdate` の byte 数: `COLLAB_MAX_DOC_BYTES = 2 * 1024 * 1024`
   拒否した update は文書に入らず、誰にも配信されない。他の参加者の接続はそのまま残る。step1（状態ベクトルの問い合わせ）は文書を増やさないので判定しない。
4. **Worker がすでに持っている内容は数えない。** 見積もりは、update から Worker の Y.Doc にすでにある部分を除いた残り（新しい部分）で行う。Worker の作り直し後に複数の client が同じ文書を step2 で返しても、2 通目以降で上限に当たらない。
   - 分割（新しい item や削除で既存の struct が分かれて増える分）は、実際に起こりうるものだけを数える。Worker の文書の struct を分けるのは、新しい item の origin・rightOrigin、または削除範囲の端が、Worker の文書にある長さ 2 以上の struct の内側を指すときだけである（削除範囲の端は、Worker で削除済みでない struct のときだけ。Yjs は削除済みの struct を削除範囲で分けない）。update の中どうしの分割は、その update にある長さ 2 以上の struct の（長さ − 1）の合計で上を抑える。
   - 稼働中に上限の内側で受け入れた文書は、Worker の作り直し後に空のルームへ step2 で戻しても通る（要件 11 の文書で確かめる）。
5. **見積もりのために update を読めなかったら、** 適用せずに `ws-message-rejected reason=invalid-message` をログに出して捨てる。接続は閉じない（閉じるかどうかは #100 で決める）。
6. **閉じた後のメッセージは無視する。** 要件 3 で閉じた接続に、その後に届いたメッセージは処理しない。
7. **seed にも上限を当てる。** 管理 API の `seed` の body が要件 3 の上限を超えるなら、適用せずに `413` を返し、`seed-too-large` をログに出す。Next 側は今の `seed` の失敗と同じく `seed-failed` になる。
8. **seedFromArtifact は作り直してから seed にする。** 前回の成果物を `decodeYjsUpdate` で MapDocument の JSON に戻し、`encodeDocumentJson` で新しい Y.Doc の update にしてから seed にする。JSON に戻せない成果物は、今の `decodeYjsUpdate` の理由（`export-empty`・`invalid-document`・`decode-error` など）で開始を失敗させる。
9. **client は `4413` で閉じられたら再接続しない。** 接続状態を `error` にする。close の理由が `document-too-large` なら「共同編集の文書が大きくなりすぎたため、接続を終了しました。」を、それ以外の理由なら既存の `connection-error` の文言を出す（#100 の「1 通が大きすぎる」も `4413` を使い、理由 `message-too-large` で分ける）。それ以外の切断（既存の `4401`・`4410`・`4429` とコードなしを含む）の扱いは変えない。
10. **ログ。** ログには理由だけを出し、userId・update の中身・byte 数は出さない（既存の `ws-auth-failed reason=…` と同じ書き方）。
11. **通常の編集は上限に当たらない。** 開始できる最大の文書（JSON 256 KiB 弱）を、差分書き込みで 1 万回編集しても、要件 3 のどちらの上限にも当たらない。その文書を Worker の作り直し後に空のルームへ step2 で戻しても通る。

## 方針

### client

- `mapDocumentYjs.ts`: `writeDocumentIntoYDoc` を差分書き込みにする。ノードの突き合わせ（無くなったノードの `delete`・無いノードの作成）は `writeNodes(nodesMap, nodes)`、meta の書き込みは `writeMeta(meta, document)` に分け、`writeDocumentIntoYDoc` はトランザクションの中でこの 2 つを呼ぶだけにする。ノード 1 個の書き込みは `writeNodeFields(yNode: Y.Map<unknown>, node: Node): void`、meta の 1 キーの書き込みは `setIfChanged(map: Y.Map<unknown>, key: string, value: unknown): void` に分ける。深い比較は lib0 の `equalityDeep`（`lib0/function`。client はすでに lib0 を使っている）を使う。保存する値も比べる値も、今と同じく `cloneJsonValue` を通す。値が `undefined` のフィールドは `delete` する。キーの値が Y.Map でなければ、新しい Y.Map で作り直す。トランザクションと origin の渡し方は変えない。
- `collabDocumentSession.ts`: セッションを作ってから最初の `pushLocalDocument` は、`UndoManager` が追跡しない origin（新しい定数 `COLLAB_INITIAL_LOCAL_ORIGIN`、`collabUndoManager.ts` に置く）で書く。リモートの origin ではないので、今と同じく Worker へ送る。2 回目以降は今と同じ `COLLAB_LOCAL_ORIGIN`。再接続では同じセッションを使うので、最初の書き込みはセッションにつき 1 回だけになる。
- `client/src/domain/collab/collabRoomPolicy.ts` に `COLLAB_CLOSE_TOO_LARGE = 4413`、close の理由 `COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE = "document-too-large"`、再接続しないコードの判定 `isTerminalCollabCloseCode(code: number | undefined): boolean` と、専用の文言を出す close の理由の判定 `knownTerminalCloseReason(reason: string): string | null`（知らない理由は `null`）を足す（#100 がここに `4400` と理由 `message-too-large` を足す）。
- `client/src/services/collab/collabWsSession.ts`:
  - `CollabWsTransportHandlers.onClose` を `(event?: { code: number; reason: string }) => void` にする。
  - `CollabWsSessionOptions` に `onTerminalClose: (event: { code: number; reason: string }) => void` を必須で足す。本番の呼び出し元（`useMapEditorCollab.ts`）が必ず渡す引数なので、省略可能にせず、配線漏れを型で検出する（L-060）。
  - `onClose` は、意図した切断の判定の後に `isTerminalCollabCloseCode(event?.code)` を見る。当てはまれば `onTerminalClose(event)` を呼んでから `error` にする。
- `client/src/services/collab/browserCollabWsTransport.ts` は、`close` イベントの `code` と `reason` を `onClose` に渡す。
- `useMapEditorCollab.ts`: `onTerminalClose` で close の理由を `knownTerminalCloseReason` に通し、`document-too-large` などの知っている理由ならそれを覚え、`applyConnection` が `publishConnectionError` のとき、覚えた理由があればその文言で通知する。理由は `attachWs` のたびに消す。
- `client/src/domain/collab/collabOperationMessages.ts` に `document-too-large` の文言を足す。
- `client/src/server/collab/collabService.ts`: `seedFromArtifact` の分岐で、成果物を `decodeYjsUpdate` → `encodeDocumentJson` してから seed にする。2 つをまとめる純関数 `recompactYjsUpdate(update: Uint8Array): ShareResult<Uint8Array>` を `collabDocumentCodec.ts` に置く。

### collab-worker

- `constants.ts` に `COLLAB_MAX_DOC_STRUCTS`・`COLLAB_MAX_DOC_BYTES`・`COLLAB_CLOSE_TOO_LARGE = 4413`・`COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE = "document-too-large"` を足す。冒頭のコメントに、close コードの client 側の正本（`client/src/domain/collab/collabRoomPolicy.ts`）を書き足す。新しい定数は型注釈を付けずに `export const NAME = 式;` の形で書く。client のテストが `client/src/testing/readCollabWorkerConstant.ts` で実ファイルをこの形の正規表現で読み、式を評価するため（L-1310）。
- `yjsProtocol.ts` に関数を足す。
  - `readSyncUpdatePayload(data: Uint8Array): Uint8Array | null`: sync メッセージが step2・update なら中の update を返し、step1 なら `null` を返す。読めなければ例外を投げる。
- 新規 `yjsDocumentGrowth.ts` に、文書の大きさの見積もりを置く（sync メッセージの読み書きの `yjsProtocol.ts` とは変わる理由が違う。Yjs の内部構造に依存する見積もりをここに閉じ、上限の判定は `documentBudget.ts` が持つ）。
  - `measureNovelUpdate(doc: Y.Doc, update: Uint8Array): { bytes: number; structs: number }`: `Y.diffUpdate(update, Y.encodeStateVector(doc))` で Worker がすでに持っている部分を除く。`Y.decodeUpdate` で残りを読み、次の値を返す。
    - 分割数 = Worker の文書の分割数 + update の中の分割の上界。
      - Worker の文書の分割数: 新しい item ごとに、origin が Worker の文書の長さ 2 以上の `Y.Item` の最後以外の位置を指せば 1、rightOrigin が同じく最初以外の位置を指せば 1 を数える。削除範囲ごとに、始まりと終わりについて同じように数える。ただし削除範囲の端は、Worker の文書で削除済みの struct なら数えない（Yjs の `readAndApplyDeleteSet` は `!struct.deleted` のときだけ分ける）。origin・rightOrigin は削除済みの item でも Yjs が分けるので数える。これが無いと、すでに全体が消された文書へ古い参加者が削除だけの step2 を送ったとき、実際の増加は 0 なのに `structs > 0` と見積もり、pending の予約で上限を超えた後は拒否してしまう。struct は `Y.getState(doc.store, client)` で範囲内かを確かめてから、`Y.findIndexSS(doc.store.clients.get(client), clock)` で引く（O(log n)）。
      - update の中の分割の上界: その update の `Y.Item` のうち長さ 2 以上のものの（長さ − 1）の合計。
      - どちらも `Y.Item` だけを数え、`GC` は数えない。Yjs が分けるのは `Item` だけで（`findIndexCleanStart` は `struct instanceof Item` のときだけ `splitItem` する）、`GC` は分かれない。地図の文書でノードを削除すると、子のフィールドが長さ 2 以上の `GC` にまとまる（計測: 500 ノードから 100 ノード削除で、長さ 8 の `GC` が 100 個）。`GC` を数えると、空の Worker への復元で 700 個を余計に数える。`Y.Skip` は struct として数えない。
    - `structs` = 新しい struct の数 + 分割数。
    - `bytes` = 残りの byte 数 + 分割数 × `SPLIT_STATE_BYTES`（20 B）。
    - `Y.findIndexSS`・`Y.getState` は yjs 13.6.33 の公開の export にある（`collab-worker/node_modules/yjs/dist/yjs.mjs` の export の一覧と `src/index.js` で確認）。ただし公式ドキュメントには載っていない内部寄りの関数なので、yjs の版を上げるときにこの関数のテストで確かめる。
  - `countDocStructs(doc: Y.Doc): number`: `doc.store.clients` の配列の長さの合計に、依存の欠けた update（`doc.store.pendingStructs`）の struct を、下の予約として数えて足す。pending の struct の数は、`pendingStructs` の update が変わったとき（参照で比べる）だけ `Y.decodeUpdateV2` で数えて覚えておく。yjs 13.6.33 は pending を **V2 形式**で保存する（`readUpdateV2`）ので、V1 の `Y.decodeUpdate` では読めない（計測: 2 個の pending struct が V1 では 0、V2 では 2）。`pendingDs` は削除範囲だけで struct は 0 個なので、予約にもキャッシュの比較にも使わない。
    - **pending は「解けたときに増えうる数」の予約として数える。** `Y.Item` は「長さ + 2」（自身 1 + origin・rightOrigin による既存の item の分割 2 + 後から届く update に内側を指される分割（長さ − 1））、`GC` は 1（分かれない）、`Y.Skip` は 0。覚えておく値が予約の数になるだけで、計算量は変わらない。
    - 予約にする理由: `measureNovelUpdate` の分割は、受け取った時点の Worker の文書と照らして数える。pending の item の origin・rightOrigin の先がまだ文書に無ければ 0 と数え、後から届いた update の（長さ − 1）はその時点の判定で一度使われるだけになる。そのため、pending が解けるときの分割はどの見積もりにも入らない。レビューでの再現: client B の 1 文字の挿入 9,000 個（B:0 が欠けて pending。origin は client A のまだ無い item を指す）→ A の 900 文字ずつの update 21 通（同じ client の続きなので 1 個の struct にまとまる）→ B:0 の順に届けると、`maxStructs = 10,000` でどの判定も通るのに、B:0 で pending が解けて A の item が分かれ、実数は 18,002 になる。予約にすれば、各判定の直前の `countDocStructs` + その update の見積もりが、適用後の実数を下回らない（テストで固定）。
    - `pendingDs` の予約は 0。削除範囲の対象が届いた transaction の中で、item のまとめ直しより前に削除が当たるので、分割はその update の中の（長さ − 1）に収まる（テストで確認: pending の削除範囲が 2 通目の長さ 6 の item の内側を消す場合、2 通目の見積もりに収まり、（長さ − 1）を数えない見積もりでは収まらない）。
    - pending そのものは拒否しない（届く順序によって正当な client でも起きうる）。ただし予約は実数より大きいので、pending を作る update は見積もり（新しい struct の数）で通った直後に、予約で `countDocStructs` が上限を超えうる（レビューでの再現: `maxStructs = 150,000` の空のルームに、B:0 が欠けた 1 文字の item 50,001 個の update（333,502 byte）を 1 通送ると、見積もり 50,001 で通り、`countDocStructs` は 150,003 になる）。その後、struct を増やす update（pending を解く update を含む）は拒否されて `4413` で閉じ、client は再接続しない。文書は pending の分だけ実際には増えていない。新しい struct が 0 の update（参加者の step2 など）は `documentBudget` が struct の数を判定しないので通り、ルームへの参加は妨げない。正当な client で pending が長く続くことはまれなので、上限を超えうるよりこちらを選ぶ。
    - 予約の「+ 2」は安全側の上界である。`splitItem` は分けた右側を transaction の `_mergeStructs` に入れ、新しい item が並ぶのは 1 か所だけなので、origin と rightOrigin の両方で既存の item を分けても、間に何も入らない側の分割は transaction の終わりにまとめ直される。実測（テストと、レビューでのランダム試験 13,600 回）では 1 個あたりの残る分割は 1 で足りた。両方の分割が残る形は作れなかったが、Yjs の統合の手順に依存しない上界として 2 のままにする。
- 新しいファイル `documentBudget.ts` に `createDocumentBudget(options)` を作る。文書の大きさの見積もりと判定だけを持ち、Yjs には依存しない。
  - 引数: `countStructs: () => number`、`encodedBytes: () => number`、`limits: { maxStructs: number; maxBytes: number }`。
  - `admit(growth: { bytes: number; structs: number }): boolean`:
    1. `growth.structs > 0` かつ `countStructs() + growth.structs > maxStructs` なら `false`。新しい struct が 0 の growth は struct の数を判定しない。そうした update は struct を増やさず、pending も解けない（pending の struct は欠けた struct が届いたときだけ解ける。削除範囲が既存の item を分けるなら分割数が `structs` に入るので 0 にならない）ので、通しても struct の数は増えない。これが無いと、pending の予約で `countStructs()` が上限を超えた後、参加者の step2（削除の情報を含むので `bytes > 0`、`structs = 0`）まで拒否され、ルームに誰も参加できなくなる。
    2. `lastMeasuredBytes + pendingBytes + growth.bytes > maxBytes` のときだけ `encodedBytes()` で測り直し、`lastMeasuredBytes` を更新して `pendingBytes` を 0 にする。測り直した後も `lastMeasuredBytes + growth.bytes > maxBytes` なら `false`。
    3. 通したら `pendingBytes += growth.bytes` して `true`。
- `CollabRoom.ts`:
  - `SessionSocket` に `rejected: boolean` を足す。`onSocketMessage` の冒頭で `session.rejected` なら戻る。
  - sync: レート制限の後、`readSyncUpdatePayload` が update を返したら、`measureNovelUpdate` と `documentBudget.admit` で判定してから `handleSyncMessage` を呼ぶ。判定は private メソッド `judgeSyncMessage(data)` が `"admit" | "invalid-message" | "document-too-large"` で返すだけにし（ログ・close はしない）、ログと `rejectSocket` は呼び出し側（`onSocketMessage`）が結果に応じて行う。
  - 閉じる処理は private メソッド `rejectSocket(session, code, reason, logReason)` にまとめる。`rejected` を立て、ログを出し、`close` する（`close` の例外は無視する）。#100 もこれを使う。
  - `handleSeed`: 適用の前に `measureNovelUpdate` と `admit` で判定し、超えたら `413` を返す。

## 決めたこと

- **上限は struct の数と byte 数の 2 つで見る。** 生きた struct はヒープを 1 byte あたり最大 41 B 使うので、byte 数の上限 2 MiB だけでも、struct を詰めた文書は約 86 MB に収まる。ただし、長い文字列の途中を消す update は、数 byte の削除範囲で item を分けて struct を 2 個ずつ増やせる（1 byte あたり数百 B）。そのため、byte 数とは別に struct の数も見る。
- **`COLLAB_MAX_DOC_STRUCTS = 150_000`。**
  - メモリ: 生きた struct（440〜480 B）で約 66〜72 MB、tombstone（160〜210 B）で約 24〜32 MB。
  - 正当な利用との関係: 開始できる最大の文書（約 18,000 個）から、差分書き込みで約 13 万個の余裕がある。ラベルの編集なら 1 回 1〜2 個なので、数万回は当たらない。自動レイアウトで 1 回 250 ノード動く仮定（約 190 個/回）なら、500 ノードの地図で約 700 回の編集に当たる。
  - 10 万個にすると後者が約 450 回になり、メモリの余裕は約 20 MB 増える。正当な長いセッションを止めにくい方を採った。
- **`COLLAB_MAX_DOC_BYTES = 2 MiB`。**
  - 開始できる最大の文書の state（約 390 KB）の約 5 倍。差分書き込みで 1 万回編集しても 1 MB に届かない（背景の計測）。開始後にイラスト（1 枚約 100 KB）を十数枚足せる。
  - 4 MiB にすると、struct を詰めた最悪の文書が約 170 MB になり、128 MB を超える。
  - R2 に書かれる成果物も、おおむねこの大きさまでになる（byte 数の見積もりは上界に寄せているが、厳密な保証ではない。次の「適用後の大きさ」を参照）。
- **2 つを合わせたメモリの見積もりは、最悪で約 90 MB。** struct の上限（約 72 MB）、文字列（数 MB）、適用前の見積もりで一時的に作る struct（新しい部分の byte 数 × 最大 41 B。文書が上限に近いほど小さい）の合計。128 MB の内側だが、余裕は大きくない。同じ isolate に別の DO が同居するかどうかは確かめていない（対象外）。値は `constants.ts` の 1 か所で変えられる。
- **適用後の大きさは、適用の前に見積もる。** 適用してから測ると、上限を超えた update が配信され、他の参加者の文書にも入ってしまう。見積もりの方法は次のように比べて決めた。
  - update の byte 数の累計: Worker がすでに持っている内容を含む step2 や、全書き直しの古い client の update を重ねて数えてしまい、正当なセッションを止める。そのままは使わない。
  - 毎回 `encodeStateAsUpdate` で測る: 6 MB の文書で 1 回約 25 ms（2 MiB なら 10 ms 弱の見込み）。8 人 × 40 回/秒で毎回測ると CPU が足りない。
  - 採用する方法: struct の数は毎回数える（クライアント数に比例するだけで安い）。byte 数は「最後に測った値 + その後に通した新しい部分の byte 数」を見積もりにし、上限を超えそうなときだけ測り直す。適用で state が増える量は、新しい部分の byte 数に分割の分を足した値で見積もる。新しい部分の byte 数だけでは足りない。削除だけの 78 KB の update で、state が 200 KB から 495 KB に増えた例がある（既存の item が分かれ、分かれた item ごとに origin などを書き直すため）。分割 1 個あたりの state の増分は、item の見出し（info 1 B、origin と rightOrigin の client と clock を varuint で各 5 B 程度まで、内容の長さ）から 20 B と置く。計測では state は struct 1 個あたり 10〜12 B だったので、その 2 倍弱の余裕を見ている。それでも上回る形があれば、2 MiB をいくらか超えうる。測り直しのたびに実測に戻るので、超過は、測り直しまでに通した各通の見積もりの過小分の合計にとどまる（分割 1 個あたり 20 B の置き方に依存する）。
- **struct の数の見積もりは、実際に起こりうる分割だけを数える。** 新しい item は、origin と rightOrigin を既存の struct の途中に向けると、その struct を分けて最大 2 個の struct を増やす。計測では、20 万文字の Y.Text に 1 文字の挿入を 5 万回した update（539 KB）で、struct は 50,000 ではなく 100,000 増えた。細工した update なら、1.6 MB ほどで 30〜45 万 struct にできる。
  - 第1周では「新しい struct × 3 + 削除範囲 × 2」の一律の上界にしたが、これでは空の Worker への復元で文書全体が 3 倍に数えられる。稼働中は通る文書が、Worker の作り直し後に `4413` で拒否される（実数約 5 万 struct を超える文書は復元できない）。そのため、分割が起こりうるかを Worker の文書で確かめる方式に改めた。
  - 分割が起こるのは、指す先の struct が長さ 2 以上の `Y.Item` で、その内側を指すときだけである。長さ 1 の struct と `GC` は分けられない。この地図の Y.Doc は Map の値（長さ 1 の item）だけでできているので、正当な編集では分割が起こらない。
  - 計測（差分書き込み、2,000 ノード。下の見積もりは試作したこの方式の値）:

    | 文書 | struct の実数 | state | 空の Worker への step2 の見積もり（struct / byte） |
    | --- | --- | --- | --- |
    | 編集 0 回 | 17,999 | 386 KB | 17,999 / 386 KB（分割 0） |
    | 1 万回編集（ラベルの追記と x・y の変更を交互） | 32,999 | 545 KB | 32,999 / 545 KB（分割 0、削除範囲 2,001 は update の中の長さ 1 の struct を指すので数えない） |
    | さらにイラスト 7 枚 | 33,006 | 1.25 MB | 33,006 / 1.25 MB（分割 0） |
    | 同じ文書を持つ Worker への 2 通目 | — | — | 0 / 6 KB |

    空の Worker への復元では、Worker の文書に分割の対象が無いため、見積もりは update の中の上界だけになり、この地図の文書では 0 になる。そのため、稼働中に上限の内側で受け入れた文書（実数 ≤ 150,000、state ≤ 2 MiB）は、作り直し後の step2 でもほぼ同じ値で判定され、通る。
  - 第1周で挙げた攻撃も防げる。20 万文字の Y.Text を持つ Worker に、既存の item の途中を指す 1 文字の挿入 5 万回の update（939 KB）を送ると、Worker の文書の分割数が 100,000 と数えられ、見積もりは 150,000（実際の増加は 100,000）。同じ内容を 1 通にまとめて空の Worker に送ると、update の中の上界が 149,999 になり、見積もりは 250,000（実際は 100,001）。どちらも上界になっている。
  - 各 item の分割を正確に数えるには、update の中の item どうしの参照までたどる必要があり、Yjs の統合の処理をなぞることになる。update の中は（長さ − 1）の合計で上を抑え、Worker の文書の側だけ `findIndexSS` で確かめる形にとどめた。
  - 新しい部分は `Y.diffUpdate` で取り出す。計測では、370 KB の文書の step2 を、同じ文書を持つ Worker に送ると、新しい部分は 3.4 KB（削除の情報だけ）、所要は約 5 ms だった。`Y.decodeUpdate` は 370 KB で約 3 ms。読み込みは適用と合わせて最大 3 回になるが、上限の大きさの範囲では許容する。
- **上限を超えたら、その接続だけを閉じ、文書は変えない。** 文書が上限の近くにあるときは、文書を増やす書き込みをした参加者が順に閉じられる。閉じられた client は要件 9 で再接続しないため、ループにならない。
- **Worker の作り直し後の step2 で既存の文書を戻す経路は、上限の判定から外さない。** 外すと、作り直したばかりのルームに大きな step2 を送ればメモリを使い切らせられる。代わりに、正当な step2 が上限に当たらないようにする。
  - 正当な client の Y.Doc は、Worker が受け入れた更新と、その client の未送信の編集だけでできている（拒否された client は error になり、Y.Doc を捨てる）。そのため、step2 は Worker が作り直される前の文書（上限以下）を超えない。
  - 2 通目以降の step2 は、要件 4 で新しい部分だけを数える。
  - 上限を超える step2 を送るのは、差分書き込みになる前の古い client（膨らんだ Y.Doc を持ったまま開いているタブ）だけである。それは移行時の扱いで受け止める（次項）。
- **移行時の扱い。**
  - Worker の更新でルームが作り直されると、開いたままの古い client のタブが膨らんだ Y.Doc を step2 で送り、上限に当たることがある（Worker の更新で DO が作り直されることは、公式の記述では確かめていない）。古い client は close コードを見ないため、ページを読み込み直すまで再接続を繰り返す。今はこの step2 を受け入れて DO のメモリを使い切る可能性があるので、拒否する方がましと判断した。
  - 配備は Next（client）を先、Worker を後にする。実装計画とPR 本文に書く。
- **すでに膨らんだ成果物は、seed のときに JSON を通して作り直す。** JSON に戻すと tombstone は消え、文書の中身だけが残る。終了時の `decodeYjsUpdate` がすでに同じ変換をしているので、新しい種類の負荷にはならない。作り直すと、前回のセッションの Yjs の履歴（clientID と clock）は引き継がれない。新しいルームの seed なので、つながっている client はなく、問題にならない。作り直した後も上限を超える成果物は、要件 7 で `seed-failed` になる。
- **差分書き込みで、同時編集はフィールド単位の後勝ちになる。**
  - 今は、client が書くたびに全ノードの Y.Map を作り直すため、2 人がほぼ同時に別々のノードを編集すると、後から適用された全書き直しがノード単位で勝つ。手元のスナップショットが相手の変更をまだ含んでいなければ、相手の変更を消してしまう。
  - 差分書き込みでは、今の Y.Doc と比べて違うフィールドだけを書く。相手の変更がすでに Y.Doc に届いていれば、違うのは自分が変えたフィールドだけになり、相手の変更は残る。
  - ただし、相手の変更が Y.Doc には届いているのに手元のスナップショットにまだ投影されていないときは、そのフィールドを古い値で書き戻すことがある（範囲はフィールド単位に狭まるが、なくならない）。手元に無いノードを消す挙動も今と同じ。前回書いた文書と比べる 3 方向の差分は対象外とする。
- **親子関係は投影する側で決まった規則で直す。**
  - フィールド単位でマージされるため、別々の参加者の `parentId` の変更・ノードの削除が独立に残り、親の無いノードや親子の循環ができる。例: 2 を消す編集と 2 の下へ 3 を足す編集が重なる（3 の親が無い）。2 を 3 の下へ・3 を 2 の下へ移す編集が重なる（循環）。4 を 2 の下から 3 の下へ移した後、他者が 2 を消し、移動を Undo する（4 の `parentId` だけが 2 に戻る）。全書き直しではノードの Y.Map がまるごと一方に勝つので、これらは起きなかった。
  - そのままでは `validateMapDocumentGraph` に通らず、`yDocToMapDocument` が `invalid-document` を返して全員の投影が止まり、終了時の `decodeYjsUpdate` も失敗して成果物を保存できない。
  - そこで `yDocToMapDocument` は、Y.Doc から読んだノードに `repairMapDocumentGraph`（`client/src/domain/collab/repairMapDocumentGraph.ts`）をかけてから検証する。規則は次の 2 つで、配列の順序によらない。全員が同じ Y.Doc から同じ結果を得るので投影は収束する。
    1. 親が存在しないノードはルート（`parentId: null`）にする。文書はもともとルートを複数持てる（`validateMapDocumentGraph` はルートの数を見ない）。
    2. 循環は、循環の中で一番小さい id のノードをルートにして切る。
  - 補正した `parentId` は Y.Doc に書き戻さない。ローカルの文書は補正後の投影から作られるので、そのまま書くと、他の参加者の無関係な編集（ラベルの変更など）の書き込みのついでに補正後の `null` が Y.Doc に入って恒久化し、Undo が効かなくなる。例: A が 2 を消し、同時に B が 2 の下へ 3 を足す（投影で 3 はルート）。B がノード 1 のラベルだけ変えて書くと 3 の `parentId` が `null` で上書きされ、A が削除を Undo しても 3 は 2 の下へ戻らない。また B がラベルの変更を Undo すると `parentId` も戻る。
  - そこで `writeNodes`（`mapDocumentYjs.ts`）は、次の規則で `parentId` を書かないノードを決める。規則は Y.Doc に依存しない純粋な計算なので `repairMapDocumentGraph.ts` の `selectRawParentIdsToKeep(nodes, rawParentById)` に置き、`mapDocumentYjs.ts` は Y.Doc から生の `parentId` を集めて渡すだけにする。
    1. ローカルが `parentId: null` で、Y.Doc の生の `parentId` が数値のノードを候補にする。
    2. 候補の `parentId` を生の値に戻した配列に `repairMapDocumentGraph` をかけ、それでも `null` になる候補は `parentId` を書かない（生の値を残す）。それ以外は今までどおり書く（ユーザーが明示的にルートへ移した場合や、削除された親の id を新しいノードが再利用した場合は、補正では `null` にならないので書かれる）。
    3. 安全確認として、残すと決めた後の最終のグラフ（残したノードは生の値、ほかはローカルの値）をもう一度補正し、全ノードの `parentId` がローカルと一致するかを確かめる。一致しなければ何も残さず、全部書く（補正後の値が Y.Doc に入る）。例: 生の値が循環（2 → 3、3 → 2）していて、ユーザーが 3 を明示的にルートへ移した場合。手順 2 では補正が最小 id の 2 だけを切るので 2 を残すことになるが、3 に `null` を書くと循環が解けて投影で 2 が 3 の下に入り、ローカルと食い違う。
  - この規則は書き込む側だけで閉じ、投影の規則（`repairMapDocumentGraph`）は変えない。残した生の値は投影で同じ結果に直るので、全員の投影は今までどおり収束する。
  - 直すものが無ければ同じ配列を返し、正常な文書の投影は変わらない。ローカルの文書を書く `applyMapDocumentToYDoc`・`mapDocumentToYDoc` は補正せず、壊れた親子関係は今までどおり `invalid-document` で拒む。終了時の `decodeYjsUpdate` は `yDocToMapDocument` を通るので、補正後の文書を保存する。
  - ノード id を参照するほかの値（関係線・グループ・ツアー・`branchLayouts`）は、もとから無いノードを指す項目を読むときに落とす（`normalizeOptionalMeta`）ので、差分書き込みで新たに壊れることはない。
  - 利用者には、親を失ったノードが別の木（ルート）として現れる、循環した枝の一方がルートになる、という形で見える。
- **Y.Map のキー順は変わらない。** Yjs は削除したキーも内部の Map に残すため、全書き直しでもキーの順序は最初に入れた順のまま（計測で確認）。差分書き込みも同じ順序になる。`yDocToMapDocument` が返すノード配列の順序の挙動は変わらない。
- **Undo。** `UndoManager`（`collabUndoManager.ts`、`nodes` と `meta` を追跡）は、自分の origin のトランザクションの変更を戻す。差分書き込みでは変更がフィールド単位になるので、Undo もフィールド単位で戻る。同じ内容を書いたときは変更がないので、Undo の履歴にも積まれない（今は毎回積まれる）。セッションの最初の書き込み（空の Y.Doc に全ノードを作る）は、追跡しない origin で書くので Undo できない。これを戻すと他者のノードの親まで消えるため。
  - 既知の制限: 参加者が join したとき、`enterActive` までに他者の update が届くと、投影で UI がリモートの文書に置き換わり、自動の最初の push が起きない（`client/src/components/map/MapEditor.tsx:1146-1152` はスナップショットが投影と同じなら push しない）。その場合はユーザーの最初の実際の編集が `local-initial` で書かれ、Undo できない。差分だけの書き込みなので他者のノードは消えず、害は最初の 1 操作を Undo できないことだけで、まれなため受け入れる。
- **既存のテストへの影響。**
  - `client/src/domain/collab/__tests__/mapDocumentYjs.test.ts`: 往復・検証・欠落の区別のテストは、そのまま通る見込み。
  - `client/src/services/collab/__tests__/collabDocumentSession.test.ts` の「自操作は Undo でき、リモート origin の変更は消さない」: リモートの書き込み（`applyMapDocumentToYDoc` に `remote-ws` の origin）が、ノード 1 を作り直さずノード 2 だけを足すようになる。このままでは失敗する。2 回の `pushLocalDocument` が `captureTimeout`（500 ms）で 1 つにまとまり、Undo でノード 1 と meta が消えるため。要件 1 の「最初の書き込みは Undo の対象にしない」を入れたうえで、手順と期待値を改める。最初の push の後は `canUndo()` が `false`、2 回目（ラベルの変更）の後に `true` になり、Undo でラベルだけが戻って、ノード 1 もノード 2 も残る。
  - 「最初の push は Undo できない」ことを確かめるテストを足す。
  - `collabUndoManager.test.ts`・`collabRoomPolicy.sync.test.ts`: 書き込みの方式には依存しない。sync テストには close コードの照合を足す。
- **カードの直し方のうち、「update の累計 byte 数」での上限は採らない。** 上記のとおり、正当な step2 を止めてしまうため。累計は、測り直すかどうかの判断にだけ使う。
- **close コードは `4413`、理由は `document-too-large`。** 既存の `4401`・`4410`・`4429` と同じく、HTTP の状態コードに 4000 を足した形に合わせる。理由の文字列も既存（`unauthorized`・`room-gone`・`too-many-connections`）と同じく短い英語にする。#100 の「1 通が大きすぎる」も同じ `4413` を使うので、client が正しい文言を出せるように、理由を `document-too-large` と `message-too-large` に分け、transport はコードと理由の両方を渡す。

## テスト

TDD の RED を確かめる対象は、今のコードで通ってしまうものである。

- 全書き直しで struct と state が増え続ける。
- 同じ内容の書き込みで update が出る。
- 上限を超える update・seed が適用される。
- client が `4413` で閉じられても `reconnecting` になる。
- seedFromArtifact が成果物をそのまま seed にする。
- 挿入による分割と pending の struct（pending が解けるときの分割を含む）を数えずに、struct の数を少なく見積もる。
- セッションの最初の書き込みが Undo できてしまう。

collab-worker は ts-jest の `isolatedModules`、client は next/jest（SWC）で変換するため、どちらもテストの実行では型を検査しない。型の変更は `npm run typecheck` で確かめ、RED と GREEN は `npm test -- <file>` で確かめる。未定義の関数・定数を参照するテストは、実行時の失敗で RED を確かめる。collab-worker のテストで `jest.*` を使うときは `@jest/globals` から import する。

client（`client` で `npm run verify`）:

- `mapDocumentYjs`:
  - **長い編集（RED の中心）**: 100 ノードの文書を書いた後、1 ノードのラベルを変えて書くことを 200 回繰り返しても、struct の数（`doc.store.clients` の配列の長さの合計）の増加が「回数 + 小さな余裕」以内に収まり、`encodeStateAsUpdate` の大きさが最初の 2 倍以内に収まる。今の全書き直しでは 1 回あたり約 203 個（200 回で約 4 万個）増えて失敗する。Jest の既定の 5 秒に収まる規模にした（2,000 ノード × 1 万回では約 15 秒、RED の全書き直しの 500 ノード × 1,000 回でも約 5.2 秒かかった）。
  - 同じ文書を 2 回書くと、2 回目は `update` イベントが出ない。
  - 1 ノードの 1 フィールドを変えると、出る update は小さい（文書全体の大きさの 1/10 未満など、実装計画で値を決める）。
  - フィールドの削除・ノードの削除・meta のキーの削除が反映される。キーの順序だけが違う入れ子の値では、update が出ない。
  - 要件 11: 開始できる最大に近い文書（約 2,000 ノード）を数百回編集し、1 回あたりの struct と state の増え方を測る。その増え方から 1 万回の値を外挿し、Worker の上限（`COLLAB_MAX_DOC_STRUCTS`・`COLLAB_MAX_DOC_BYTES`）を超えないことを確かめる。必要ならこのテストだけタイムアウトを明示する。Worker の定数は `client/src/testing/readCollabWorkerConstant.ts` で読む。
  - 既存の往復のテストが通る。
- `collabDocumentSession`・`collabUndoManager`: 差分書き込みの後も、Undo で前の文書に戻り、他者の変更は残る。セッションの最初の push の後は `canUndo()` が `false` で、その push も Worker へ送られる（RED）。
- `mapDocumentYjs`（細部）: 値が `undefined` のフィールドは削除される。キーの値が Y.Map でないノードは作り直される。
- `collabWsSession`: 受理後に `4413` で閉じられたら `onTerminalClose({ code: 4413, reason })` を呼び、`error` になり、`reconnecting` にならない。`4401` とコードなしの切断は、今までどおり `reconnecting` になる。
- `browserCollabWsTransport`: `close` イベントの `code` と `reason` を `onClose` に渡す。
- `useMapEditorCollab`: `4413`・理由 `document-too-large` で閉じられたら、`document-too-large` の文言で通知し、チケットの取り直しを呼ばない。`4413` で別の理由なら、`connection-error` の文言になる。
- `repairMapDocumentGraph`（新規 `client/src/domain/collab/__tests__/repairMapDocumentGraph.test.ts`）: 親の無いノード・循環・自己参照・複数の循環を直し、正常な文書では同じ配列を返す。結果は配列の順序によらない。
- `mapDocumentYjs`（同時編集）: 2 つの Y.Doc で、親の削除と子の追加・互いを相手の下へ移す移動・削除された親へ戻す Undo を重ねて交換した後、両方の投影が成功して等しい（RED: 補正なしでは `invalid-document`）。
- `mapDocumentYjs`（補正を書き戻さない）: 親の削除と子の追加が重なった後、他の参加者が無関係なノードのラベルだけ変えて書いても子の生の `parentId` は残り、削除の Undo で子が元の親の下へ戻る。ラベルの変更の Undo は親子関係に触れない（RED: 補正後の `null` が書き戻される）。生の値が循環していて片方を明示的にルートへ移したときは全部書く（フォールバック）。削除された親の id を新しいノードが再利用したときは、補正した子の `parentId` を書く。
- `collabDocumentCodec`: 同時編集で親を失ったノードを含む update を `decodeYjsUpdate` で戻せる（RED）。`recompactYjsUpdate` が、全書き直しで膨らんだ update を、同じ MapDocument に戻る小さい update にする。JSON に戻せない update では失敗の理由を返す。
- `collabService`: `seedFromArtifact` で、作り直した update が seed に渡る（成果物そのものではない）。成果物を `decodeYjsUpdate` で戻せないときは、その理由が返り、seed は呼ばれない。
- `collabRoomPolicy.sync.test.ts`: `COLLAB_CLOSE_TOO_LARGE` と `COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE` が Worker の定数と一致する。Worker の定数を読む処理は `client/src/testing/readCollabWorkerConstant.ts` へ移し、このテストもそれを使う。

collab-worker（`npm test -- tests/<file>`）:

- `documentBudget`（新規 `tests/documentBudget.test.ts`）:
  - struct の数の上限ちょうどは通り、1 つ超えると拒否する。
  - byte 数の見積もりが上限内なら `encodedBytes` を呼ばない。見積もりが超えるときだけ呼び、測り直した値で通す・拒否する。
  - 通した分が次の見積もりに足される。
- `yjsProtocol`:
  - `readSyncUpdatePayload` が step1 で `null`、step2・update で中身を返し、壊れたメッセージで例外を投げる。
- `yjsDocumentGrowth`（新規 `tests/yjsDocumentGrowth.test.ts`）:
  - `measureNovelUpdate` が、空の文書では update 全体を、同じ内容を持つ文書では削除の情報だけを数える。
  - 分割の上界（RED）: 20 万文字の Y.Text を持つ文書に、既存の item の途中を指す 1 文字の挿入を 5 万回した update を当てたとき、実際に増えた struct の数が `structs` 以下になる。同じ内容を 1 通にまとめて空の文書に当てたときも以下になる。分割を数えない見積もりでは下回る。
  - 長さ 1 の struct だけの文書（差分書き込みの地図）では、分割数が 0 になる。
  - `countDocStructs` が適用後に増える。依存の欠けた update を当てて pending になった struct も「長さ + 2」の予約として数に入る（RED）。pending が別の値に変わると数え直す。pending の `Y.Skip` は数えない。
  - pending の予約で上限を超えた後も、既存の参加者の step2（`structs = 0`、削除の情報で `bytes > 0`）は `createDocumentBudget` の `admit` を通る（RED）。`documentBudget` 側でも「`countStructs` が上限を超えていても `structs = 0` の growth は byte 数だけで判定する」を確かめる（RED）。
  - pending が解けるときの分割（RED）: 依存の欠けた挿入（pending）→ その origin の先の item を持つ update 数通 → 欠けた依存、の順に当てたとき、各判定の直前の `countDocStructs` + その update の見積もりが、適用後の実数を下回らない。pending の削除範囲が後から届いた item の内側を分けるときも同じ。
  - 分割の数え方の境界を等号で確かめる: item の先頭の前・末尾の後への挿入（分割 0）、origin だけ・rightOrigin だけが内側を指す挿入（分割 1）、削除範囲の始まりだけ・終わりだけが内側（分割 1）、長さ 2 以上の `GC` の内側を指す挿入（分割 0）、Worker で削除済みの長い item の内側を指す削除範囲（分割 0。予約で上限を超えた後も `admit` を通る）、`Y.Skip` を含む update（Skip を数えない）。まとめた update（`Y.mergeUpdates`）を空の文書に当てるときは、（長さ − 1）を数えて実数を下回らない。
- `CollabRoom`:
  - struct の上限: 1 つの Map に短いキーを 15 万個より多く詰めた update（約 1.8 MB で、byte 数の上限より小さい）を送ると、`4413`・`document-too-large` で閉じ、`ws-message-rejected reason=document-too-large` を出す。その update は誰にも配信されず、`export` の結果も変わらない。
  - byte 数の上限: 2 MiB を超える文字列を含む update を送ると、同じく閉じる。
  - Worker の作り直し後の復元: 新しいルームに、差分書き込みで 1,000 回編集した 500 ノードの文書を step2 で送ると通り、続けて同じ文書を別の接続から step2 で送っても通る。
  - 上限の近くまで育てた文書の復元（今のコードには上限が無いので RED にはならない。見積もりの過大を防ぐ回帰のテスト）: 稼働中に通る最大に近い文書（struct の実数が上限の 9 割程度、または state が 2 MiB の 9 割程度。Map の値だけで作る）を、新しいルームへ step2 で送ると通る。一律の上界（× 3）の見積もりでは拒否される。
  - 拒否の後も、別の接続の `close` は呼ばれず、その接続から届いた正当な update は適用されて配信される。
  - 閉じた後に同じ接続から届いた正当な update は適用されない。
  - 壊れた update は適用されず、`invalid-message` をログに出し、接続は閉じない。
  - `seed` の body が上限を超えると `413` を返し、`seed-too-large` を出す。
  - 既存の配信・レート制限・seed・export のテストがそのまま通る。
- 既存のテストがすべて通る（`npm test` と `npm run typecheck`）。

## 変更するファイル

- `client/src/domain/collab/mapDocumentYjs.ts`、`client/src/domain/collab/repairMapDocumentGraph.ts`（新規）
- `client/src/domain/collab/collabRoomPolicy.ts`
- `client/src/domain/collab/collabOperationMessages.ts`
- `client/src/services/collab/collabWsSession.ts`、`client/src/services/collab/browserCollabWsTransport.ts`
- `client/src/hooks/useMapEditorCollab.ts`
- `client/src/server/collab/collabDocumentCodec.ts`、`client/src/server/collab/collabService.ts`
- `client/src/testing/readCollabWorkerConstant.ts`（新規）: `collabRoomPolicy.sync.test.ts` にある Worker の定数を読む処理を移す。`__tests__` の下に置くと、テストが 0 件のファイルとして Jest が失敗するため、`src/testing/` に置く。値の写しは作らない（L-1310）。
- client のテスト: `client/src/domain/collab/__tests__/mapDocumentYjs.test.ts`、`collabRoomPolicy.sync.test.ts`、`client/src/services/collab/__tests__/collabWsSession.test.ts`、`browserCollabWsTransport.test.ts`、`collabDocumentSession.test.ts`、`client/src/hooks/__tests__/useMapEditorCollab.test.tsx`、`client/src/server/collab/__tests__/` の codec・service のテスト
- `collab-worker/src/constants.ts`、`collab-worker/src/yjsProtocol.ts`、`collab-worker/src/yjsDocumentGrowth.ts`（新規）、`collab-worker/src/documentBudget.ts`（新規）、`collab-worker/src/CollabRoom.ts`
- `collab-worker/tests/documentBudget.test.ts`（新規）、`collab-worker/tests/yjsDocumentGrowth.test.ts`（新規）、`collab-worker/tests/yjsProtocol.test.ts`、`collab-worker/tests/CollabRoom.test.ts`
- `collab-worker/README.md`（文書の上限、close コード、配備の順序を書き足す）
- `docs/specifications/features.md` の 41 章（リアルタイム共同編集）に、文書の上限と、`4413` で閉じられたときの挙動（再接続しない、通知の文言）を足す。
- `ROADMAP.md`: 「現在地」に #120 の完了（ロードマップ外・かんばん #120）を書き、「最終更新」の日付を改める。
- `SECURITY.md` は変えない。

## 対象外

- **1 通の上限と awareness の clientID の制限（#100）。** このカードの後に実装する。#100 は、このカードの `rejectSocket`・`rejected`・`isTerminalCollabCloseCode` を使い、`4400` を足す。#100 の「1 通が大きすぎる」は `4413`・理由 `message-too-large` で閉じる。#100 の設計書の草案（`4413`・`too-large`）は、後でこれに合わせて直す。#100 で 1 通の上限を入れるときは、要件 11 の正当な step2（開始できる最大の文書の state は約 390 KB、長いセッションで 1 MB 未満）と照らして値を決め直す。
- **workerd での実測。** ヒープの数値は Node（V8）での計測。同じ isolate に別の DO が同居するかどうかを含め、本番の余裕は確かめていない。
- **ルームの途中での圧縮（tombstone の掃除）。** 差分書き込みでも、フィールドを変えるたびに struct は 1 個ずつ増える。長いセッションで上限に当たったら、共同編集を終えて開き直す（JSON を通るので作り直される）。ルームを開いたまま圧縮する仕組みは扱わない。
- **上限に当たった後の復旧の導線。** 所有者の終了（`onEndCollab`）は `active` のときだけ使えるため、error になった所有者はその場で終了できない。通知の文言は事実だけにし、復旧の手順は扱わない。
- **前回書いた文書と比べる 3 方向の差分。** 投影前の古いスナップショットで相手の変更を書き戻す問題は、範囲が狭まるだけで残る。
- **Next の退避の受け口（`/api/collab/evacuate`）の body の上限。** Worker が送る大きさは、要件 3 で 2 MiB 以下になる。
- **`4410`・`4429` などほかの close コードで再接続しないこと。**
- **上限の近くでの測り直しの頻度。** 上限の近くでは、すでにある内容の step2（実際の増加 0）を繰り返すと、メッセージごとに `encodeStateAsUpdate`（約 2 MiB）が走りうる。文書のレート制限（40 回/秒）で回数に上限があるため今回は許容する。必要なら測り直しの間隔に下限を設ける案を #100 以降で検討する。削除済みの範囲だけの delete set を意図して送る場合も同じ（文書は変わらないが `growth.bytes` は正）。安価な対策の候補として、適用で文書も pending も変わらなかった update は `pendingBytes` から差し戻す案がある（pending にだけ入る update は、変わったと数える必要がある）。
- **seed と各 client のノードの競合（既知の問題。別カード #121 https://scrum-board-ajs5phscdq-an.a.run.app/items/121?project=5 で扱う）。** client は Worker の文書を受け取らないため、seed の item と各 client の最初の書き込みのノードが同じキーで競合し、clientID の大小で勝ちが決まる。全書き直しでも同じで、差分書き込みで悪くはならない。
- **client が自分から step1 を送らないこと。** client は Worker の step1 に step2 を返すだけで、Worker の文書を sync の step2 で受け取る経路が見当たらなかった（参加者の文書がどう揃うかは確かめていない）。上限とは関係しないので触らない。
