# 共同編集の client が Worker の Y.Doc を受け取ってから書く 設計

カード: #121 / ブランチ: `fix/collab-client-receives-worker-doc` / 関連: #120(差分書き込み)、#100(update の上限)

## 1. 問題

- client は自分の sync step1 を送らない。Worker の step1 に step2 で答えるだけなので、Worker の Y.Doc(seed を含む)を受け取らない。
- 最初の書き込み(`useCollabLocalDocumentPush` の開始時 push)は、空の Y.Doc に全ノードを自分の clientID で作る。seed と同じ Y.Map のキーへの並行書き込みになり、Yjs は clientID で勝者を決める(大きい方が残る)。
- seed が勝つと、以後の client の編集は負けた側の Y.Map に入るため、Worker の文書と終了時の成果物に出ない。
- join や再読込のたびに、文書 1 つ分の struct が増える。
- 再接続でも step1 を送らないので、切断中の他者の変更が届かない。

## 2. 再現(実装前に実施)

実際の `createCollabDocumentSession`、Worker の `handleSyncMessage`、yjs を esbuild でまとめた使い捨てスクリプトで確認した(seed の clientID は 1000。ノード 2 件。ラベルを `child` から `EDITED` に変更)。

| 条件 | 現状の Worker の書き出し | step1 を送って受け取ってから書く |
|---|---|---|
| client の clientID < seed | `root,child`(編集が消える) | `root,EDITED` |
| client の clientID > seed | `root,EDITED` | `root,EDITED` |
| 4 回 join したときの struct 数 | 21 → 28 → 35 → 42 → 49 | 21 のまま |
| 再接続後の client の表示(他者が `OTHER` に変更) | `child` | `OTHER` |

現状の「client < seed」では、client の画面は `EDITED` のまま Worker と食い違う。

## 3. 方針

**client が自分の step1 を送り、Worker の step2 を受け取るまで UI を `active` にしない。`connecting` / `reconnecting` の間は、文書の編集をすべて止める。** 同期前のローカル編集が生まれないので、受け取った文書とのマージは要らない。Worker のソースは変えない(`handleSyncMessage` はすでに step1 に step2 で答える)。

### 3.1 シーケンス(接続と再接続で同じ)

1. client → `ticket:…`
2. Worker → step1(認証後)。それより先に他者の awareness や update が届くこともある。
3. client は最初の受信で WS の状態が `active` になる。この時点で自分の step1 を送る(UI は `connecting` / `reconnecting` のまま)。
4. client → Worker の step1 への step2(現状どおり。手元にしかない内容と削除を送る)。
5. Worker → client の step1 への step2。
6. client は step2 を適用し、「受け取り済み」を確かめてから UI を `active` にする(接続ごとに 1 回だけ)。
7. `readDocument()` が手元の文書と同じ内容でなければ、画面へ投影する。投影で世代が進むので、開始時 push は送らない(既存の判定のまま)。同じ内容(`isSameCollabDocument`)なら投影しない。投影は Undo 履歴と画面の状態を消すためで、再接続のたびに消さないようにする。このときは開始時 push が走るが、差分が無いので update は出ない。

「最初の受信」や「何かの update を受けた」は完了の印にしない。完了の印は sync の step2 だけにする。

### 3.2 準備完了の条件

`document.syncStatus()` を次の 3 値にする。

| 値 | 条件 | 扱い |
|---|---|---|
| `pending` | step2 が未着、または内容はあるが `readDocument()` が null | 待つ。`active` にしない |
| `empty` | step2 を受け、`meta` も `nodes` も 0 件 | 所有者は `active`(開始時 push が文書を作る)。参加者は待つ |
| `ready` | step2 を受け、`readDocument()` が成功 | `active` |

受信のたびに(`handleMessage` の後で)確かめるが、**準備完了の適用(`active` 遷移と初期投影)は接続ごとに 1 回**にする。適用済みの印は `requestSync` と一緒に戻し、適用後の受信では何も遷移させない(以後の反映は `onRemoteOrUndoDocument`)。WS の `active` では `planCollabConnectionTransition` を呼ばず、準備完了の適用で `active` として呼ぶ。`reconnectingSince` はこの適用で初めて消える。step2 の前に再び切断した場合は、最初の切断の時刻を保ち、2 分の猶予を数え直さない。

`received` の印は step2 を適用した**後**に立てる(step2 の適用自体は投影を通知しない)。空のルームで待つ参加者は、他の参加者の step2 が配信されて内容が入ると `ready` になる。

### 3.3 変更点

| ファイル | 変更 |
|---|---|
| `client/src/services/collab/collabYjsProtocol.ts` | 受信が sync の step2 かを判定する関数を足す(`encodeSyncStep1` は既存) |
| `client/src/services/collab/collabDocumentSession.ts` | `requestSync(send)`(受け取り済みを false に戻して step1 を送る)と `syncStatus()` を足す。受け取り済みになるまでリモート投影を通知しない。`initialPushDone` をやめ、origin は「`meta` に `version` が無ければ `COLLAB_INITIAL_LOCAL_ORIGIN`、あれば `COLLAB_LOCAL_ORIGIN`」で決める |
| `client/src/hooks/useMapEditorCollab.ts` | WS の `active` で `requestSync`。準備完了で既存の `active` 遷移を接続ごとに 1 回適用。初回同期のタイマー(3.5)。再接続 effect の依存の修正(3.6) |
| `client/src/services/collab/collabSyncGate.ts` | 準備完了の判定(接続ごとに 1 回)と初回のタイムアウトのタイマー(3.2、3.5) |
| `client/src/domain/collab/isSameCollabDocument.ts` | 受け取った文書が手元と同じ内容かを判定する(3.1) |
| `client/src/domain/collab/collabSessionUi.ts` | 編集ロックを掛ける状態の判定 `isCollabEditLocked` を足す |
| `client/src/domain/history/mapHistory.ts` | lease に、ロックで取り消されたかを返す `cancelledByLock` を足す |
| `client/src/hooks/useNodeNoteEditing.ts` | ロックで取り消された下書きを捨てる(3.4) |
| `client/src/components/map/CollabLockStatus.tsx` | 状態の表示と退出ボタン(3.4) |
| `client/src/hooks/useMapHistory.ts` | 編集ロック `setEditLocked` / `isEditLocked`(3.4) |
| `client/src/hooks/useNodeLayoutState.ts`、`useNodes.ts` | ロック中は各 `apply*` と `setBranchLayout` が失敗を返す。`setEditLocked` を `MapEditor` へ渡す |
| `client/src/components/map/CollabEditLock.tsx` | ロックの反映だけを行う部品(3.4) |
| `client/src/hooks/useMapJsonImport.ts`、`useMapFilePersistence.ts`、`useMapPersistence.ts` | 適用の直前に `isImportBlocked` を確かめる(3.4) |
| `client/src/components/map/MapEditor.tsx` | `CollabEditLock` と、`inert` の外の `CollabLockStatus` を置く(3.4) |
| `client/src/domain/collab/collabMessages.ts` | ロック中の表示の文言を足す |
| `client/src/domain/collab/collabRoomPolicy.ts` | `COLLAB_SYNC_TIMEOUT_MS = 30_000` を足す |

`collabWsSession.ts`、`useCollabLocalDocumentPush.ts`、`collab-worker/src` は変えない。

origin の変更が要る理由は、受け取った文書への最初のユーザー編集を Undo の対象にするため。現状のフラグのままだと、最初の編集が Undo できない。

### 3.4 接続中の編集ロック

#### 現状

- `connecting` / `reconnecting` 中は、`editorShortcutsEnabled` でキーボード操作と一部のボタンが止まるだけである。加えて `MapEditor` は `connecting` / `reconnecting` / `error` の間、編集画面の根(ヘッダーと Dock の「退出」「再試行」を含む)を `inert` にするので、実ブラウザでは画面内を操作できない(jsdom は `inert` を強制しない)。ただし `inert` は、window のリスナーで続くドラッグや、非同期に完了する AI・イラストの反映は止めない。
- 文書(`NodeMapState`)の変更は、すべて `useMapHistory` の `commit` / `preview` / `undo` / `redo` / `beginGroup` / `reset` を通る。利用者は `useNodeLayoutState` だけで、その利用者は `useNodes` だけである。ここ 1 か所で止められる。

#### ロック

- `locked` は `collabSession.status` が `connecting` または `reconnecting` のとき true。`useNodes` は共同編集の hook より先に呼ぶので、ロックは状態が決まってから `CollabEditLock` の `useLayoutEffect` で `setEditLocked(locked)` を呼んで反映する(`useMapHistory` が ref に持つ)。`CollabEditLock` は `MapEditor` の画面より前に置く兄弟にする。根が `inert` になると `MapStage` が進行中のドラッグを layout effect で確定するので、親の effect では取り消しが間に合わない。`idle` / `active` / `error` では止めない。
- true にした時点で、進行中の履歴グループ(ドラッグ、リサイズ、詳細メモの入力)を**取り消す**。グループ開始前の状態に戻り、lease は無効になる。リサイズが残らないので、投影を飛ばす既存のガード(L-775)にも当たらない。
- ロック中は `commit` / `preview` / `undo` / `redo` は何もせず false を返し、`beginGroup` は無効な lease を返す。
- 詳細メモの入力中の下書きは、lease の `cancelledByLock` が true なら捨てて書かない。ロックが解けた後の blur、タイマー、Escape でも書かない。フォーカスを保ったまま入力を続けた場合は、その入力(取り消した下書きを含む値)も捨てて欄を現在のメモに戻し、以後の入力は新しいグループで受ける。
- `reset`(`replaceMap`)は止めない。受け取った文書の投影が通る経路である。ほかの呼び出し元は、JSON 読込(`jsonImport` が `idle` 以外で拒否。読み取り中に共同編集が始まった場合も、適用の直前に `isImportBlocked` で確かめて取り込まない)、競合の解決(競合中は開始できない)、起動時の復元である。
- `useNodeLayoutState` の `apply*` は `commit` の戻り値を見ずに true を返すので、先頭でロックを確かめて false を返す。`setBranchLayout` は `{ ok: false, reason: "invalid" }`。AI の適用や取り込みを成功と表示しないため(L-001)。
- Yjs への書き込みと `yjsUndo` / `yjsRedo` はもともと `active` のときだけ動く。別のマップへの枝の移動と切り出しは `idle` 以外で拒否されている。

#### 表示と UX の代償

- ロック中は編集画面に `role="status"` の表示を常時出す。「接続中は編集できません。」「再接続中は編集できません。」。根の `inert` は変えないので、この間は表示の移動、拡大縮小、選択、マップの切り替えもできない(現状どおり)。
- 退出の手段: この変更で `reconnecting` と `error` に長く留まる場面が増える(step2 が届かない場合)ので、表示を `inert` の外に置き、`reconnecting` と `error` では「共同編集をやめる」ボタン(既存の `onLeaveCollab`)を並べる。`error` は「接続エラーのため編集できません。」と表示し、退出すると `idle` に戻って編集できる。
- `reconnecting` の退出は退出 API が要る。通信エラー(`fetch` の例外)は `connection-error` の失敗として通知し、退出しない(`onLeaveCollab` で捕まえる)。
- `reconnecting` で退出すると、Worker に未送達の編集は送れない(所有者の手元には残り、参加者の分は失われる)。所有者はセッションを終了せずに抜ける(2 分の脱落と同じ結果。5 を参照)。
- `connecting` 中はやめるボタンを出さない(`onLeaveCollab` は `connecting` を拒否する)。最初の受信からは最長 30 秒で `error` になり、そこで退出できる。
- 所有者は「開始」を押してから準備完了まで編集できない。初回同期は最初の受信から最長 30 秒(開始 API と WS の接続時間は別に加わる)。
- **再接続中は、脱落の猶予の最長 2 分まで編集できない。** 切断中に手元で編集を続けることはできなくなる。
- 切断した瞬間に進行中だった操作(ドラッグ、入力中のメモ)は取り消される。

#### 所有者と参加者、初回と再接続

| 場面 | ロックにより成り立つこと |
|---|---|
| 所有者の初回 | `documentJson` を読むのは `connecting` にした後なので、手元と seed は同じ内容。受け取った文書の投影で失う編集がない。空のルームは開始時 push が手元の文書を書く |
| 参加者の初回 | 参加シェルの一時的な空文書を、ルームの内容で置き換える。`joinSession` の呼び出し中から編集できない |
| 再接続(両者) | 切断前の確定した編集は手元の Y.Doc にあり、手順 4 の step2 で届く。切断後の編集は生まれないので、投影で置き換えて失う内容がない |
| `error`(タイムアウトと脱落を含む) | runtime を破棄してロックを解く。手元の文書は残る。画面は現状どおり `inert` のままで、「共同編集をやめる」で `idle` に戻ると編集できる |

### 3.5 タイムアウトと失敗

- 初回同期のタイマーは runtime(`attachWs`)ごとに 1 本。最初の WS の `active` で始め、準備完了まで持ち続ける。**準備完了前の切断(`reconnecting`)では解除も再開始もしない。**
- `COLLAB_SYNC_TIMEOUT_MS` 以内に最初の準備完了にならなければ、`reconnecting` 中でも既存の `error` 遷移(runtime の破棄、`connection-error` の通知)にする。ローカルの文書は変えず、編集ロックは解ける。
- 一度準備完了した後の再接続には個別のタイマーを持たない。UI は `reconnecting` のままで、既存の 2 分の猶予が脱落を決める。ここで runtime を早く捨てると、切断前の未送信の編集を失う。
- タイマーは、最初の準備完了、`error`、`closed`(tearDown・アンマウントを含む)で解除する(L-108)。
- 所有者が初回同期でタイムアウトした場合、サーバーのセッションは残る。hook はそれを覚え、次の開始の前に終了する(終了しないと `already-exists` になる)。
- 破棄した socket(接続中に捨てたものを含む)は後から `error` / `close` / 受信を通知しうる。runtime の現在の接続でなければ無視する。
- 古い接続の結果を持ち越さないよう、`requestSync` のたびに受け取り済みを false に戻す。タイマーは runtime ごとに持つ(L-037 / L-571)。

### 3.6 再接続 effect の修正

チケット再発行の effect は `collabSession` オブジェクトに依存している。再接続中の `connecting` は新しいオブジェクトを作るので、そのたびに再発行して WS を張り直す。`active` を step2 まで遅らせると 1 往復ぶん窓が広がり、張り直しが続いて完了しないおそれがある。

また、ブラウザは失敗した接続で `error` の後に `close` を発火する。一度受理された後は `collabWsSession` が両方で `reconnecting` を通知するので、1 回の失敗で再発行が 2 回走りうる。

- 依存を「`reconnecting` の sessionId」と「失敗回数の state」にする。
- 失敗回数は接続の試行ごとに 1 回だけ増やす。hook が直前の WS 状態を runtime ごとに覚え、`reconnecting` 以外から `reconnecting` に変わったときだけ増やす(次の試行は必ず `connecting` を通る)。`collabWsSession.ts` は変えない。
- `connecting` への遷移では再発行しない。接続に失敗したときは今までどおりすぐ再試行する。
- 再発行の `fetch` が例外になった場合(オフライン)も、失敗と同じく 2 秒後に再試行する。依存を絞ると effect が作り直されないので、捕まえないと再発行が止まる。

### 3.7 Durable Object の作り直しと空のルーム

- `CollabRoom` は `server.accept()` を使い、WebSocket Hibernation API を使っていない。配備などで作り直されると WS は切れ、文書は空になる。
- 再接続した client は手元の文書を持つので、step2 は空でも `ready` になり、手順 4 で文書が戻る(1 通の上限 2.5 MiB はこのためにある)。
- seed が無い空のルーム: 所有者は開始時 push で文書を作る。参加者は空文書を書かずに待つ。現状は参加者の空文書の `layoutMode` / `nextId` が復元内容と競合しうる。

### 3.8 互換性と配備順

Worker を変えないので、配備順の制約はない。

| 組み合わせ | 結果 |
|---|---|
| 旧 client + 現行 Worker | 現状どおり |
| 新 client + 現行・旧 Worker | step1 への応答は以前からあるので動く |
| 同じルームに新旧の client が混在 | 旧 client の開始時 push は今までどおり全ノードを作り直す。再読込するまで残る |

## 4. テスト(TDD)

client(`npm run verify`):

- `collabDocumentSession.test.ts`: seed 済みのサーバー Y.Doc とメッセージを往復し、clientID が seed より小さい場合と大きい場合の両方で、編集がサーバーと書き出し結果に出る。再接続で他者の変更が届く。join を繰り返しても struct が増えない。`syncStatus()` の 3 値。step2 前は投影しない。受け取り後の最初の編集は Undo できる。
- `useMapHistory` のテスト: ロック中は `commit` / `preview` / `undo` / `redo` / `beginGroup` が状態も履歴も世代も変えず、`onContentCommitted` を呼ばない。`reset` は反映する。ロックした時点で進行中のグループが取り消され、lease は無効になる。解除後は編集できる。
- `useNodes` のテスト: ロック中に、文書を変える公開関数(追加、削除、移動、ピン移動、リサイズ、配置と様式、関連線とグループ、ツアー、学習、AI の適用、取り込み、Undo / Redo)を順に呼んでも状態が変わらず、結果を返すものは失敗を返す。
- `MapEditor` のテスト: `connecting` と `reconnecting` でロックされ、状態の表示が出る。ドラッグ、ツールバーの Undo で文書が変わらない(コンテキストメニューからの操作は `useNodes` のテストで公開関数として確かめる)。ドラッグ中に切断すると位置が戻り、再接続の投影が反映される。表示と退出ボタンは `inert` の外にあり、`reconnecting` と `error` のボタンは `onLeaveCollab` を呼ぶ。`connecting` にはボタンがない。`active` では表示が消える。`error` ではロックが解ける。
- `useMapEditorCollab.test.tsx`: step2 前は `active` にならない。step1 を 1 回送る。空のルームで所有者と参加者の扱いが分かれる。準備完了後に受信を続けても `active` の適用(初期投影)は 1 回で、再接続ではもう 1 回だけ適用して `reconnectingSince` が消える。初回のタイムアウトで `error`。チケット受理後・step2 前に切断して再接続した場合も、30 秒は最初の `active` から数える。step2 が来なければ `reconnecting` 中でも `error`。準備完了後の再接続中はタイムアウトで破棄しない。タイマーが残らない。再接続で step2 が遅れても `reissueTicket` は 1 回。transport が `error` → `close` の順に通知しても、その試行の失敗は 1 回で `reissueTicket` は 1 回。接続失敗では再試行する。再発行が例外でも 2 秒後に再試行する。退出 API が例外なら退出せず失敗を通知する。
- `isSameCollabDocument.test.ts`: 同じ内容と違う内容の判定。同じ内容への開始時の書き込みは update を出さない。
- `collabSyncGate.test.ts`: 接続ごとに 1 回の準備完了、所有者と参加者の `empty` の扱い、初回のタイマー。
- `useNodeNoteEditing.test.ts`: ロックで取り消された下書きは、フォーカスを保った入力や Escape でも書かない。
- 編集ロックの `useNodes` と `MapEditor` のテストは `useNodesEditLock.test.ts` と `MapEditorCollabLock.test.tsx` に置く。
- 既存のモック session に `requestSync` と `syncStatus`(既定 `ready`)を足す。

collab-worker(Jest と typecheck):

- `CollabRoom.test.ts`: seed 済みルームで、認証後の client の step1 に step2 が返る。受け取った文書へ差分を書いた update が、clientID の大小の両方で `export` に出る。Worker は変えないので、これは契約を固定するテストで、最初から成功する。

## 5. 範囲外

- 再接続中もオフラインで編集を続けられるようにすること(受け取った文書との 3 者マージが要る)。
- 空のルームが TTL を待つ間にメモリから追い出され、内容が失われる可能性。
- 接続エラー後に残る所有者のセッションの後始末(現状の接続エラーと同じ)。`reconnecting` で「共同編集をやめる」を押した所有者は、セッションが残る間は再開始が `already-exists` になりうる(ルームが空になれば TTL の退避で終わる。他の参加者が残る間は続く)。
- 同じフィールドの同時編集は、CRDT の規則でどちらか一方になる。
- ノード id の採番の衝突。

実装計画の最終タスクで `ROADMAP.md` を更新する。実ブラウザと実 Worker での確認は `docs/testing/browser-test-cases.md` の AR 節に追加する。

## 6. 決めたこと

利用者の判断が要る点は、推奨案を採用した。

| # | 論点 | 採用 | ほかの案 |
|---|---|---|---|
| 1 | 最初の書き込みと受信の順序 | 受信が先。受信後は差分だけ書く | 先に書く(現状の不具合) |
| 2 | 同期の完了まで UI を `active` にしない | する。接続の表示が 1 往復ぶん長くなる | `active` にして書き込みだけ止める |
| 3 | 接続中の編集 | 文書の編集をすべて止め、表示で知らせる(3.4)。再接続中は最長 2 分 | 編集を許して 3 者マージする(削除・id の衝突・書き込み失敗の扱いと通知が要る)。手元の文書全体を書く(他者の変更が消えるので不可) |
| 4 | 空のルームの参加者 | 内容が届くまで待ち、30 秒で接続エラー | 手元の空文書を書く(現状) |
| 5 | タイムアウト | 30 秒(2 MiB の受信を遅い回線でも待つ) | 10 秒 |
| 6 | 新旧 client の混在 | 対処しない(再読込で解消) | Worker で旧 client を拒否する |
