# 共同編集のローカル update の送信を束ねる（設計）

- かんばん: #109「パフォーマンス[大] 共同編集中のローカル編集で文書全体を Y.Doc へ書き直して送るのをやめ、差分を送る」
- 作成日: 2026-12-09

## 背景と現状

カード #109 は 2026-12-05 の main（a07850f4）を読んで書かれた。そのあと #120（`docs/superpowers/specs/2026-12-05-collab-ydoc-diff-write-design.md`、コミット 18595f99 ほか）で、カードの前半はすでに直っている。

- **済んでいること（#120）:** `client/src/domain/collab/mapDocumentYjs.ts` の `writeDocumentIntoYDoc` は、ノードを id で突き合わせ、変わったフィールドだけを `setIfChanged` で書く。全キーの delete と全ノードの set し直しはしていない。同じ内容を書いたときは update を出さない。`client/src/domain/collab/__tests__/mapDocumentYjs.test.ts` に「1 フィールドの変更の update は文書全体の 1/10 未満」「同じ内容を書いても update を出さない」のテストがある。
- **残っていること:**
  1. 送信の回数。`client/src/components/map/MapEditor.tsx` の effect は `persistence.currentSnapshot` が変わるたびに `collab.pushLocalDocumentJson` を呼ぶ。`client/src/services/collab/collabDocumentSession.ts` の `onDocUpdate` は、ローカルの update が出るたびに 1 通ずつ `options.send` で WebSocket へ送る。ドラッグ中は pointermove ごとに 1 通になり、間引きが無い。60Hz なら 60 通/秒で、collab-worker の `COLLAB_DOC_UPDATE_LIMIT`（`collab-worker/src/constants.ts`、40 通/秒）を超える。超えた分は Worker が捨てるため、後続の update が依存の欠けたまま pending になり、他の参加者の画面が再同期まで止まって見えるおそれがある。
  2. 完了条件の「1 ノードの変更で送る update がそのノード分だけになる」ことを、送信（session の `send`）の側で確かめるテストが無い（domain の `Y.Doc` の update でだけ確かめている）。

pointermove ごとの文書 JSON 化は、当時は関連カード #112 に残した。#112 完了後は残らない。共同編集の文書 push は履歴の確定と開始時の 1 回だけである（「決めたこと」）。

## 要件

1. **送信を束ねる場所は WebSocket へ送る直前にする。** `collabDocumentSession` の `onDocUpdate` で、ローカル由来（`COLLAB_REMOTE_WS_ORIGIN` 以外）の update を即座に `options.send` せず、送信待ちに積む。手元の `Y.Doc` への書き込み（`pushLocalDocument`）、Undo/Redo、投影（`notifyProjection`）は今までどおり同期で行う。
   - 理由: 手元の `Y.Doc` への書き込みを遅らせると、その間に相手の update が届いたとき、まだ書いていない自分の編集が投影で消えるか、古い手元の文書で相手の変更を上書きする（`writeNodes` は手元に無いノードを消す）。送信だけを遅らせれば、手元の `Y.Doc` はいつも最新で、相手の update との合成は Yjs が行う。
2. **束ね方:** 送信の間隔を `COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS = 56`（18 通/秒）以上にする。
   - 送信待ちが空で、前回の送信から 56ms 以上たっているときは、その update をすぐに送る（最初の 1 通を遅らせない）。「前回の送信」の初期値は経過済み（`-Infinity`）とし、セッションの最初の 1 通はすぐ送る。時計が巻き戻ったとき（`now < 前回の送信`）も経過済みとみなす。
   - それ以外は送信待ちに積み、前回の送信から 56ms たった時点で、積んだ update を `Y.mergeUpdates` で 1 通にまとめて送る。タイマーは 1 本だけにする。タイマーの満了時に（時計の違いで）まだ 56ms たっていなければ、送らずに残りの時間でタイマーを掛け直す。
   - 時計の既定は `performance.now`（単調増加）とする。
   - これで、通常送信どうしの間隔は `COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS` 以上になり、どの 1 秒の半開区間 `[t, t + 1000)` でも送信は `Math.ceil(1000 / COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS)` 通（18 通）以下に収まる（大きさの上限で個別に送る場合と、退出・ページ終了・破棄で flush する場合を除く）。Worker の limiter（`collab-worker` の `createSlidingWindowLimiter`）も `now - t < windowMs` の半開区間で数えるので、同じ数え方で比べられる。カードの完了条件「20 回/秒以下」はこの意味で満たす。
   - **まとめる大きさの上限:** まとめた 1 通は Worker の 1 通の検査（`collab-worker/src/updateAdmission.ts` の `judgeUpdateAdmission`。2.5 MiB、入れ子の値 250,000 など。超えると `4413`（`message-too-large`）で閉じられ、client は再接続しない）を受ける。`Y.mergeUpdates` は上書きされた値も残すので、まとめた大きさはほぼ各 update の合計になる。そこで送信待ちのバイト数の合計に上限 `COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES = 256 * 1024` を設ける。新しい update を積むと上限を超えるときは、上限内の送信待ちを 1 通にまとめてすぐ送り、新しい update は単独ですぐ送る。1 通だけで上限を超える update も、まとめずにすぐ送る。この場合は 20 通/秒の保証が一時的に外れる（大量の貼り付けや、その直後の Undo/Redo など、まれな操作に限られる）。
3. **送信待ちを送り切る（flush）とき:**
   - タイマーが満了したとき。
   - 共同編集の退出 API を呼ぶ前と、ページを閉じる直前の `pagehide`。session の `flushPendingUpdates()` を呼ぶ。所有者の終了には後述の HTTP 保存手順を使う。
   - `destroy` の最初（`destroyed` を立てる前）に送信を試みる。送信の例外は破棄の外へ伝播させず、文書の後始末と接続の切断を続ける。送信先が閉じていれば `send` 側で捨てられる（`collabWsSession.send` は `active` でないとき捨てる）。再接続では同じ session を使い続け、再接続後は Worker の step1 に対する step2 で手元の全状態を送り直すので、送信待ちが捨てられても取り戻せる（今と同じ）。
   - flush 後はタイマーを消す。`destroy` の後にタイマーが動いても何も送らない。
   - hook からは `runtimeRef.current?.document.flushPendingUpdates()` で呼ぶ。runtime が無いときは何もしない（`collabSession.status` が `error` でも runtime があれば呼ぶ。送信先が閉じていれば `send` 側で捨てられる）。
   - タブを閉じる直前の送信待ちを失わないよう、`useMapEditorCollab.ts` は共同編集中（`idle` 以外）だけ `window` の `pagehide` で `flushPendingUpdates()` を呼ぶ（アンマウントで外す）。
   - **送信待ちが送れずに捨てられる経路と、取り戻し方**（どれも今より悪くならない。今も、閉じた接続へ即座に送った update は捨てられている）:
     - 同じ session のままの再接続: タイマーの満了時に接続が `active` でなければ `send` 側で捨てられる。再接続後、Worker の step1 に client が `handleMessage` で step2（手元の `Y.Doc` の全状態）を返すので取り戻せる。
     - `tearDownRuntime` を伴う作り直し（`attachWs` の先頭、`applyUiReset`、`applyConnection`、アンマウント）: `destroy` の最初の flush で古い接続へ送る。閉じていれば捨てられるが、編集は手元の地図の状態（React の状態）には残る。
     - 退出は API の前に flush する。所有者の終了は HTTP の本文に送信待ちを含む Y.Doc の状態を添える。
4. **awareness と sync の応答は束ねない。** `onAwarenessUpdate` の送信と、`handleMessage` の sync の応答（step2 など）は今までどおりすぐ送る。sync の応答には手元の全状態が入るため、送信待ちの update と重複して届いても Yjs の適用は冪等で問題ない。
5. **時刻とタイマーは注入できるようにする。** `CreateCollabDocumentSessionOptions` に任意の `scheduler`（`now(): number`、`setTimeout(fn, ms): unknown`、`clearTimeout(handle): void`）を足し、省略時は `performance.now`・グローバルの `setTimeout`・`clearTimeout` を使う。テストは偽の時計で回数と間隔を確かめる（Jest の fake timers に頼らなくてよい形）。
6. **束ねる処理は純粋な部品に分ける。** 送信待ちの管理（積む・送るか待つかの判定・まとめる）は、Yjs の `mergeUpdates` と scheduler を受け取る小さな部品（`client/src/services/collab/collabUpdateSendBatcher.ts` の `createCollabUpdateSendBatcher`）にし、`collabDocumentSession` はそれを使うだけにする。session は `flushPendingUpdates()` で部品の `flush()` を呼ぶ。部品の公開面と契約:
   - `enqueue(update)`: 要件 2 のとおり、すぐ送るか、積んでタイマーを（無ければ）1 本掛ける。`dispose` の後は何もしない。
   - `flush()`: 積みがあれば 1 通にまとめて送り、タイマーを消して ID を `null` に戻し、「前回の送信」の時刻を更新する。積みが空なら何もしない（時刻も更新しない）。`dispose` の後は何もしない。
   - `dispose()`: タイマーを消して ID を `null` に戻し、積みを捨てる。以後の `enqueue`・`flush` は何もしない。
   - session の `destroy` は `flush()` → `dispose()` の順で呼ぶ。
   - 既定の scheduler（`performance.now`・`setTimeout`・`clearTimeout`）は、モジュールの読み込み時ではなく呼び出し時に参照する（Jest の fake timers を後から入れても効くように）。
7. **完了条件のテスト:**
   - session のテストで、500 ノードの文書を最初に書き（すぐ送られる）、そこで `send` の記録を空にする。1 ノードの 1 フィールドだけを変え、偽の時計を 56ms 進めてタイマーを満了させる。その間に `send` に渡った sync メッセージ（ヘッダー込み。awareness を除く）のバイト数の合計が、文書全体の `Y.encodeStateAsUpdate` の 1/10 未満であること。
   - 送信待ちの合計が `COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES` を超えるときは、まとめずに送ること（部品の単体テスト）。
   - `flushPendingUpdates()` で送信待ちがすぐ送られること。`onEndCollab`・`onLeaveCollab` が API を呼ぶ前に `flushPendingUpdates()` を呼ぶこと（hook のテスト）。
   - 偽の時計で 60Hz（16ms 間隔）のローカル変更を続けたとき、どの 1 秒の半開区間 `[t, t + 1000)` でも、`send` に渡る doc の update が 20 通以下であること。数え方は `maxSendsInWindow`（半開区間 [t, t+windowMs) の最大件数。`client/src/services/collab/testing/sendWindowCount.ts`）を使う。
   - 束ねて送った update を別の `Y.Doc` に順に適用すると、送信元と同じ文書になること（束ねても内容を失わない）。
   - `destroy` で送信待ちが送られ、そのあとタイマーが動いても `send` が呼ばれないこと。`dispose` の後の `enqueue`・`flush` が何もしないこと。空の `flush` が「前回の送信」の時刻を進めないこと。
   - 既定の scheduler で作った本物の session（hook が session を作る経路）が、実際に束ねて送ること（1 件。配線漏れの検出）。
   - 送信待ちが空で間隔が空いているときの最初の 1 通は、すぐ送られること。
8. **定数の置き場所:** `COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS` と `COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES` は、`client/src/domain/collab/collabRoomPolicy.ts` の `COLLAB_DOC_UPDATE_LIMIT`（Worker と同じ値に保つことを `collabRoomPolicy.sync.test.ts` で確かめている）の隣に置く。Worker の上限は room・ユーザーごとに、step2 の応答も含む全 sync メッセージを 1 秒 40 通まで数える。同じユーザーが 2 タブで入ると上限を分け合うので、各タブに step2 と終了時の flush の 2 通分を確保する。通常送信は各タブで最大 18 通なので、2 タブで合計 `2 × (18 + 2) = 40` 通に収まる。この関係をテストで確かめる。Worker の送信頻度・文書の上限は変えない。
9. **ROADMAP:** 「現在地」に #109 の完了を 1 行で記録する。前半（差分の書き込み）は #120 で済んでいたこと、今回は送信を束ねたこと（間隔と大きさの上限は値を写さず定数名 `COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS`・`COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES` で書く）、実ブラウザ・Worker の実デプロイでの確認は未実施であることを書く。

## 決めたこと

- **束ねる場所:** `pushLocalDocument` の手前（React のスナップショット）ではなく、`Y.Doc` の update を送る直前にした（要件 1 の理由）。カードの改善案「ドラッグ中の push は rAF か 50ms 程度で束ね、pointerup で確定する」は、送信を 56ms で束ねることで満たす。pointerup での確定は、タイマーの満了（最大 56ms 後）で最後の状態が送られるため、専用の処理は足さない。
- **rAF ではなく時間の間隔:** 送信回数の上限を Worker の上限（1 秒あたりの件数）と直接比べられるよう、時間の間隔（56ms）にした。タブが裏に回って rAF が止まっても送信は止まらない。
- **#109 の時点では、手元の `Y.Doc` への書き込みの回数は減らさなかった。** pointermove ごとの `JSON.parse` と差分の書き込みは、関連カード #112「編集のたびに文書全体を JSON へシリアライズするのを保存・確定時だけにする」の範囲とした。**#112 完了後、pointermove ごとの文書 JSON 化は残らない。** 共同編集の文書 push は履歴の確定（`onContentCommitted`）と開始時の 1 回だけで、ドラッグ中の途中座標は相手に流れない。
- **受信側の投影の回数:** 受信側は届いた update ごとに投影するので、送信が 20 通/秒以下になれば投影も 20 回/秒以下になる。受信側の投影を差分にすることは対象外。

- **反映した知見:** L-108（破棄後のタイマー・ID）、L-060（省略可能な引数の既定値の配線漏れ）、L-295・L-355（上限の数え方と数値の写し）、L-883・L-1332・L-861（未送信の編集を捨てる経路）、L-399（上限の無い遅延。間隔で区切るので通知が続いても必ず送る）、L-625・L-628（先行する編集を捨てない）。

## 対象外

- 手元の `Y.Doc` への書き込みを時間で束ねること。pointermove ごとの `JSON.parse` は #112 でやめ、履歴確定と開始時だけ文書 JSON を作って push する（#112 完了後は残らない）。
- collab-worker の上限の値の変更（#100・#120 の範囲）。
- update の実サイズと、Worker で捨てられたあとに pending になる挙動の実測（カードの「未確認の点」。今回も実ブラウザ・実 Worker では測らない）。
- 受信側の投影の差分化。

## テスト

- `client/src/services/collab/__tests__/collabUpdateSendBatcher.test.ts`（新規）: 部品の単体テスト（要件 6 の契約のとおり。最初の 1 通はすぐ送る、間隔内は積んで 1 通にまとめる、タイマーは 1 本、満了時の掛け直し、時計の巻き戻り、大きさの上限、`flush`・`dispose` の後の挙動）。
- `client/src/services/collab/__tests__/collabDocumentSession.test.ts`（既存に追加）: 要件 7 の session のテスト。hook のテスト（`onLeaveCollab` の flush の順序、`onEndCollab` の HTTP への update の配線）と、`collabRoomPolicy` の定数の関係のテストも足す。既存のテストは、送信が束ねられても通るよう、必要なら偽の scheduler で flush してから確かめる形に直す（期待値は変えない）。直す候補: `collabDocumentSession.test.ts` の `send` の呼び出し回数を確かめるテスト（74・82 行目付近）、`client/src/hooks/__tests__/useMapEditorCollab.test.tsx`（`jest.useFakeTimers()` と `send` の spy を使う）、`MapEditorCollabYjsPush.test.tsx`・`MapEditorCollabPaletteMutating.test.tsx`（束ねたあとの送信・投影に依存しないか確かめ、依存していれば直す）。
- `client/` で `npm run verify`。


## 所有者の終了時に最後の編集を保存する

終了操作を受けた時点で所有者の Y.Doc を Yjs update として符号化し、`POST /api/collab/sessions/:id/end-with-update` のバイナリ本文として渡す。Yjs の削除情報も含めるため、状態ベクトルだけは送らない。通常編集は引き続き差分を WebSocket で送る。

Next.js は本文サイズを実読取で制限し、既存の所有者認可の後に管理 API へ渡す。Durable Object は既存の更新受け入れ判定で検証し、同じ処理内で room の Y.Doc に適用してから export する。WebSocket が遅れても終了開始時点の編集が成果物に含まれる。既着の更新は Yjs が冪等に処理し、参加者の更新も統合状態に残る。本文が Worker のバイト上限や文書の受け入れ条件を超えた場合、適用または export に失敗した場合は終了を確定せず、利用者は再試行できる。旧クライアントの本文なし `/end` は従来の GET export を使う。更新付きの終了は、旧版 Next.js や Worker が専用ルートを提供しない場合も、本文なしの経路に切り替えず失敗する。Worker の新しい管理 API を先にデプロイする。

退出は最終成果物を確定しないので既存の flush を使う。この保存手順が対象とする編集は、所有者が終了操作を開始した時点まで。

別タブから終了要求が重なる場合は、各要求が別の R2 キーへ書き込み、D1 が active から ended への条件付き更新を 1 件だけ受け付ける。競合で負けた要求は失敗を表示し、終了に成功した要求の成果物は保持される。退避も、成果物が確定済みなら D1 の参照を変更しない。
