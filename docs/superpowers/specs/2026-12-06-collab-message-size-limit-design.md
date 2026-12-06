# 共同編集 Worker で update と awareness の大きさに上限を設ける（設計）

- カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/100?project=5
- 種別: セキュリティ修正（重要度 中）
- 前提: カード #120（PR #105、設計書 `docs/superpowers/specs/2026-12-05-collab-ydoc-diff-write-design.md`）が main に入っている。client の差分書き込み、Worker の文書の上限（struct 150,000・state 2 MiB）、close コード `4413`、`rejectSocket`・`SessionSocket.rejected`・`judgeSyncMessage`、seed の 413、client の `isTerminalCollabCloseCode`・`knownTerminalCloseReason`・`onTerminalClose`・close の理由の受け渡しは、すでにある。このカードはそれに足す差分だけを扱う。ただし、メモリの合計を 128 MB に収めるため、#120 の struct の上限を 100,000 に下げる（「決めたこと」）。
- 参照知見（`dev-flow-kit/lessons/review-lessons.md`）: L-1792、L-1793（CRDT の見積もり、予約で上限を超えた後の拒否）、L-025（展開後の大きさを確かめる前に decode してメモリを使い尽くす）、L-1492（1 件の上限だけで合計を見ない）、L-061（新しい制限で入口の一部しか塞がない）、L-049（許可リストが実在する正常な入力を拒否する。client が作る update が許可リストを通ることをテストで固定する）、L-018（検証の値と実行の値の食い違い。文字列の長さと UTF-8 の byte 数）、L-057（無言の拒否）、L-060（必須の配線）、L-059（モックのテストだけでは実物を確かめられない。workerd の実測）、L-1230（レート制限の窓の保持）、L-029・L-031（ログに秘密や中身を出さない）。L-1310（Worker の定数を client のテストが読む形）は #120 の設計書のとおり。

## 背景

### 今の Worker のメッセージの扱い

`collab-worker/src/CollabRoom.ts` の `onSocketMessage`（247-337 行）は次の順で処理する。

1. `session.rejected` なら戻る（252 行）。
2. 文字列は `TextEncoder` で byte 列にし、`ArrayBuffer`・`Uint8Array` はそのまま使う（253-260 行）。大きさは見ていない。
3. 認証前は、byte 列全体を `TextDecoder` で文字列に戻してチケットを取り出す（263-303 行）。
4. 認証後の sync は、レート制限（`docLimiter` 40 回/秒、308 行）の後、`judgeSyncMessage`（345-355 行）で文書の上限を判定し、超えるなら `rejectSocket`（358-371 行）で `4413`・`document-too-large` で閉じる。読めない sync は `invalid-message` をログに出して捨て、接続は閉じない（310-313 行。#120 の要件 5 で「閉じるかどうかは #100 で決める」とした）。
5. 認証後の awareness は、レート制限（`awarenessLimiter` 20 回/秒、334 行）の後、`handleAwarenessMessage`（`yjsProtocol.ts:93-104`）でそのまま適用する（335 行）。中身も大きさも見ていない。

`judgeSyncMessage` が呼ぶ `measureNovelUpdate`（`yjsDocumentGrowth.ts:43-69`）は、`Y.diffUpdate` で Worker がすでに持っている部分を除いた残り（以下、新しい部分）を取り出し、`Y.decodeUpdate` で丸ごと decode してから数える。文書の上限の判定（`documentBudget.admit`、`documentBudget.ts:26-37`）は decode の後に行われる。seed（`handleSeed`、182-199 行）も同じ順序で判定する。

### Cloudflare の制限

- Durable Objects の WebSocket の受信メッセージは 1 通 32 MiB まで（https://developers.cloudflare.com/durable-objects/platform/limits/ ）。
- Worker のメモリは isolate ごとに 128 MB（JavaScript のヒープを含む）。超えると isolate が作り直され、DO のメモリ上の Y.Doc は失われる（https://developers.cloudflare.com/workers/platform/limits/ ）。Y.Doc は storage に保存していないので、退避していない編集は消える。

### Yjs の update を実体化したときのヒープ

計測の条件: Node v24.15（V8）、yjs 13.6.33、`--expose-gc` で GC した後の `heapUsed` の差。update は別の関数で作って参照を切り、計測の前に 5 回 GC した。`Y.decodeUpdate` の結果と、空の Y.Doc に適用した後の Y.Doc を測った（両者はほぼ同じだった）。workerd での実測ではない。

**struct が多い update**（1 struct の中身は小さい）:

| update の形 | 大きさ | 1 struct の byte 数 | ヒープ |
| --- | --- | --- | --- |
| 1 つの Y.Map に短いキー（base36）と数値を 180,000 個 | 2.46 MB | 13.7 B | 31〜34 B/byte（420〜461 B/struct） |
| ノードの形の入れ子の Y.Map（30,000 個 × 5 キー） | 3.41 MB | 18.9 B | 25〜28 B/byte（477〜534 B/struct） |
| Y.Array の先頭への 1 要素の挿入 150,000 回（clientID 1。API で作れる最も詰めた形） | 1.18 MB | 7.9 B | 48〜53 B/byte（378〜418 B/struct） |

**1 struct の中の値**（1 つの Y.Map のキーに配列を 1 つ入れた update。`ContentAny` は入れ子の値をいくらでも持てる）:

| 配列の要素 | 大きさ | ヒープ（値 1 個あたり） | ヒープ（1 byte あたり） |
| --- | --- | --- | --- |
| `{}` を 1,000,000 個 | 2.0 MB | 66.5 B | 33.2 B |
| `[]` を 1,000,000 個 | 2.0 MB | 42.4 B | 21.2 B |
| `{a: i}` を 400,000 個 | 3.19 MB | 67.7 B（キーを含む） | 8.5 B |
| 1 文字の文字列を 600,000 個 | 1.8 MB | 11.6 B | 3.9 B |
| 8 文字の文字列を 200,000 個 | 2.0 MB | 34.4 B | 3.4 B |
| 整数 0 を 1,000,000 個 | 2.0 MB | 10.5 B | 5.2 B |
| 小数を 200,000 個 | 1.0 MB | 10.4 B | 2.1 B |

**削除範囲だけ**（500,000 範囲、1.99 MB）: `Y.decodeUpdate` の結果は 12.4 B/byte（1 範囲あたり約 49 B）。適用後はほぼ 0。

分かること:

- ヒープは、struct の数だけでは決まらない。struct は 1 個あたり 380〜530 B、入れ子の object・array は 1 個あたり 42〜67 B、それ以外の値（数・文字列・真偽など）は 1 個あたり約 10〜12 B ＋文字列の長さを使う。1 byte あたりでは、詰めた struct が約 48〜53 B（update を手で組めばさらに詰められるので、上側を約 64 B と置く）、詰めた `{}` が約 33 B、それ以外の値は約 2〜5 B になる。
- **`Y.diffUpdate` は struct を 1 個ずつ読んで書くが、1 個の struct の中身は丸ごと実体化する。** `--max-old-space-size` を変えて確かめた: 2.46 MB の短いキーの Y.Map（180,000 struct）は 16 MB で通る。2.0 MB の `{}` の配列（1 struct）は 40 MB で OOM になり、70 MB で通る。2.0 MB の整数 0 の配列（1 struct）は 16 MB で OOM になり、24 MB で通る。削除範囲は全部を読み込んでから書く。
- 今の順序では、`Y.diffUpdate` は文書の判定より前に、受けたメッセージ全体に対して無条件で走る。

### 正当なメッセージの大きさ（#120 の後）

- **編集の update。** 差分書き込みで、1 回の編集の update は小さい（#120 の計測で、500 ノードの文書の 1 回の編集は 45 B）。
- **セッションの最初の書き込み。** client の Y.Doc は空から始まり、最初の `pushLocalDocument` で全ノードを作る（#120 の要件 1）。この update は文書全体の state とほぼ同じ大きさになる。開始できる最大の文書（JSON で 256 KiB 弱、約 2,000 ノード）で約 390 KB。参加者が途中から入るときは、その時点の文書の大きさになり、文書の上限（2 MiB）に近いこともある。
- **Worker の作り直し後の step2。** client は再接続で同じ Y.Doc を使い続け（`useMapEditorCollab.ts:276` で作り、413 行の `runtime.ws.connect` で再接続）、Worker の step1 に、Worker に無いものすべてを 1 通の step2 で返す。空の Worker への step2 は、その client の全 state（Worker が作り直される前の文書＋その client の未送信の編集）になる。#120 で Worker の文書は state 2 MiB までになったので、正当な step2 も 2 MiB 前後まで大きくなりうる。2 MiB を超える step2 は、#120 の文書の上限で `document-too-large` として拒否される（空の Worker では新しい部分が update 全体になるため）。
- **貼り付け。** 枝の貼り付けは 1 回で最大 10,000 ノード・5,000,000 文字（`docs/specifications/features.md` の枝のコピー・貼り付け）。その update は文書の上限を超えうる。このカードの後は、update が 2.5 MiB を超えれば要件 1 で `message-too-large`、2.5 MiB 以下で適用後の文書が上限を超えれば #120 の `document-too-large` になる（どちらも `4413` で、再接続せずに文言だけが変わる）。
- **seed。** Next の開始 API の body は 256 KiB まで。`seedFromArtifact` は #120 で JSON を通して作り直してから seed にし、Worker が文書の上限で判定する（超えると 413）。seed は Next からの管理 API で、WebSocket の 1 通の上限とは別の入口になる。
- **チケット。** 認証前のメッセージは `ticket:` と、`{sessionId, userId, exp}` の JSON を base64url にしたものと HMAC-SHA256 の署名（`client/src/server/collab/collabTicket.ts`）で、数百 byte になる。client はバイナリで送る（`collabWsSession.ts:45-52`）。

### 地図の Y.Doc の形

- client が Y.Doc に書くのは、`nodes`・`meta` の 2 つの Y.Map だけ（`client/src/domain/collab/mapDocumentYjs.ts`）。ノードは `nodes` の下の Y.Map（`ContentType`、Y.Map の型番号 1）で、各フィールドと `meta` の各キーは `Y.Map.set` で書く JSON の値（`ContentAny`）になる。削除・上書きされた値は、encode すると `ContentDeleted` か `GC` になる。Y.Text・Y.Array・XML の型、`ContentString`・`ContentJSON`・`ContentEmbed`・`ContentFormat`・`ContentBinary`・`ContentDoc` は使わない。seed（`encodeDocumentJson`）も同じ書き方を通る。
- 正当な入れ子の値: ノードの `links`・`tags`（文字列の配列、各 10 件まで）、`sources`・`mapLinks`（object の配列、各 10 件まで）、`task`・`customAttributes`、`meta` の `relations`（1 件が `{id, fromId, toId, kind, directed}` の object、件数の上限なし）・`groups`（`{id, nodeIds, label}`）・`tour`・`learn`・`branchLayouts`。`relations` 1 件は object 1 個とキー 5 個で、encode すると約 68 B（id は 13 桁で `ContentAny` では 9 B の小数になる）。

### awareness

- y-protocols 1.0.7 の `applyAwarenessUpdate` は、update の項目ごとに clientID・clock・状態（JSON 文字列）を読み、clock が新しければ `JSON.parse` した状態を `states` に、clock を `meta` に入れる。`meta` は状態を消しても残る（`removeAwarenessStates` は `states` だけを消す）。
- 状態は `JSON.parse` した形でヒープに残る。計測（同じ条件、256 KiB の JSON を `JSON.parse`）:

  | 状態の中身 | ヒープ |
  | --- | --- |
  | `{"a":[{},{},…]}` | 5.6 MB（21.3 B/byte） |
  | `{"a":{"0":0,"1":0,…}}`（キーの多い object） | 2.3 MB（8.9 B/byte） |
  | `{"a":[0,0,…]}` | 1.05 MB（4.0 B/byte） |
  | `{"a":["ab",…]}` | 0.45 MB（1.7 B/byte） |
  | `{"a":[1700000000000,…]}`（13 桁の id の配列） | 0.15 MB（0.6 B/byte） |

- 状態は切断後も、Worker の Awareness の期限切れ（30 秒）まで残る（`onSocketClose`、373-382 行は awareness に触れない）。接続ごとに新しい clientID を名乗れるので、残る状態の数は接続の回数で増える。
- 見ていない clientID を `null` の状態と大きな clock で送ると、`meta` だけが増える。さらにその clientID の clock が大きな値で固定されるので、後からその clientID を使う正当な client の状態は、clock が追いつくまで無視される（他の参加者の presence を前もって消せる）。
- Worker 自身の Awareness も clientID（Worker の Y.Doc の clientID）を持ち、15 秒ごとに更新して全員へ配信する。この clientID を状態付きで名乗られると、Worker の状態が上書きされる。
- client が載せるのは `userId`・`displayName`・`color`・`selectedNodeIds`・`viewportCenter`（`client/src/services/collab/collabDocumentSession.ts:160-173`）。範囲選択（`marqueeSelectGesture.ts`）で多数のノードを選べる。ノードの id は `Date.now()` を元にした 13 桁の整数（`client/src/domain/nodes/nodeIdGenerator.ts`）で、JSON の配列では 1 個 14 B になる。
- 正当な client の振る舞い:
  - 1 接続で 1 つの clientID だけを状態付きで送る。Awareness は `createCollabDocumentSession`（`collabDocumentSession.ts:72`）で作り、再接続をまたいで同じもので、clientID は作成時に固定される。参加し直すと clientID も変わるが、そのときはソケットも新しい。
  - 他人の clientID は `null` の状態でだけ送る。y-protocols の Awareness は、30 秒更新のない他人の状態を `removeAwarenessStates(…, 'timeout')` で消して `update` を出し、client の `onAwarenessUpdate`（107-121 行）は origin が `remote-ws` のときだけ送らないため、この削除を送る。Worker はこの削除を適用せずに落とす（要件 10。持ち主が接続中なら Worker は持ち主の更新を受けているので要らず、持ち主がいなければ Worker の Awareness に消す状態が無い）。
  - **Worker の作り直し後は、Worker が一度も見ていない clientID の `null` を送る。** client は作り直し前の他人の状態（作り直し前の Worker 自身の clientID を含む）を持ったまま再接続し、30 秒後にそれらを期限切れで消して `null` を送る。
  - ネットワーク断の後の再接続では、Worker が古いソケットの切断にまだ気づいていないうちに、新しいソケットが同じ clientID を名乗ることがある。再接続した client は `enterActive` で `setLocalState` を呼び（`useMapEditorCollab.ts` の `publishLocalAwareness`）、clock を 1 つ進めた状態を送る。
- **削除と clock。** y-protocols 1.0.7 の `removeAwarenessStates`（`awareness.js:165-185`）は、消す clientID が**その Awareness 自身の clientID のときだけ** `meta` の clock を 1 つ進める（176 行の `if (clientID === awareness.clientID)`）。他人の clientID を消すときは `meta` を変えない。`applyAwarenessUpdate`（245 行から）は `currClock < clock` のとき、または同じ clock の `null` で状態を持っているときに適用する（256 行）。
  - Worker が切断した接続の clientID（Worker から見て他人）を消すと、Worker の `meta` の clock は、その client が最後に送った clock（c）のまま残る。削除の配信は clock c の `null` で、他の参加者は同じ clock の `null` として状態を消し、`meta` は c のまま。
  - 再接続した client は `setLocalState` で clock c＋1 の状態を送るので、Worker でも他の参加者でも `currClock < clock` を満たして適用され、presence はすぐに戻る。
  - 計測ではなく動作の確認（Node、yjs 13.6.33・y-protocols 1.0.7 で Worker・送る client・見る client の 3 つの Awareness を作り、メッセージを手で中継した）: 状態を 2 回送る（clock 2）→ Worker が `removeAwarenessStates` で消して中継 → 見る側の状態が消え、`meta` は 2 → 送る側が `setLocalState`（clock 3）→ Worker と見る側の両方で状態が戻った。
  - 第2周のレビューでは「Worker の削除で clock が c＋1 になり、再接続の c＋1 が無視されて最大 15 秒戻らない」とされたが、その clock を進める分岐は Awareness 自身の clientID だけが対象で、Worker が消すのは他人の clientID なので当たらない。
  - 例外は、Worker が削除を配信したとき、同じ client の新しいソケットがすでに認証を終えていて削除を受け取る場合（持ち主を移す前に古いソケットの切断に気づいた場合）。client は自分の clientID の `null` を受け取ると、状態を残したまま自分の clock を 1 つ進め（`awareness.js` の「never let a remote client remove this local state」の分岐）、origin が `remote-ws` なので送らない。その後の `enterActive` の `setLocalState` は clock c＋2 になり、やはり適用される。

### client の close の扱い（#120 で入ったもの）

- `collabRoomPolicy.ts:19-38`: `COLLAB_CLOSE_TOO_LARGE = 4413`、`COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE`、`isTerminalCollabCloseCode`（`4413` だけ）、`knownTerminalCloseReason`（`document-too-large` だけを返し、ほかは `null`）。
- `collabWsSession.ts:102-120`: 意図した切断の判定の後、`isTerminalCollabCloseCode(event.code)` なら必須の `onTerminalClose(event)` を呼んで `error` にする。
- `browserCollabWsTransport.ts:29`: close イベントの `code` と `reason` を渡す。
- `useMapEditorCollab.ts:274`・`327-330`・`349-351`: `onTerminalClose` で `knownTerminalCloseReason` を通した理由を覚え、`publishConnectionError` のとき、その理由の文言（無ければ `connection-error`）で通知する。
- `collabOperationMessages.ts:27-28`: `document-too-large` の文言。

`4413` で閉じれば、理由が何でも client は再接続しない。理由を足すときは `knownTerminalCloseReason` と文言を足すだけでよい。

## 要件

1. **認証後の 1 通の上限。** 認証後に受けたメッセージが `COLLAB_MAX_MESSAGE_BYTES = 2.5 MiB` を超えたら、復号も適用もせずに `4413`・理由 `message-too-large` で閉じ、`ws-message-rejected reason=message-too-large` をログに出す。文字列のメッセージは UTF-8 にした byte 数で判定する。
   - **sync の step1 は、さらに `COLLAB_MAX_SYNC_STEP1_BYTES = 64 KiB` まで。** 認証後の sync メッセージが step1（state vector の問い合わせ）で、メッセージの byte 数が 64 KiB を超えたら、state vector を読まずに、同じく `4413`・`message-too-large` で閉じ、`ws-message-rejected reason=message-too-large` を出す。
2. **認証前の 1 通の上限。** 認証前のメッセージが `COLLAB_MAX_TICKET_MESSAGE_BYTES = 4 KiB` を超えたら、文字列に戻さずに、既存の認証失敗と同じく `4401`・`unauthorized` で閉じ、`ws-auth-failed reason=message-too-large` をログに出す。
3. **文字列のメッセージは、byte 列にする前に長さで拒否する。** 文字列の `length`（UTF-16 のコード単位の数）が上限を超えたら、`TextEncoder` を呼ばずに要件 1・2 で拒否する。長さが上限以下なら `TextEncoder` で byte 列にし、その byte 数でもう一度判定する。
4. **update は、実体化する前に読み通して確かめる。** sync の step2・update と seed の update は、`Y.diffUpdate` の前に、値を実体化せずに読み通し（以下、走査）、次を確かめる。
   - **使う内容の種類だけを通す。** struct は `GC`・`Skip`・`Item` で、`Item` の内容は `ContentDeleted`・`ContentAny`・`ContentType`（Y.Map だけ）に限る。それ以外の内容、途中で切れた update は、WebSocket では適用せずに `invalid-message` で捨て（接続は閉じない）、seed では今までどおり例外にする。
   - **1 通の中の数の上限。** 次のどれかを超えたら、WebSocket は `4413`・`message-too-large` で閉じ、seed は 413 を返す（`seed-too-large`）。
     - 入れ子の値の数（`ContentAny` の中の object・array の数と、object のキーの数の合計）: `COLLAB_MAX_DOC_NESTED_VALUES = 250_000`
     - 1 つの struct の中の値の数（`ContentAny` の値を、入れ子の中まで数えたものと、object のキーの数の合計）: `COLLAB_MAX_STRUCT_VALUES = 450_000`
     - 削除範囲の数: `COLLAB_MAX_DOC_STRUCTS`（struct の上限と同じ値）
5. **文書の入れ子の値の上限。** #120 の文書の上限（struct の数、state の byte 数）に、文書全体の入れ子の値の数 `COLLAB_MAX_DOC_NESTED_VALUES` を足す。超えるなら、#120 と同じく適用せずに `4413`・`document-too-large` で閉じる（seed は 413）。
6. **decode の前に、文書の残りの枠で判定する。** 新しい部分を `Y.decodeUpdate` で decode する前に、新しい部分の走査で得た struct の数・byte 数・入れ子の値の数で文書の上限を判定し、超えるなら decode せずに拒否する。struct の数が 0 なら struct の数は判定しない（L-1793）。これらは decode した後に数える増加（分割を足した値）以下の値なので、ここで拒否されるものは decode しても拒否される。通ったものは今までどおり decode して分割を数え、#120 の判定をする。
7. **struct の上限を 100,000 にする。** `COLLAB_MAX_DOC_STRUCTS` を 150,000 から 100,000 に下げる（#120 の値の変更）。
8. **awareness の 1 通の上限。** 認証後の awareness メッセージが `COLLAB_MAX_AWARENESS_MESSAGE_BYTES = 256 KiB` を超えたら、適用せずに捨て、`ws-message-rejected reason=awareness-too-large` をログに出す。接続は閉じない。
9. **awareness の状態の入れ子の上限。** 状態付きの項目の状態（`JSON.parse` した値）の入れ子の値の数（object・array の数と object のキーの数の合計）が `COLLAB_MAX_AWARENESS_STATE_NESTED = 64` を超えたら、そのメッセージを適用せずに捨て、`awareness-too-large` をログに出す。接続は閉じない。
10. **awareness の項目を読んでから適用する。** awareness メッセージの項目（clientID・clock・状態の JSON）を読み、次の規則で通す項目を選ぶ。通す項目が 1 つもなければ何も適用しない。一部を落としたときは、通す項目だけで awareness メッセージを作り直して適用する。
    - **状態付きの項目**は、次のどれかに当たれば落とす。1 つでも落としたら `ws-message-rejected reason=awareness-client-limit` をログに出す。
      - clientID が Worker 自身の Awareness の clientID である。
      - clientID を最後に名乗った userId（持ち主として記録した接続の userId）が、この接続の userId と違う。この userId の記録は、要件 11 で持ち主の記録を消した後も残す。
      - この接続が、別の clientID の持ち主である（同じメッセージで先に名乗った clientID を含む）。接続ごとに 1 個まで。
    - 通した状態付きの項目の clientID は、この接続を持ち主にする。同じ userId の別の接続が持ち主なら、この接続へ移す。
    - **状態が `null` の項目**は、この接続が持ち主の clientID のものだけを clock によらず通し、それ以外（持ち主が別の接続にいる clientID、持ち主のいない clientID、Worker 自身の clientID、Worker の Awareness が一度も見ていない clientID）はすべて黙って落とす（ログも出さない）。
      - 持ち主が別の接続にいる clientID の `null` を通すと、`applyAwarenessUpdate` は同じ clock の `null` でも状態を消す（背景の「削除と clock」）ので、持ち主の更新を受けるたびに同じ clock の `null` を送り返せば、その人の presence を消し続けられる。大きな clock（例: `Number.MAX_SAFE_INTEGER`）なら、Worker の `meta` の clock がその値になり、持ち主の以後の状態は clock が追いつかないのですべて捨てられる。正当な client が他人の clientID の `null` を送るのは期限切れの削除だけで、持ち主が接続中なら Worker は持ち主の更新を受けているので、適用しなくてよい。
      - 持ち主のいない clientID は、Worker の Awareness に状態が無い（状態があるのは持ち主のいる clientID と Worker 自身だけ。要件 11）ので、適用しても消すものが無く、`meta` の clock を進めて再接続した持ち主の状態を捨てさせるだけになる。
11. **接続が閉じたら、その接続の awareness の状態を消す。** 接続が閉じたら、その接続が持ち主として記録されている clientID について、持ち主の記録を消し（最後に名乗った userId の記録は残す）、Worker の Awareness からその状態を消して、削除を全員へ配信する。別の接続へ移した後の clientID は、記録も状態も消さない。消した clientID を別の userId の接続が状態付きで名乗っても、要件 10 で落とす。消した clientID を、同じ userId の接続が後から状態付きで名乗ったら（再接続した client が `enterActive` で送る状態）、通常の名乗りとして適用し、全員へ配信する（presence は再接続ですぐに戻る。背景の「削除と clock」）。
12. **読めない awareness メッセージ。** 要件 9・10 のために項目を読めない（長さが足りない、状態が JSON として読めないなど）なら、適用せずに捨て、`ws-message-rejected reason=invalid-message` をログに出す。接続は閉じない。
13. **閉じた後のメッセージは無視する。** 要件 1・2・4・5 で閉じた接続に、その後に届いたメッセージは処理しない（#120 の `rejected` を使う）。
14. **ログ。** ログには理由だけを出し、userId・clientID・メッセージの中身・byte 数・数えた値は出さない（既存の `ws-auth-failed reason=…` と同じ書き方）。
15. **client は `message-too-large` で専用の文言を出す。** `4413`・理由 `message-too-large` で閉じられたら、再接続せずに `error` にし（#120 のまま）、「送信するデータが大きすぎるため、共同編集の接続を終了しました。」と表示する。
16. **通常の編集・復元・presence は影響を受けない。** Worker の作り直し後の step2（文書の上限の内側の文書）は、要件 1・4・6 のどれにも当たらない。既存の配信・レート制限・#120 の判定の挙動は、要件 5〜7 で足した判定を除いて変えない。

## 方針

### collab-worker

- `constants.ts`（`export const NAME = 式;` の形。式はリテラルと算術だけにする。L-1310）:
  - 変更: `COLLAB_MAX_DOC_STRUCTS = 100_000`（コメントのメモリの見積もりも直す）
  - 追加: `COLLAB_MAX_MESSAGE_BYTES = (2 * 1024 + 512) * 1024`、`COLLAB_MAX_TICKET_MESSAGE_BYTES = 4 * 1024`、`COLLAB_MAX_SYNC_STEP1_BYTES = 64 * 1024`、`COLLAB_MAX_AWARENESS_MESSAGE_BYTES = 256 * 1024`、`COLLAB_MAX_DOC_NESTED_VALUES = 250_000`、`COLLAB_MAX_STRUCT_VALUES = 450_000`、`COLLAB_MAX_AWARENESS_STATE_NESTED = 64`、`COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE = "message-too-large"`
- 新しいファイル `yjsUpdateScan.ts` に `scanUpdate(update: Uint8Array): UpdateScan` を置く（V1 の形式を読む部分だけを閉じ込める。`yjsDocumentGrowth.ts` の見積もりとは変わる理由が違う）。
  - 戻り値: `{ structs: number; nested: number; maxStructValues: number; deleteRanges: number }`。`structs` は `GC` と `Item` の数（`Skip` は数えない）、`nested` は入れ子の値の数、`maxStructValues` は struct ごとの値の数の最大、`deleteRanges` は削除範囲の数。
  - `Y.UpdateDecoderV1`（yjs の公開の export）で読む。値は実体化しない。`ContentAny` の値は lib0 の `writeAny` のタグを読んでたどり、文字列と byte 列は長さだけ読んで飛ばす（`readVarString`・`readAny` は呼ばない）。キーの文字列も同じく飛ばす。
  - struct の見分け方は yjs 13.6.33 の `lazyStructReaderGenerator`（`yjs.mjs` の 3831-3835 行あたり）と同じにする。`info === 10`（byte 全体）なら `Skip`、`(info & BITS5) !== 0` なら `Item`、それ以外は `GC`。`Skip` と `GC` は長さ（`readLen`）を読む。
  - `Item` は、info の bit で origin（`BIT8` → `readLeftID`）、rightOrigin（`BIT7` → `readRightID`）を読み、どちらも無いときだけ親（`readParentInfo` が真なら親の名前の文字列、偽なら `readLeftID`）と、`BIT6` が立っていれば `parentSub`（文字列）を読む。その後に内容を読む。
  - 内容の種類（`info & BITS5`）ごとの読み方と扱い:

    | 番号 | 内容 | V1 での読み方（yjs 13.6.33） | 扱い |
    | --- | --- | --- | --- |
    | 1 | `ContentDeleted` | `readLen` | 通す |
    | 2 | `ContentJSON` | `readLen` の個数だけ `readString`（各要素は `JSON.parse` される文字列） | 拒否 |
    | 3 | `ContentBinary` | `readBuf` | 拒否 |
    | 4 | `ContentString` | `readString` | 拒否 |
    | 5 | `ContentEmbed` | `readJSON`（文字列） | 拒否 |
    | 6 | `ContentFormat` | `readKey`（文字列）と `readJSON`（文字列） | 拒否 |
    | 7 | `ContentType` | `readTypeRef`。型番号 3（`YXmlElement`）と 5（`YXmlHook`）は続けて `readKey`（文字列） | 型番号 1（Y.Map）だけ通す。ほかは拒否 |
    | 8 | `ContentAny` | `readLen` の個数だけ `readAny`（lib0 の `writeAny` の形式） | 通す。値を数える |
    | 9 | `ContentDoc` | `readString`（guid）と `readAny`（opts） | 拒否 |

    拒否する種類は、その時点で例外を投げる（読み飛ばさない）。0 と 10 以上の番号も例外にする。
  - `ContentAny` の値のタグ（lib0 0.2 の `writeAny`）: 127 undefined、126 null、125 整数（varint）、124 float32、123 float64、122 bigint64、121 false、120 true、119 文字列（長さ＋本体）、118 object（キーの数、続けてキーの文字列と値）、117 array（要素の数、続けて値）、116 `Uint8Array`（長さ＋本体）。それ以外のタグは例外。object・array は `nested` に 1 を足し、object のキーは `nested` と値の数に 1 ずつ足す。値の数は、タグを 1 つ読むごとに 1 を足す。
  - 削除範囲は、clientID ごとの範囲の数を足す（範囲の clock と長さは読み飛ばす）。
  - 入れ子が深すぎて再帰が溢れないよう、object・array は明示的なスタックでたどる。
- `yjsDocumentGrowth.ts`:
  - 新しい `readNovelUpdate(doc: Y.Doc, update: Uint8Array): { novel: Uint8Array; lowerBound: DocumentGrowth }`: `Y.diffUpdate(update, Y.encodeStateVector(doc))` で新しい部分を取り出し、`scanUpdate(novel)` で `lowerBound = { structs, bytes: novel.byteLength, nested }` を返す。
  - 今の `measureNovelUpdate(doc, update)` を `measureNovelGrowth(doc: Y.Doc, novel: Uint8Array, nested: number): DocumentGrowth` にする。`Y.diffUpdate` を中で呼ばず、新しい部分を受け取る。struct の数と byte 数の数え方（分割・`GC`・`Y.Skip`・削除済みの扱い）は変えない。`nested` は走査の値をそのまま返す（分割で入れ子の値は増えない）。
  - `DocumentGrowth` に `nested: number` を足す（`documentBudget.ts` の型）。
- `documentBudget.ts`:
  - 引数の `encodedBytes: () => number` を `measureDocument: () => { bytes: number; nested: number }` に、`limits` に `maxNested` を足す。`CollabRoom` は `measureDocument` を「`encodeStateAsUpdate` して、その結果を `scanUpdate` で数える」で渡す。
  - 入れ子の値の数は、byte 数と同じく「最後に測った値＋その後に通した量」で見積もり、上限を超えそうなときだけ測り直す。測り直しは byte 数と入れ子の値の数を同時に行う（`encodeStateAsUpdate` 1 回）。
  - `admit` を `admit(lowerBound: DocumentGrowth, measure: () => DocumentGrowth): boolean` にする。
    1. `lowerBound` で判定する（struct の数は `lowerBound.structs > 0` のときだけ。byte 数と入れ子の値の数は見積もりで判定し、超えそうなら測り直す）。超えるなら `measure` を呼ばずに `false`。
    2. `measure()` で増加を求め、同じ判定をする。超えるなら `false`。
    3. 通したら、byte 数と入れ子の値の数の見積もりに `growth` を足して `true`。
    - 1 回の `admit` で `measureDocument()` を呼ぶのは多くても 1 回にする。`measure` が例外を投げたら、そのまま呼び出し側へ投げる（見積もりには足さない）。
- `CollabRoom.ts`:
  - `onSocketMessage` の冒頭（`rejected` の判定の直後、`TextEncoder` の前）で、要件 1〜3 の大きさを見る。上限は `session.authed` で選ぶ。判定は private メソッド `exceedsMessageLimit(raw: string | Uint8Array, limit: number): boolean` に分ける（文字列は `length` で先に判定し、超えなければ byte 列にしてから判定する）。認証後に超えたら `rejectSocket(session, COLLAB_CLOSE_TOO_LARGE, COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE, "message-too-large")`。認証前に超えたら `session.rejected = true` にして `ws-auth-failed reason=message-too-large` を出し、`4401`・`unauthorized` で閉じる。
  - `judgeSyncMessage` の戻り値に `"message-too-large"` を足す。`readSyncUpdatePayload` が `null`（step1）を返したときは、メッセージの byte 数が `COLLAB_MAX_SYNC_STEP1_BYTES` を超えていれば `"message-too-large"` を返し、超えていなければ今までどおり `"admit"` を返す（`handleSyncMessage` が state vector を読むのはその後）。update を取り出したら、`Y.diffUpdate` の前に `scanUpdate(update)` で要件 4 を判定し、通ったら `readNovelUpdate` と `documentBudget.admit(lowerBound, () => measureNovelGrowth(this.doc, novel, lowerBound.nested))` を使う。`scanUpdate`・`measureNovelGrowth` の例外は今までどおり `invalid-message` にする。`onSocketMessage` は `message-too-large` を `rejectSocket` で閉じる。
  - `handleSeed` も同じ順序にする（要件 4 の数の上限を超えたら 413 と `seed-too-large`。例外は今までどおり捕まえない）。
  - awareness: レート制限の後、要件 8 の byte 数を見て、`readAwarenessEntries` で読み（要件 9 の数もここで数える）、`awarenessOwnership.judge` で通す項目を選ぶ。判定は private メソッド `judgeAwarenessMessage(session, data)` が `{ kind: "apply"; message: Uint8Array; claim: number | null; rejectedState: boolean } | { kind: "drop"; logReason: string | null }` を返すだけにし（ログ・適用はしない）、ログと適用と `commit` は `onSocketMessage` が行う（#120 の `judgeSyncMessage` と同じ分け方）。全部通したときは受けたメッセージを、一部を落としたときは `encodeAwarenessEntries(admitted)` を `handleAwarenessMessage` に渡す。
  - `onSocketClose` で `awarenessOwnership.release(session)` を呼び、持ち主だった clientID が返ったら `awarenessProtocol.removeAwarenessStates(this.awareness, [clientId], null)` で状態を消す（Awareness の `update` から既存の配信で全員へ届く）。
  - Worker 自身の clientID は `this.awareness.clientID`、見たことがあるかは `this.awareness.meta.has(id)` で渡す。
- `yjsProtocol.ts` に純関数を足す。
  - `readAwarenessEntries(data: Uint8Array): AwarenessEntry[]`: awareness メッセージ（`MSG_AWARENESS`、`varUint8Array` の update）を読み、項目ごとに `{ clientID: number; clock: number; stateJson: string; hasState: boolean; nested: number }` を返す。y-protocols と同じ形式（個数、clientID・clock・状態の JSON 文字列）で読み、状態は `JSON.parse` して `null` かを見て、入れ子の値の数を数える。読めない・JSON として読めないなら例外を投げる。`JSON.parse` の結果は返さない（判定の後に捨てる）。
  - `encodeAwarenessEntries(entries: AwarenessEntry[]): Uint8Array`: 項目から awareness メッセージを作り直す（`stateJson` はそのまま書く）。
- 新しいファイル `awarenessOwnership.ts` に `createAwarenessOwnership<S extends { userId: string }>()` を作る。awareness の clientID の持ち主だけを持ち、Yjs と WebSocket には依存しない。
  - 内部に `owners: Map<number, S>`（clientID → 持ち主の接続）、`held: WeakMap<S, number>`（接続 → 名乗った clientID。`release` を取りこぼしても閉じた接続への参照を残さない）、`lastUserId: Map<number, string>`（clientID → 最後に名乗った userId。`release` の後も消さない）を持つ。**持ち主の判定は `owners` だけで行う。** `held` は「この接続が持っている clientID」を引く索引で、`owners.get(held.get(session)) === session` のときだけ有効とみなす。
  - `judge(session, entries, context: { roomClientId: number }): { admitted: AwarenessEntry[]; claim: number | null; rejectedState: boolean }`: 要件 10 の規則で通す項目を選ぶ。記録は変えない。`null` の項目は持ち主の記録だけで判定するので、Worker の Awareness の `meta` は渡さない。
  - `commit(session, clientId)`: この接続を持ち主にし、`lastUserId` をこの接続の userId にする。前の持ち主（同じ userId の別の接続）の `held` は消さない。`judge` と `release` が `owners` で確かめるので、移された古い接続の索引は無効とみなされる（持ち主の判定の正本を `owners` に一本化し、二重の守りでどちらかがテストに固定されない状態を避ける）。
  - `release(session): number | null`: `held` からこの接続を消し、`owners.get(clientId) === session` のときだけ `owners` から消して、その clientID を返す。持ち主でなければ `null`。`lastUserId` は消さない。

### 実装で変えた点

上の本文は設計時点の記録として残す。実装（SRP リファクタリング）で次の 3 点を変えた。

- 1 通の型の振り分けと大きさの判定（本文の `exceedsMessageLimit`）は、`inboundMessage.ts` の `readInboundMessage` に置いた。
- sync・seed で共通の update の入場判定の手順（`scanUpdate` → `readNovelUpdate` → `documentBudget.admit`）は、`updateAdmission.ts` の `judgeUpdateAdmission` に置いた。
- 今の文書の大きさの測定（`encodeStateAsUpdate` して `scanUpdate` で数える）は、`yjsDocumentGrowth.ts` の `measureDocumentSize` に置いた。`CollabRoom` は `yjsUpdateScan` に依存しない。

### client

- `client/src/domain/collab/collabRoomPolicy.ts` に `COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE = "message-too-large"` を足し、`knownTerminalCloseReason` がこの理由も返すようにする（戻り値の型は 2 つの理由の合併にする）。`isTerminalCollabCloseCode` は変えない（`4413` のまま）。
- `client/src/domain/collab/collabOperationMessages.ts` に `message-too-large` の文言を足す。
- `collabWsSession.ts`・`browserCollabWsTransport.ts`・`useMapEditorCollab.ts` は変えない（#120 の仕組みで理由が文言まで届く）。参加者一覧は awareness の状態から作っているので、要件 11 で切断した参加者はすぐに一覧から消え、再接続すると戻る（client のコードは変わらない）。

## 決めたこと

**ユーザーの確認（2026-12-06）:** 次の 3 点は、ユーザーに推奨案を示して確認し、推奨案のとおりに決めた。(1) 文書の struct の上限を 150,000 から 100,000 に下げる。(2) 切断した接続が持ち主の awareness の状態をすぐに消す。(3) Worker が受け付ける内容の種類を、地図の Y.Doc が使うものに絞る。

- **認証後の 1 通の上限は 2.5 MiB（文書の上限 2 MiB ＋ 512 KiB）にする（第1周の 512 KiB から変えた）。**
  - 正当な最大のメッセージは、Worker の作り直し後の step2 と、途中から参加した client の最初の書き込みで、どちらも文書全体の state になる。#120 で文書は state 2 MiB までになったので、1 通の上限はそれより大きくなければならない。512 KiB では、文書が 512 KiB を超えたルームで Worker が作り直されると、再接続した全員の step2 が `4413` で拒否され、誰も復元できない。
  - 512 KiB の余裕は、#120 の byte 数の見積もりの誤差（分割 1 個 20 B の置き方による過小分。地図の文書では分割は 0）、再接続を待つ間（最大 2 分）の未送信の編集（イラスト 1 枚約 100 KB で 5 枚分）、sync メッセージの枠（数 byte）に当てる。
  - 空の Worker では、新しい部分は update 全体なので、2 MiB を超える update は #120 の文書の上限で `document-too-large` になる。1 通の上限を文書の上限より大きくしても、文書の上限で通らないものを新たに通すことはない。
  - 文書の上限ちょうど（2 MiB）にすると、見積もりの誤差や未送信の編集で、文書の上限の内側の step2 が `message-too-large` になりうる。理由が `document-too-large` と食い違い、利用者への文言も変わるので、余裕を持たせる。
- **ヒープは byte 数でも struct の数でも抑えきれないので、実体化する前の走査で「実体化すると重いもの」を数える（要件 4〜6）。**
  - 背景の計測のとおり、ヒープの大きい順に、struct（380〜530 B/個）、入れ子の object・array（42〜67 B/個）、それ以外の値（約 10〜12 B/個＋文字列の長さ）で、1 byte あたりでは「詰めた struct」と「詰めた `{}`」だけが 30 B を超える。struct の数は #120 で、入れ子の値の数はこのカードで、それぞれ文書全体と 1 通の上限を設ける。それ以外の値は 1 byte あたり約 5 B 以下なので、byte 数の上限で抑えられる。
  - `Y.diffUpdate` は struct を 1 個ずつ実体化するので、struct の数のヒープは溜まらない。溜まるのは 1 個の struct の中身と削除範囲で、それぞれ「1 struct の値の数」（`COLLAB_MAX_STRUCT_VALUES`）と「削除範囲の数」で抑える。入れ子の値の数は 1 通全体でも抑える（`Y.decodeUpdate` は全部を実体化するため）。
  - 走査は値を実体化しないので、走査そのもののヒープは読み途中のスタックだけになる。第1周の `countUpdateStructs` を `readAny` で書くと、走査で中身を実体化してしまう。
  - 1 通の数の上限は、文書の残りの枠ではなく、文書の上限そのものと比べる。Worker の作り直し後に 2 人目が送る step2 は、すでに Worker が持っている内容を含んだまま文書全体の大きさになるが、`Y.diffUpdate` の前には新しい部分が分からない。正当な step2 は文書全体を超えないので、文書の上限と同じ値なら拒否しない。
  - 上界として clock の幅（`Y.parseUpdateMeta` の from・to の差の合計）を使う案は採らない。clock の幅は struct の数以上なので安全側の判定にはなるが、同じフィールドを続けて書き換えると、削除済みの item が 1 つの struct にまとまり、struct の数より大きく外れる。計測（500 ノードの地図で、同じノードのラベルを 50 回ずつ続けて書き換える編集を計 150,000 回）では struct は 8,010 個、clock の幅は 155,000 で、Worker の作り直し後の復元を拒否してしまう。
- **内容の種類は、地図の Y.Doc が使うものだけを通す。** 正当な client と seed は `ContentAny`・`ContentDeleted`・Y.Map の `ContentType` しか作らない（背景）。`ContentJSON`・`ContentEmbed`・`ContentFormat` は JSON 文字列を `JSON.parse` するので、走査では長さしか分からず、実体化の重さを数えられない。`ContentDoc` は Y.Doc を作る。使わない種類を許す理由が無く、許すと数え方の抜け道になるので、走査の段階で捨てる。接続を閉じないのは、読めない sync と同じ扱いにそろえるため（正当な client は送らない）。
- **値の根拠（「state 2 MiB に入る正当な形の最大」から決める）。**
  - 正当な形で入れ子の値と 1 struct の値が最も多くなる形を、yjs 13.6.33 で 2 MiB まで詰めて数えた（第2周のレビューの計測を含む）。

    | 正当な形 | 1 件の大きさ | 2 MiB に入る件数 | 入れ子の値 | 1 struct の値 |
    | --- | --- | --- | --- | --- |
    | `groups` だけ（1 件が `{id, nodeIds: [2 個], label: ""}`） | 50 B | 約 41,900 件 | 約 21.0 万 | 約 37.7 万（`meta` の 1 struct） |
    | `relations` だけ（1 件が `{id, fromId, toId, kind, directed}`） | 68 B | 約 30,800 件 | 約 18.5 万 | 約 33.9 万（`meta` の 1 struct） |
    | 全ノードに `sources` 10 件と choice の属性 10 件 | 1 ノード約 837 B | 約 2,500 ノード | 約 21 万（1 ノード 84 個） | ノードのフィールドごとに分かれるので小さい |
    | 全ノードに number の属性 | — | — | 約 19.3 万 | 同上 |

    入れ子の値は object・array の数と object のキーの数、1 struct の値はそれに入れ子でない値を足した数（キーも 1 個と数える）。
  - `COLLAB_MAX_DOC_NESTED_VALUES = 250_000`。正当な形の最大（約 21 万）に約 2 割の余裕を足した。ヒープは 250,000 × 67 B ≈ 16.8 MB（キーは小さい object では実質ほぼ 0 B だが、多いキーを持つ object では 1 個あたり 40〜50 B になるので、上側の 67 B で数える）。正当な形は 1 byte あたり入れ子の値が約 0.1 個（object 1 個とキー数個に、id の 9 B の小数や文字列が付く）で、0.5 個/byte の `{}` の詰め込みとは 5 倍違う。
  - `COLLAB_MAX_STRUCT_VALUES = 450_000`。正当な最大（`groups` の約 37.7 万）に約 2 割の余裕を足した。1 struct の実体化は、入れ子の値（上限 250,000 × 67 B ≈ 16.8 MB）と、それ以外の値（残り 200,000 × 約 12 B ≈ 2.4 MB）で約 19.2 MB 以下。
  - 削除範囲の数は `COLLAB_MAX_DOC_STRUCTS`。削除範囲は 1 個以上の削除済みの struct を指すので、正当な文書の削除範囲の数は struct の数を超えない。100,000 範囲の実体化は約 4.9 MB。
- **sync の step1 には別の上限 64 KiB を設ける（L-061・L-1492）。**
  - step1 の中身は state vector で、y-protocols の `readSyncStep1` は `Y.encodeStateAsUpdate(doc, stateVector)` の中で state vector を Map に読み込む。2.5 MiB の state vector は約 29 MB を使う（第2周のレビューの計測）。step1 は文書を増やさないので #120 の判定の対象外で、1 通の上限（2.5 MiB）だけでは、この 29 MB がメモリの積み上げで最大の項目になる。64 KiB にすると約 0.7 MB（29 MB × 64 KiB ÷ 2.5 MiB）になる。
  - 超えたときは、ほかの 1 通の上限と同じく `4413`・`message-too-large` で閉じる。正当な client は送らないので、閉じても利用者の編集は止まらない。
  - **正当な利用を拒否しない根拠。**
    - 今の client は自分から step1 を送らない。`client/src/services/collab/collabYjsProtocol.ts:17` の `encodeSyncStep1` は定義されているが、テスト以外から呼ばれていない。client は Worker の step1 に step2 を返し、編集を update で送るだけである（#120 の対象外の「client が自分から step1 を送らないこと」）。
    - 64 KiB の state vector は数千の clientID ぶんにあたる。state vector は「clientID の数」に続けて、clientID ごとに clientID と clock を varuint で並べる。Yjs の clientID は 32 bit の乱数なので、varuint で 5 byte（2^28 以上。全体の約 94%）か 4 byte になる。clock は 128 未満で 1 byte、16,384 未満で 2 byte、約 210 万未満で 3 byte。1 件は 6〜8 byte で、64 KiB から sync の枠（種類 2 byte、長さと件数の varuint で 6 byte）を引くと、約 8,190 件（clock が 16,384 以上）〜約 10,920 件（clock が 128 未満）になる。
    - 1 つの文書の clientID は、書き込んだ Y.Doc の数（seed、参加者が参加するたびに作る Y.Doc、Next の作り直し）だけで、同時接続 8 のセッションでは多くて数百になる（再接続では同じ Y.Doc を使うので増えない）。
  - **将来 client が step1 を送るようになったときに見直す箇所。** client が再接続のたびに自分から step1 を送り、Worker の文書を step2 で受け取るようにする場合（#120 の対象外の項目の解消、#121 の対応など）は、次を見直す。
    - 文書の clientID の数の見積もりと `COLLAB_MAX_SYNC_STEP1_BYTES`（長いセッションで clientID が数千を超えないか。超えうるなら、上限を上げてメモリの表を測り直す）。
    - client の再接続の流れ（`collabWsSession.ts`・`useMapEditorCollab.ts`）で、step1 が `4413`・`message-too-large` で閉じられたときに再接続せずに error になること（今の仕組みのままそうなる）が、利用者にとって妥当か。
    - Worker が step1 に返す step2（文書の state 2 MiB まで）を、接続ごとに何度も作ることの CPU とメモリ（レート制限の 40 回/秒の内側）。
    - このカードの `CollabRoom` の step1 のテストと、`collab-worker/README.md` の上限の記述。
- **struct の上限を 150,000 から 100,000 に下げる（#120 の値の変更。ユーザー確認済み）。** 128 MB に収まる組み合わせを、背景の計測から最悪の値を積み上げて確かめた。

  | 内訳 | struct 150,000 | struct 100,000（採用） |
  | --- | --- | --- |
  | 文書の struct（state 2 MiB の内側で最もヒープの大きい形。150,000 は詰めた struct 1.18 MB で 63 MB と、短いキーの Y.Map 2.05 MB で 69 MB の大きい方。100,000 はノードの形の入れ子の Y.Map 1.9 MB で 53 MB） | 69 MB | 53 MB |
  | 文書の入れ子の値（250,000 個 × 67 B） | 16.8 MB | 16.8 MB |
  | 文書のそれ以外の値（state の残りの byte 数 × 約 5 B。struct と入れ子で byte 数をほぼ使い切るので小さい） | 2 MB | 2 MB |
  | 1 通の処理: 次の 2 つの大きい方 | 32 MB | 29 MB |
  | 　・step2・update: `Y.diffUpdate` の 1 struct の実体化（19.2 MB）、削除範囲（100,000〜150,000 × 49 B）、受けたメッセージと `Y.diffUpdate` の結果（2.5 MiB × 2） | 32 MB | 29 MB |
  | 　・step1: 64 KiB の state vector（約 0.7 MB）、受けたメッセージ（64 KiB）、返す step2（文書の state 2 MiB まで） | 3 MB | 3 MB |
  | 測り直しの `encodeStateAsUpdate` と走査 | 4 MB | 4 MB |
  | awareness の状態（9 個 × 約 1.05 MB。下の項） | 9.5 MB | 9.5 MB |
  | 合計 | 約 133 MB | 約 114 MB |

  - decode は文書の残りの枠の内側でしか走らないので、decode の結果と文書を合わせても、表の「文書」の行を超えない。`Y.diffUpdate` の実体化と decode は順に走り、前者は decode の前に捨てられるので、「1 通の処理」の行と decode を足さない。メッセージは 1 通ずつ処理されるので、step1 と step2 の処理も足さない。
  - struct 150,000 のままでは、最悪の積み上げが 128 MB を超える。100,000 なら約 14 MB の余裕がある。表の値は、それぞれの最悪の形が同時にそろう前提の上界で、実際の文書はずっと小さい。runtime と Worker のコード自体の分は測っていない（対象外）。
  - 正当な利用への影響（#120 の計測から）: 開始できる最大の文書は約 18,000 個、それを差分書き込みで 1 万回編集しても約 33,000 個で、100,000 に収まる。自動レイアウトで 1 回 250 ノード動く仮定（約 190 個/回）では、500 ノードの地図で約 500 回の編集で上限に当たる（150,000 なら約 700 回）。#120 の設計書はこの差を理由に 150,000 を選んだが、それは decode の一時的なヒープと awareness を含めない見積もり（最悪 90 MB）だった。
  - 当たったときは今までどおり `4413`・`document-too-large` になり、共同編集を終えて開き直せば JSON を通して作り直される（#120 の対象外の項目）。
- **decode の前に、文書の残りの枠で判定する（要件 6）。** 新しい部分の struct の数・byte 数・入れ子の値の数は、走査で実体化せずに分かり、decode した後に数える増加の下限になっている。これで decode するのは、文書と新しい部分を合わせても上限の内側に収まるときだけになる。
- **`scanUpdate` は yjs の V1 の形式を自前で読む。** V1 は送受信の形式で、yjs のマイナー更新で変わらない前提だが、#120 の `findIndexSS` と同じく、yjs と lib0 の版を上げるときにこの関数のテスト（`Y.decodeUpdate` の数と一致するか）で確かめる。
- **認証前の上限は 4 KiB にし、`4401` で閉じる。** 正当なチケットは数百 byte。認証前の失敗はすべて `4401`・`unauthorized` で閉じているので、それに揃える（client の扱いも変わらない）。認証前は全体を `TextDecoder` で文字列にしているので、判定はその前に置く。
- **文字列のメッセージは `length` で先に拒否する（要件 3）。** UTF-16 の 1 コード単位は UTF-8 で 1〜3 byte になる（サロゲートペアは 2 コード単位で 4 byte なので、1 コード単位あたり 3 byte 以下）。そのため byte 数は必ず `length` 以上で、`length` が上限を超える文字列は byte 数も上限を超える。この判定は正当な文字列を拒否しない。`length` が上限以下の文字列は、`TextEncoder` の結果が上限の 3 倍以下なので、変換してから byte 数で判定してよい。正当な client は文字列を送らない（チケットも sync も awareness もバイナリ）。
- **awareness のメモリは、1 通の大きさ・状態の入れ子・状態の数の 3 つで抑える（L-1492）。**
  - 正当な最大は「全ノードを範囲選択した」ときの `selectedNodeIds`。文書の上限の内側のノードは、state 2 MiB で約 1.1〜1.4 万ノード（1 ノード 145〜195 B）、struct 100,000 でノード 1 個 9 struct とすると約 1.1 万ノードで、約 1.1 万 × 14 B ≈ 155 KB になる（struct 150,000 なら約 1.4 万ノードで約 200 KB）。256 KiB はこれに余裕を持たせた値で、超えたら presence が届かないだけにし、接続は閉じない。
  - 状態は `JSON.parse` した形で残る。入れ子を 64 個までにすると（正当な状態は、外側の object・キー 5 個・`selectedNodeIds` の配列・`viewportCenter` の object とキー 2 個で 10 個）、256 KiB の状態のヒープは、値の多い配列の約 1.05 MB（4.0 B/byte）までになる。`{}` を詰めた形（5.6 MB）とキーの多い object（2.3 MB）は入れ子の上限で落ちる。
  - 状態の数は、要件 10・11 で「生きている接続が持ち主の clientID（接続ごとに 1 個）」と Worker 自身だけになり、同時接続 8 で 9 個まで。合計は約 9.5 MB。
  - 切断した接続の状態を 30 秒残すと、接続し直すたびに新しい clientID の状態が積み上がり、8 接続と再接続の分で 45〜90 MB（`{}` を詰めた 5.6 MB の状態の場合）になりうる。そこで、切断したらその接続の状態をすぐに消す（要件 11）。y-websocket のサーバーも、接続が閉じたらその接続が制御していた clientID の状態を消す。
  - 利用者から見える変化: 他の参加者が切断すると、30 秒待たずにすぐ参加者一覧と presence から消える。ネットワーク断でも、Worker が切断に気づいた時点で消える。再接続した client は `enterActive` で clock を 1 つ進めた状態を送るので、presence は再接続した時点ですぐに戻る（背景の「削除と clock」。Worker が消すのは他人の clientID なので、`removeAwarenessStates` は clock を進めず、再接続の状態は無視されない）。client のコードは変えない。参加者の脱落（2 分の猶予）は Worker の接続の記録で決まり、awareness とは別なので変わらない。
  - 1 通の上限を正当な最大（約 200 KB）まで下げる案は採らない。状態のヒープは入れ子の数で抑えたので、byte 数を下げても約 2 割しか減らず、id の桁や表示名の長さで正当な選択を落とす危険が増える。ルーム全体の awareness の byte 数に上限を設ける案も、状態の数が 9 個に収まったので採らない。
- **awareness の clientID は、状態付きの項目だけを 1 接続 1 個に制限し、違反は閉じずに落とす。**
  - 正当な client は、状態付きでは自分の clientID だけを送る（背景）。`null` は、この接続が持ち主の clientID のものだけを通し、他人の clientID の `null` は黙って落とす。正当な client が他人の clientID の `null` を送るのは期限切れの削除だけで、持ち主が接続中なら Worker は持ち主の更新を受けているので要らず、持ち主がいなければ Worker の Awareness に消す状態が無い。通すと、同じ clock の `null` の繰り返しで持ち主の presence を消し続けられ、大きな clock ならルームが続く間止められる。ログは、見ていない clientID の `null` と同じく出さない（`awareness-client-limit` は状態付きの名乗りの違反を表すもので、`null` の落とし方は見ていない clientID と揃える。正当な client の期限切れの削除と区別できず、正当な経路でログが出るのを避ける）。
  - 見ていない clientID の `null` は、Worker の作り直し後に正当な client が送る（背景）ので、拒否して閉じると作り直しの 30 秒後に全員が切断される。適用すると `meta` が増え、clock が固定されて後の正当な状態が無視されるので、黙って落とす。ログも出さない（正当な経路で毎回起きるため）。
  - 同じ userId の別の接続からの名乗りは、再接続のために持ち主を移す。別の userId の clientID を状態付きで名乗るのはなりすましなので落とす。
  - 持ち主の判定は `owners` に一本化する（`awarenessOwnership.ts`）。接続ごとの索引（`held`）は、`owners` がその接続を指すときだけ有効とみなす。持ち主を移しても前の接続の索引は消さず（`owners` が前の接続を指さなくなるので無効になる）、接続が閉じたときは `owners` がその接続を指す clientID だけを消す（状態もそのときだけ消す）。こうしないと、移した後に古い接続が閉じたとき、新しい接続の記録と状態まで消え、別の userId の接続がその clientID を名乗れるようになる。
  - 別の userId かどうかは、clientID を最後に名乗った userId（`lastUserId`）と比べ、接続が閉じて持ち主の記録を消した後もこれは残す。消すと、切断の直後に別の userId の接続が古い clock でその clientID を先に名乗って持ち主になり、再接続した持ち主の名乗りが `awareness-client-limit` で落ち、その接続が閉じるまで presence が戻らない。`lastUserId` の寿命は Worker の Awareness の `meta` と同じ（ルームの生存中は消さない）で、名乗った clientID ごとに 1 件（数値と userId で数十 byte）、`meta` と同じく接続の回数の分だけ増える。
  - 違反を閉じない理由: 違反は適用しないので、メモリは守れる。正当な client は違反を送らないが、送るとしたら想定していない経路（client の不具合）で、閉じると再接続しない `4413` か、新しい close コードを client に足す必要がある。落とすだけなら利用者の編集は止まらない。悪意のある client は、閉じても再接続して同じことができる（チケットの発行の回数でしか抑えられない）ので、閉じても守りは強くならない。
  - 接続のたびに新しい clientID を名乗れるので、`meta`（clientID ごとに clock と時刻だけ）は接続の回数だけ増える。接続の回数はチケットの発行（Next の API）と同時接続 8 で抑えられ、1 項目は数十 byte なので、このカードでは抑えない。
- **close コード `4400` は足さない。** 第1周では、壊れた awareness と clientID の違反を `4400` で閉じる案だった。#120 で読めない sync を「捨てて閉じない」にしたことと揃え、awareness と使わない内容の種類も捨てるだけにする。閉じるのは、1 通が大きすぎる場合（要件 1・4）と文書が大きすぎる場合（#120・要件 5）だけで、どちらも正当な client の文書の同期が欠けたまま続かないように、再接続しない `4413` で知らせる。#120 の要件 5 の「読めない sync で接続を閉じるか」も、閉じないことに決める。
- **close の理由は `message-too-large`。** #120 の設計書の予定どおり、`4413` を使い、理由で `document-too-large` と分ける。要件 4 の 1 通の中の数の上限も、1 通の大きさの問題なので `message-too-large` にする。文書の入れ子の値の上限（要件 5）は、文書の大きさの問題なので `document-too-large` にする。
- **上限の近くでの測り直しの頻度（#120 の対象外の項目）は、このカードでは扱わない。** 文書が byte 数か入れ子の値の数の上限の近くにあると、文書を増やさない step2 や、削除済みの範囲だけの削除範囲でも、メッセージごとに `encodeStateAsUpdate` と走査（2 MiB で 10 ms 前後の見込み）が走りうる。これは CPU の問題で、このカードの対象（1 通の大きさとメモリ）とは別の軸になる。回数は文書のレート制限（40 回/秒・userId ごと）と同時接続 8 で上限があり、メモリは増えない。要件 6 の変更でも、1 回の `admit` で測り直すのは 1 回までにしたので、測り直しの回数は増えない。対策（測り直しの間隔の下限、適用で文書も pending も変わらなかった update の差し戻し）は、workerd での CPU 時間の実測と合わせて別のカードで扱う。
- **ログは理由だけ。** `message-too-large`・`awareness-too-large`・`awareness-client-limit`・`invalid-message` を出し、userId・clientID・byte 数・数えた値・中身は出さない。見ていない clientID の `null` を落とすときはログを出さない。

## テスト

TDD の RED を確かめる対象は、今のコードで通ってしまうもの・今のコードに無いものである。

- 上限を超える 1 通（認証後の sync・文字列、64 KiB を超える step1、認証前のチケット）が `message-too-large` で閉じられない。
- 1 struct に `{}` を詰めた update、削除範囲を詰めた update、使わない内容の種類の update が適用される。
- 文書の残りの枠を超える新しい部分を、判定の前に decode する（`measure` が呼ばれる）。
- awareness の 2 つ目の clientID・別の userId の clientID・Worker 自身の clientID の状態付きの名乗り、見ていない clientID の `null`、256 KiB を超える awareness、入れ子の多い状態が適用される。切断した接続の状態が残る。
- 読めない awareness で `invalid-message` が出ない。
- client が `4413`・`message-too-large` で閉じられても、専用の文言にならない。

collab-worker は ts-jest の `isolatedModules`、client は next/jest（SWC）で変換するため、テストの実行では型を検査しない。型の変更は `npm run typecheck` で確かめ、RED と GREEN は `npm test -- <file>` で確かめる。未定義の関数・定数を参照するテストは、実行時の失敗で RED を確かめる。collab-worker のテストで `jest.*` を使うときは `@jest/globals` から import する。

collab-worker（`npm test -- tests/<file>`）:

- `yjsUpdateScan`（新規 `tests/yjsUpdateScan.test.ts`）:
  - `structs` が `Y.decodeUpdate(update).structs` から `Y.Skip` を除いた数と一致する。`GC`、`Y.Skip`（`Y.mergeUpdates` で欠けた範囲を作る）、origin・rightOrigin の有無、親が名前・ID の場合、`parentSub` の有無、`ContentDeleted`・`ContentAny`・Y.Map の `ContentType` を含む update で確かめる（RED: 関数が無い）。
  - `nested` と `maxStructValues` が、`ContentAny` の値を JavaScript でたどって数えた数と一致する。lib0 の `writeAny` の全部のタグ（undefined・null・整数・float32・float64・bigint・真偽・文字列・object・array・`Uint8Array`）を含む値と、深い入れ子（10,000 段）で確かめる。
  - `deleteRanges` が `Y.decodeUpdate(update).ds` の範囲の数と一致する。
  - 地図の書き方の update が例外を投げずに通る: `nodes` の下の Y.Map の作成、JSON の値（全属性の形の object・配列・文字列・数・真偽・null）の `set`、上書き・`delete`、ノードの Y.Map の削除と作り直し、`Y.UndoManager` の Undo・Redo、Y.Map でない値を Y.Map で作り直す書き込み。それぞれの update を `Y.encodeStateAsUpdate` と `doc.on("update")` の両方で取り、`scanUpdate` に通す。client の書き込みの関数は Worker から import できないので、同じ Yjs の操作で作る（client 側のテストと対にする）。
  - Y.Text の挿入（`ContentString`）、Y.Array（`ContentType` の型番号 0）、`ContentJSON`・`ContentEmbed`・`ContentFormat`・`ContentBinary`・`ContentDoc`、未知の内容の番号・未知の `writeAny` のタグ、途中で切れた update で例外を投げる。
  - 走査が値を実体化しないことは Jest では確かめにくいので、実装計画の手動の確認にする。2.0 MB の `{}` の配列（1 struct）の update を、`node --max-old-space-size=16` で `scanUpdate` に通して OOM にならないこと（同じ update の `Y.diffUpdate` は 40 MB で OOM になる）を確かめる。
- `yjsProtocol`:
  - `readAwarenessEntries` が `encodeAwarenessUpdate` の項目（状態あり・`null`、複数の clientID）を読み、状態の入れ子の値の数を返す。`encodeAwarenessEntries` で作り直したメッセージを y-protocols の `applyAwarenessUpdate` で適用すると、元と同じ状態になる。
  - 途中で切れたメッセージ、状態が JSON として読めないメッセージで例外を投げる。
- `awarenessOwnership`（新規 `tests/awarenessOwnership.test.ts`）:
  - 最初の状態付きの項目は通り、`claim` になる。同じ接続の 2 つ目の clientID は落ち、`rejectedState` になる。同じメッセージで 2 つの clientID を名乗ったときも、2 つ目が落ちる。
  - 別の userId の接続が持つ clientID の状態付きの項目は落ちる。同じ userId の別の接続が持つ clientID は通り、`commit` で持ち主が移る。
  - 移した後に古い接続を `release` すると `null` が返り、新しい接続はその clientID の状態を送り続けられ、別の userId の接続は名乗れない。新しい接続を `release` するとその clientID が返り、同じ userId の接続は名乗れる（別の userId の接続は `release` の後も名乗れない）。
  - `release` した clientID は、別の userId の接続には名乗れず、同じ userId の別の接続は名乗れる。
  - 他人が持つ clientID の `null` の項目は落ち、`claim` にならず、持ち主は変わらない。
  - 状態付きと自分の clientID の `null` と持ち主のいない clientID の `null` を混ぜた 1 通は、受けた順を保って前の 2 つだけを通し、状態付きの clientID が `claim` になる。
  - 移された古い接続は、別の clientID を新しく名乗れる（索引が `owners` で無効になる）。
  - Worker 自身の clientID の状態付きの項目は落ちる（`rejectedState`）。`null` の項目は黙って落ちる（`rejectedState` にならない）。
  - 持ち主のいない clientID の `null` は黙って落ちる（`release` した clientID は同じ userId の別の接続からでも落ちる）。
  - 持ち主がいる他人の clientID の `null` は、clock によらず黙って落ちる（持ち主を移された古い接続も同じ）。この接続が持ち主の clientID の `null` は、clock によらず通る。
- `yjsDocumentGrowth`:
  - `readNovelUpdate` が、空の文書では update 全体を、同じ内容を持つ文書では削除の情報だけを新しい部分として返し、`lowerBound` が新しい部分の struct の数・byte 数・入れ子の値の数になる。
  - 既存の `measureNovelUpdate` のテストは、`Y.diffUpdate` で取り出した新しい部分を `measureNovelGrowth` で数えるテスト内の補助関数（`novelGrowthWithoutScan`。分割のテストは `Y.Text` を使い走査で拒否されるため、`scanUpdate` を通さない）に置き換え、期待値（struct の数と byte 数）は変えない。
  - 長さ 2 以上の `GC` を含む地図の文書で、`lowerBound.structs` が `measureNovelGrowth` の `structs` 以下になる（下限であることの確認）。
- `documentBudget`:
  - `lowerBound` の struct の数・byte 数・入れ子の値の数のどれかで（測り直した後も）上限を超えると、`measure` を呼ばずに拒否する。
  - `lowerBound` が通ると `measure` を 1 回呼び、その結果で判定し、通した byte 数と入れ子の値の数を次の見積もりに足す（RED: 今の `admit` は `measure` を呼ばない）。
  - 入れ子の値の数の見積もりが上限内なら `measureDocument` を呼ばない。超えそうなときだけ呼び、測り直した値で通す・拒否する。
  - 1 回の `admit` で `measureDocument` を呼ぶのは多くても 1 回。
  - `measure` が例外を投げると、そのまま投げ、見積もりは変わらない。
  - 既存のテスト（struct の数は `structs > 0` のときだけ判定、予約で上限を超えた後も `structs = 0` は byte 数だけで判定）は、`lowerBound` と `measure` の両方で同じことを確かめる形に直す。
- `CollabRoom`:
  - step1 の上限: state vector を詰めた step1 を `COLLAB_MAX_SYNC_STEP1_BYTES` ちょうどで送ると閉じずに step2 が返る。1 byte 超えると `4413`・`message-too-large` で閉じ、`ws-message-rejected reason=message-too-large` を出し、step2 を返さない（RED: 今は 2.5 MiB まで読んで応答する）。既存の「step1 は判定せずに step2 で応答する」のテスト（通常の大きさ）はそのまま通る。
  - 1 通の上限: 未知の種類（先頭が `MSG_SYNC`・`MSG_AWARENESS` 以外）のメッセージを `COLLAB_MAX_MESSAGE_BYTES` ちょうどで送ると閉じない。1 byte 超えると `4413`・`message-too-large` で閉じ、`ws-message-rejected reason=message-too-large` を出す。上限を超える sync の update は適用も配信もされない（RED）。
  - 文字列のメッセージ: 認証後に `length` が上限を超える文字列で閉じる。`length` は上限以下でも UTF-8 で上限を超える文字列（3 byte の文字の繰り返し）でも閉じる（RED）。
  - 認証前: `ticket:` の後に 4 KiB を超える文字を続けたメッセージで、`4401`・`unauthorized` で閉じ、`ws-auth-failed reason=message-too-large` を出し、`invalid-ticket` は出さない（RED: 今は `invalid-ticket` になる）。4 KiB ちょうどは大きさでは拒否しない。正当なチケットは今までどおり通る。
  - 1 通の中の数: 1 つの Y.Map のキーに `{}` を 1,000,000 個持つ配列を入れた update（2.0 MB、1 struct）を送ると、`message-too-large` で閉じ、適用も配信もされない（RED: 今は state 2 MiB 未満・struct 1 個なので適用される）。値が `COLLAB_MAX_STRUCT_VALUES` を超える整数の配列、削除範囲が `COLLAB_MAX_DOC_STRUCTS` を超える update でも閉じる（RED）。それぞれ上限ちょうどなら 1 通の数では拒否しない。
  - 文書の入れ子の値: `{}` を 150,000 個持つ update を 2 通（別のキー）送ると、2 通目で `document-too-large` で閉じ、2 通目は適用されない（RED）。
  - 使わない内容の種類: Y.Text の挿入の update は適用されず、`invalid-message` を出し、接続は閉じない（RED）。
  - 閉じた後に同じ接続から届いた正当な update・awareness は適用されない。
  - 文書の上限との順序: `COLLAB_MAX_DOC_BYTES` を少し超える文字列の値を持つ update（1 通の上限の内側）は、今までどおり `document-too-large` で閉じ、`message-too-large` にならない（回帰）。
  - Worker の作り直し後の復元: 既存の「上限の近くまで育てた文書は空のルームへ step2 で戻しても通る」と「複数の接続が同じ文書を step2 で戻しても通る」が、struct の上限 100,000 でそのまま通る（回帰）。正当な形の最大に近い文書（`meta` の `groups` だけで state が 2 MiB の 9 割。入れ子の値は約 19 万、1 struct の値は約 34 万）の step2 も、空のルームで通る（回帰。入れ子の値と 1 struct の値の上限が、正当な文書を拒否しないこと）。
  - seed: 1 通の中の数の上限を超える seed は 413 と `seed-too-large`（RED）。
  - awareness:
    - 1 接続が 2 つ目の clientID を状態付きで名乗ると、その項目は適用も配信もされず、`awareness-client-limit` を出し、接続は閉じない。1 つ目の clientID の更新は続けて配信される（RED）。
    - 別の userId の接続の clientID を状態付きで名乗ると、適用されない（RED）。
    - 同じ userId の新しい接続が同じ clientID を名乗ると通る。その後に古い接続が閉じても、その clientID の削除は配信されず、新しい接続の更新は配信され続け、別の userId の接続はその clientID を名乗れない。
    - 接続が閉じると、その接続の clientID の削除が他の接続へすぐに配信される（RED: 今は 30 秒の期限切れまで残る）。
    - 閉じた後に、同じ userId の新しい接続が同じ clientID を clock を 1 つ進めて状態付きで名乗ると、適用されて他の接続へ配信される（presence がすぐ戻る）。受ける側を y-protocols の Awareness で作り、配信された削除と状態を順に `applyAwarenessUpdate` して、最後に状態を持つことも確かめる。同じ clock のままの名乗りは適用されない（clock の扱いが y-protocols のとおりであることの固定）。
    - 新しい接続が名乗る前に古い接続が閉じ、削除が新しい接続にも届く順序でも、その後の名乗り（clock を 2 つ進めた状態）は適用されて配信される。
    - Worker 自身の clientID を状態付きで名乗ると適用されない（RED）。
    - 見ていない clientID の `null` を大きな clock で送った後、その clientID を持つ正当な接続が小さな clock で状態を送ると、適用されて配信される（RED: 今は `meta` の clock が固定され、無視される）。`null` を送った接続は閉じられず、ログも出ない。
    - bob が clientID 201 を名乗った後、alice が 201 の `null` を同じ clock で送っても配信されず、受信側の 201 の状態は残る（接続は閉じず、ログも出ない）。bob が次の clock で更新した後に、alice が同じ clock の `null` を送り直しても消えない（繰り返しの攻撃）。
    - bob が clientID 201 を clock 1 で名乗った後、alice が 201 の `null` を `Number.MAX_SAFE_INTEGER` の clock で送っても配信されず（接続は閉じず、ログも出ない）、bob の次の clock 2 の状態が受信側に届く。
    - `COLLAB_MAX_AWARENESS_MESSAGE_BYTES` を超える awareness は適用されず、`awareness-too-large` を出し、接続は閉じない（RED）。ちょうどなら通る。
    - 状態の入れ子が `COLLAB_MAX_AWARENESS_STATE_NESTED` を超える awareness は適用されず、`awareness-too-large` を出す（RED）。ちょうどなら通る。client が実際に送る形の状態（`selectedNodeIds` を 11,000 個）は通る。
    - 読めない awareness は適用されず、`invalid-message` を出し、接続は閉じない（RED）。
  - 既存の配信・レート制限・文書の上限・seed・export のテストがそのまま通る。
- 定数: `COLLAB_MAX_MESSAGE_BYTES` が `COLLAB_MAX_DOC_BYTES` より大きいことを確かめる（文書の上限を上げたときに 1 通の上限を上げ忘れないため）。
- 既存のテストがすべて通る（`npm test` と `npm run typecheck`）。

client（`client` で `npm run verify`）:

- `collabRoomPolicy.sync.test.ts`: `COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE` が Worker の定数と一致する（RED）。
- `collabRoomPolicy.test.ts`: `knownTerminalCloseReason("message-too-large")` が理由を返す（RED）。`document-too-large` と知らない理由の挙動は変わらない。
- `collabOperationMessages.test.ts`: `message-too-large` の文言（RED）。
- `useMapEditorCollab`: `4413`・理由 `message-too-large` で閉じられたら、その文言で通知し、チケットの取り直しを呼ばない（RED）。
- `mapDocumentYjs.test.ts` の要件 11 のテスト（#120。Worker の `COLLAB_MAX_DOC_STRUCTS` を読む）が、100,000 でもそのまま通る（約 2,000 ノードの 1 万回の編集の外挿は約 33,000 個）。
- **client が作る update が許可リストの内側であること（L-049・L-057）。** 新しい `client/src/domain/collab/__tests__/mapDocumentYjsContentKinds.test.ts` で、次の操作で出る update（`doc.on("update")` で取る）と、操作後の `Y.encodeStateAsUpdate` を `Y.decodeUpdate` し、struct が `GC`・`Skip`・`Item` だけで、`Item` の内容が `ContentAny`・`ContentDeleted`・Y.Map の `ContentType`（型番号 1）だけであることを確かめる。許す種類の一覧は、Worker の `scanUpdate` の表と同じものをテストの中に書く（Worker のコードは client から import しない。#120 の `readCollabWorkerConstant` と同じく、パッケージをまたいで実装を読み込まない）。
  - 全属性（`illustration`・`note`・`links`・`tags`・`sources`・`mapLinks`・`locked`・`layoutPinned`・`labelFontSize`・`labelBold`・`labelUnderline`・`icon`・`kind`・`task`・`customAttributes` と、`meta` の `treeDirection`・`layoutSpacing`・`layoutStyle`・`branchLayouts`・`relations`・`groups`・`tour`・`learn`）を持つ文書の `applyMapDocumentToYDoc`。
  - フィールドの変更・削除、ノードの削除、同じ id のノードの作り直し、Y.Map でない値を持つノードの作り直し（`writeNodes`）。
  - `collabUndoManager` の Undo・Redo（`collabDocumentSession` を通す）。
  - seed の `encodeDocumentJson`（`client/src/server/collab/collabDocumentCodec.ts`）と `recompactYjsUpdate` の結果。
  - 今の client で通る（RED にはならない）。許可リストや client の書き込みが変わり、Worker に拒否される update を作るようになったら失敗させるための固定である。Worker 側の `yjsUpdateScan` のテスト（地図の書き方の update が通る）と対にする。
- `useMapEditorCollab`: 再接続して `active` に戻ったとき、local awareness を送る（回帰。presence が再接続ですぐ戻る前提の固定。既存のテストに無ければ足す）。

## 変更するファイル

- `collab-worker/src/constants.ts`
- `collab-worker/src/yjsUpdateScan.ts`（新規）
- `collab-worker/src/yjsProtocol.ts`
- `collab-worker/src/awarenessOwnership.ts`（新規）
- `collab-worker/src/yjsDocumentGrowth.ts`
- `collab-worker/src/documentBudget.ts`
- `collab-worker/src/CollabRoom.ts`
- `collab-worker/tests/yjsUpdateScan.test.ts`（新規）、`collab-worker/tests/yjsProtocol.test.ts`、`collab-worker/tests/awarenessOwnership.test.ts`（新規）、`collab-worker/tests/yjsDocumentGrowth.test.ts`、`collab-worker/tests/documentBudget.test.ts`、`collab-worker/tests/CollabRoom.test.ts`
- `collab-worker/README.md`: 「制約」の struct の上限を 100,000 に直し、1 通の上限（認証後・step1・認証前・awareness）、1 通の中の数の上限、使う内容の種類、文書の入れ子の値の上限、decode の前の判定、awareness の clientID の制限と切断時の状態の削除、ログの理由を書き足す。読めない sync・awareness と使わない内容の種類は閉じないことを書く。
- `client/src/domain/collab/collabRoomPolicy.ts`、`client/src/domain/collab/collabOperationMessages.ts`
- `client/src/domain/collab/__tests__/collabRoomPolicy.sync.test.ts`、`collabRoomPolicy.test.ts`、`collabOperationMessages.test.ts`、`mapDocumentYjsContentKinds.test.ts`（新規）、`client/src/hooks/__tests__/useMapEditorCollab.test.tsx`
- `docs/specifications/features.md` の 41 章（リアルタイム共同編集）:
  - 「文書の大きさの上限」の項: struct の数を 100,000 に直し、入れ子の値の上限を足す。1 通の上限（2.5 MiB）を足し、大きな変更（貼り付けなど）は 2.5 MiB を超えると `message-too-large`（「送信するデータが大きすぎるため、共同編集の接続を終了しました。」）、2.5 MiB 以下で文書が上限を超えると `document-too-large`（既存の文言）になることを両方書く。
  - 41.2 presence: 256 KiB を超える presence や入れ子の多い presence は届かないこと、切断した参加者はすぐに一覧と presence から消え、再接続すると戻ることを書く。
- `docs/testing/browser-test-cases.md` の AR-03（切断後 2 分以内の再接続）の期待に、「切断した参加者の presence（参加者一覧・選択の輪郭・ビューポートの枠）は、他の参加者の画面からすぐ消え、再接続すると戻る」を足す。
- `ROADMAP.md`: 「現在地」に #100 の完了（ロードマップ外・かんばん #100）と struct の上限の変更を書き、#120 の項の「struct 150,000」の記述との関係が分かるようにする。「最終更新」の日付を改める。
- `SECURITY.md` は変えない。

## 対象外

- **workerd での実測。** ヒープの数値は Node（V8）での計測。runtime と Worker のコード自体が使う分、同じ isolate に別の DO が同居するかどうか、受信した 32 MiB までのメッセージを runtime がどれだけ持つかを含め、本番の余裕は確かめていない。「決めたこと」の積み上げは、それぞれの最悪の形が同時にそろう前提の上界である。
- **32 MiB までの受信そのもの。** 1 通の上限を超えるメッセージも、Cloudflare の runtime が受け取った後に判定する。受信のバッファは runtime が持つので、Worker の側では減らせない。
- **上限の近くでの測り直しの頻度（CPU）。** 「決めたこと」のとおり、別のカードで扱う。
- **1 秒あたりの byte 数（帯域）の制限。** 2.5 MiB × 40 回/秒の配信で送信のバッファが膨らむ問題は、回数と 1 通の上限で抑えるにとどめる。
- **awareness の中身の検証。** 状態の `userId`・`displayName` は client が自分で書く値で、Worker はチケットの userId と照らさない。他人の名前で presence を出すことは、clientID の制限とは別に今も可能。他人の clientID の `null` は要件 10 で落とすので、`null` を繰り返し送っても他人の presence は消せない。また、Worker が作り直されると clientID と userId の対応（`lastUserId`）はメモリから消える。作り直しの後、他人の clientID を本人より先に名乗った参加者がいると、本人の presence はルームが続く間（本人が再読み込みして新しい clientID になるまで）届かない。認証済みの参加者だけが起こせ、影響は presence に限られる（文書は変わらない）。
- **y-protocols の `meta` が消えないこと。** 要件 10 で増え方を抑えるにとどめる。
- **`4410`・`4429` などほかの close コードで再接続しないこと。**
- **壊れた sync・awareness、使わない内容の種類を送り続ける接続を閉じること。** 捨てるだけにし、回数はレート制限で抑える。
- **seed の body の大きさ。** seed は Next からの管理 API（サービスの秘密で認証）で、#120 の文書の上限と、このカードの走査と decode の前の判定で抑える。WebSocket の 1 通の上限（2.5 MiB）は当てない。
- **client が自分から step1 を送らないこと、seed と各 client のノードの競合（#121）。** #120 の設計書のとおり。
