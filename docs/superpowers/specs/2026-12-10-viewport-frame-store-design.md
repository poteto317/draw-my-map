# viewport frame を外部ストアで渡し、awareness の送信を間引く（設計）

- かんばん: #111「パフォーマンス[中] viewport frame を MapEditor の state に上げず、awareness の送信を間引く」
- 作成日: 2026-12-10

## 背景と現状

カード #111 の現状認識を、コードで確かめた。

- `client/src/components/map/useViewportFrameNotification.ts` は、viewport か画面サイズが変わるたびに（値のキーが前回と違うときだけ）callback を呼ぶ。`MapStage` が `useViewportFrameNotification(viewport, screenSize, onViewportFrameChange)` で呼び、`MapEditor` が `handleViewportFrameChange` で `setViewportFrame(frame)` する。パン中は 1 フレームごとに新しい frame が来るため、約 3,000 行の `MapEditor` 本体が毎フレーム評価される。
- `MapEditor` 内の `viewportFrame` の使い道は次の 5 つ。
  1. `getCollabAwarenessSelection`（`resolveCollabAwarenessSelection` の入力。viewport 未準備なら `null`）。
  2. `awarenessRevision`（選択 ID と viewport の各値を連結した文字列）。変わるたびに `useMapEditorCollab` の effect が、rAF 1 回ぶんだけ束ねて `publishLocalAwareness` を呼ぶ。
  3. 発表（プレゼンテーション）開始待ちの effect（`viewMode`・`viewportFrame`・`presentationPlayback` が依存）。実際に要るのは「最初の frame が届いたか」だけ。
  4. `PresenceLayer` の `viewport` prop（`viewportFrame?.viewport ?? INITIAL_VIEWPORT`）。
  5. `Minimap` の `viewport`・`screenSize` prop（`viewportFrame !== null` のときだけ描画）。
- 共同編集中は、`publishLocalAwareness` が `document.setLocalAwareness` を呼ぶ。`collabDocumentSession` の `onAwarenessUpdate` が `awareness` の `update` を受けて、そのたびに `options.send` で即座に送る。つまりパン中は rAF ごと（最大 60 通/秒）に awareness を送る。さらに `publishLocalAwareness` は `refreshAwarenessUi` も呼び、`setParticipants`・`setRemoteSelections`・`setRemoteViewports` で `MapEditor` を再レンダーする。
- Worker（`collab-worker/src/CollabRoom.ts`）は awareness を、`createSlidingWindowLimiter(COLLAB_AWARENESS_UPDATE_LIMIT)`（20 通/秒、`collab-worker/src/constants.ts`）で、`${userId}:aw` をキーに数える。超えた分は黙って捨てる（close しない）。キーがユーザー単位なので、同じユーザーの複数タブは上限を分け合う。60 通/秒で送ると約 2/3 が捨てられ、操作の最後の値が捨てられると、他の参加者には古い表示位置が残る。
- viewport 自体の state は `MapStage` 内の `useMapViewport`（`viewport`・`setViewport`）が持つ。パン中は `MapStage` が毎フレーム再レンダーされる。これはカードの対象外とする（下の「対象外」）。

## 要件

1. **viewport frame を外部ストアに置き、`MapEditor` の state にしない。** `MapEditor` は `viewportFrame` の state・`handleViewportFrameChange` を持たない。frame の購読は、必要な子コンポーネントとフックが、ストアを直接購読して行う。
2. **ストアの公開面（`client/src/components/map/viewportFrameStore.ts`、新規）:**
   - `type ViewportFrameStore = { getSnapshot(): ViewportFrame | null; subscribe(listener: () => void): () => void; publish(frame: ViewportFrame): void; clear(): void }`。
   - `createViewportFrameStore(): ViewportFrameStore`。初期値は `null`（画面サイズが未確定のあいだ。`{0,0}` や初期 viewport を捏造しない。L-002）。
   - `getSnapshot` は、`publish` の間は同じ参照を返す（`useSyncExternalStore` の要件）。`publish` は渡された frame をそのまま保持する（コピーしない。呼び出し元は以後その frame を変更しない）。`useViewportFrameNotification` が値のキーで重複を除いているので、`publish` の呼び出しは実際の変化だけになる。ストア側でも、`offsetX`・`offsetY`・`scale`・`screen.width`・`screen.height` がすべて等しければ、リスナーを呼ばず、保持する参照も変えない。
   - `subscribe` は、リスナーを `Set` に登録し、解除関数を返す。解除関数は何度呼んでも安全。通知の途中でリスナーの登録・解除があっても、通知は開始時点のリスナーの写しに対して行う。リスナーが例外を投げても、残りのリスナーへの通知は続ける。
   - 購読用のフック（同じファイル）: `useViewportFrame(store): ViewportFrame | null`（`useSyncExternalStore(store.subscribe, store.getSnapshot, () => null)`）と、`useHasViewportFrame(store): boolean`（`getSnapshot` が非 `null` かどうかの boolean を返す。値が変わるのは最初の frame のときだけで、以後の frame では再レンダーされない）。
3. **ストアの所有と寿命:** `MapEditor` が `useState(() => createViewportFrameStore())` の 1 つ目の値として、マウントから破棄まで 1 つだけ持つ（参照は変わらない）。`MapEditor` の再レンダーでストアが作り直されない。レンダー中にストアへ書き込まない（L-467）。ストアへの書き込みは、既存の `useViewportFrameNotification` の effect からだけ行う。`MapStage` には、これまでの `onViewportFrameChange` の prop に `viewportFrameStore.publish` を渡す。`MapStage` と `useViewportFrameNotification` の契約（callback の prop）は変えない。
   - **`clear()` を契約に加えた（実装時の決定）。** `clear()` は保持する frame を `null` に戻し、すでに `null` ならリスナーを呼ばない。`MapEditor` は `viewMode !== "map"` のとき effect で `viewportFrameStore.clear()` を呼ぶ（`MapStage` のアンマウントで古い frame を捨てる）。理由: 同じ値の `publish` は参照を変えず通知もしないので、アウトライン表示から地図へ戻ったときに、最後の frame が残ったままだと、再マウントされた `MapStage` が同じ値を `publish` しても `useHasViewportFrame` は `true` のままで、発表の開始待ちの effect が再通知されない。以前の state 版は、`MapStage` の再マウントで毎回新しいオブジェクトを `setViewportFrame` していたため、この問題が起きなかった。`clear()` で `null` に戻すことで、地図へ戻った最初の frame が `false → true` の通知になる。
   - **挙動の変更:** アウトライン表示のあいだ、awareness の viewport は古い値のままではなく `null`（frame が無い扱いで、従来どおり `resolveCollabAwarenessSelection` が `null` を返す）になる。以前の state 版はアウトライン表示中も最後の frame を保持していた。
4. **購読するコンポーネントとフック（これ以外は購読しない）:**
   - `Minimap`: `MapEditor` が直接 `viewport`・`screenSize` を渡すのをやめ、薄い接続コンポーネント（`client/src/components/map/ViewportFrameMinimap.tsx`、新規。`useViewportFrame` を呼び、`null` のときは何も描画せず、非 `null` のとき `Minimap` に `viewport`・`screenSize` を渡す）にする。`Minimap` 自体の props は変えず、既存の `Minimap.test.tsx` はそのまま通す。表示の条件（`viewMode === "map" && uiPrefs.showMinimap`）は `MapEditor` 側に残す。
   - `PresenceLayer`: `viewport` prop をやめ、`viewportFrameStore` prop を受け取り、内部で `useViewportFrame` を呼ぶ（`null` のときは `INITIAL_VIEWPORT`）。パン中、`PresenceLayer` だけが再レンダーされる。props は必須にして、省略可能にしない（L-060）。
   - 発表の開始待ちの effect: `viewportFrame` の代わりに `useHasViewportFrame(viewportFrameStore)` の値を依存にする。`MapEditor` が再レンダーされるのは `false → true` の 1 回だけ。
   - `useMapEditorCollab`（awareness の送信）: 後述の要件 5。state を介さず、ストアを直接購読する。
5. **awareness の入力の渡し方:**
   - `getCollabAwarenessSelection` は、`viewportFrameStore.getSnapshot()` を読む（依存は `selectedNodeIds` と `viewportFrameStore` だけ。`viewportFrame` の state は無い）。frame が `null` なら従来どおり `resolveCollabAwarenessSelection` が `null` を返し、publish しない。
   - `awarenessRevision` から viewport の値を外し、選択 ID だけ（`selectedNodeIds.join(",")`）にする。
   - `useMapEditorCollab` に、必須のオプション `viewportFrameStore: Pick<ViewportFrameStore, "subscribe">` を足す。hook は active 中、このストアを購読し、変化を「awareness の送信要求」として間引き部品へ渡す。必須にして、既存のテストが省略しても通る形にしない（L-060。配線漏れを検出するため。既存の hook のテストは、空のストアを渡す形に直す）。
6. **awareness の送信の間引き（`client/src/services/collab/collabAwarenessPublishThrottle.ts`、新規。`collabUpdateSendBatcher.ts` と同じ作り）:**
   - `createCollabAwarenessPublishThrottle({ publish, scheduler?, intervalMs? }): { request(): void; flush(): void; dispose(): void }`。`scheduler` は `CollabSendScheduler`（`collabUpdateSendBatcher.ts` の型と `defaultCollabSendScheduler` を再利用。呼び出し時にグローバルを参照するので、fake timers も効く）、`intervalMs` の既定は `COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS`。
   - `request()` の挙動（リーディング + トレーリング）:
     - 前回の送信から `intervalMs` 以上たっている（または一度も送っていない。初期値は `-Infinity`。時計の巻き戻りも経過済みとみなす）ときは、その場で `publish()` を呼び、前回の送信の時刻を更新する（最初の変化を遅らせない）。
     - そうでないときは、トレーリング用のタイマーを、まだ無ければ 1 本だけ、前回の送信から `intervalMs` たつ時点に掛ける。すでに掛かっていれば何もしない（通知のたびに張り直さない。通知が続いても、最後の送信から `intervalMs` を超えて待たせない。L-399）。
     - タイマーの満了時に、時計の違いでまだ `intervalMs` たっていなければ、残りの時間で掛け直す（`collabUpdateSendBatcher.ts` と同じ）。たっていれば `publish()` を呼ぶ。
   - **送る値は要求の時点ではなく、送る時点で読む。** `publish` は、`useMapEditorCollab` の `publishLocalAwareness(document)` で、`getAwarenessSelectionRef.current()` を呼び出し時に読む。間引かれた要求の値は捨てられるが、トレーリングの `publish` が最新の値を読むので、操作の最後の値が必ず送られる。
   - `flush()`: タイマーが掛かっていれば、消してから `publish()` を呼び、前回の送信の時刻を更新する。掛かっていなければ何もしない。
   - `dispose()`: タイマーを消す。以後の `request`・`flush` は何もしない。
7. **定数（`client/src/domain/collab/collabRoomPolicy.ts`、`COLLAB_AWARENESS_UPDATE_LIMIT` の隣）:** `COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS = 125`（8 通/秒）。値の根拠:
   - Worker の上限は、ユーザー単位（`${userId}:aw`）で、半開区間 `[t, t + 1000)` に 20 通まで。1 タブの通常送信は、どの 1 秒でも `Math.ceil(1000 / 125) = 8` 通以下。
   - 同じユーザーが 2 タブで入ると上限を分け合う。2 タブの通常送信は `2 × 8 = 16` 通。残りの 4 通を、各タブの「active になった直後の初回 `request()` による送信 1 通」と「`flush` による即時送信 1 通」の 2 通ずつにあてる（`2 × (8 + 2) = 20`）。
   - 上限のキーはユーザー単位の `${userId}:aw` である（`collab-worker/src/CollabRoom.ts:391`、`rateLimit.ts:14-15`）。y-protocols の Awareness が約 15 秒ごとに行う定期更新と、削除の通知も同じ枠を使う。これらは上の 2 タブの余白の見積もりに含めていない。3 タブ以上と合わせて、保証の対象外とする。
   - カードの「100ms 程度」では 1 タブ 10 通で、2 タブの通常送信が 20 通になり、余白が残らない。125ms は、100ms に近く、2 タブの余白を確保できる最小の整数ミリ秒の間隔として選ぶ。3 タブ以上は、doc の更新の束ね（`COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS`）と同じく、保証の対象外とする。
   - `collabRoomPolicy.sync.test.ts` の隣のテストで、`Math.ceil(COLLAB_AWARENESS_UPDATE_LIMIT.windowMs / COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS) * 2 + 2 * 2 <= COLLAB_AWARENESS_UPDATE_LIMIT.limit` を確かめる（数値の写しではなく、定数どうしの関係を固定する）。Worker の上限を変えたら、このテストが落ちる。
8. **`useMapEditorCollab` の配線:**
   - 現在の「`awarenessRevision` が変わるたび rAF 1 回」の effect をやめ、新しい hook `useCollabAwarenessThrottle`（`client/src/hooks/useCollabAwarenessThrottle.ts`。実装中の refactor-srp で `useMapEditorCollab` から切り出した）に、間引き部品の寿命・ストアの購読・選択の変化の要求を持たせる。hook は `{ active, resolvePublish, awarenessRevision, viewportFrameStore }` を受け取り、`{ flush }` を返す。いずれも `active`（`collabSession.status === "active"`）のときだけ動く。
     1. **部品の寿命。** `active` の間だけ、`resolvePublish()` が返す送信関数で間引き部品を作る（依存は `active` と `resolvePublish`）。送信できる文書が無く `null` が返るときは部品を作らない。部品は hook 内の ref に入れ、cleanup で `dispose()` して ref を `null` に戻す（L-108・L-469。StrictMode の二重実行でも、毎回作って毎回 `dispose` する対称な形）。部品を作った直後に `request()` を 1 回呼ぶ。**active になった時点の初回の送信は、この `request()` に一本化する。** `plan.enterActive` で呼んでいる `publishLocalAwareness(document)` の直接呼び出し（`useMapEditorCollab.ts:332`）は削除する（二重に送らない）。`planCollabConnectionTransition` の `enterActive` は、投影などほかの用途に残るので、plan の戻り値と `planCollabConnectionTransition.test.ts` は変えない。更新が要るのは、active への遷移で `setLocalAwareness` が呼ばれることを期待している `client/src/hooks/__tests__/useMapEditorCollab.test.tsx`（grep で確認した。`setLocalAwareness` を参照する既存テストは、ほかに `collabDocumentSession.test.ts` だが、こちらは session 単体で、影響しない）。`MapEditorCollab*.test.tsx` は `setLocalAwareness` を参照しないが、awareness 経由の表示に依存していないか、実行して確認する。期待値は「active 直後に 1 回」（間引き部品の初回 `request()` 経由）に直す。
     - `useMapEditorCollab` は `resolvePublish`（`publishLocalAwareness` を `runtimeRef.current?.document` に束ねた関数。`null` なら送れない）を渡す。**不変条件:** `resolvePublish` は active 化の effect で一度だけ呼ばれ、`null` を返しても再試行しない。そのため、`useMapEditorCollab` は `runtimeRef.current` を、`status` を `active` にする前に代入する（順序を崩すと送信が止まる）。
     2. **変化の要求。** ストアの購読は、`viewportFrameStore.subscribe(() => throttleRef.current?.request())` を登録し、cleanup で解除する（依存は `active` と `viewportFrameStore`）。選択の変化（`awarenessRevision`）は、別の effect が前回値の ref と比べて変わったときだけ `request()` を呼ぶ。**前回値の ref は、部品を作る時点で同期して更新する**（作成時の `awarenessRevision` を書く）。これにより、active 化と revision の変更が同じコミットで起きても、effect の宣言順に依存せず、初回の `request()` が二重にならない。
   - 部品の `publish` が `refreshAwarenessUi` も呼ぶ点は変えない。送信の頻度が 8 回/秒以下になるので、共同編集中に `MapEditor` が再レンダーされる回数も、パン中は 8 回/秒以下になる（要件 1 の「再レンダーされない」の完了条件は、共同編集を使わないパンで確かめる。共同編集中の局所の再レンダーは、下の「対象外」で述べる）。
   - **tearing:** 間引き部品の `publish` はタイマーの満了時（送信時）に `getSnapshot()` を読むので、レンダー中の読み取りと外部ストアの更新のずれ（tearing）は問題にならない。
  - **操作の終わりの確実な送信:** トレーリングのタイマーが、最後の frame の後、最長 `COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS` で必ず `publish` を呼ぶ。「操作の終わり」を検出する専用のイベント（pointerup など）は足さない。ホイールのズームや、慣性のパンのように終わりの合図が無い操作も、同じ仕組みで最後の値が送られる。
   - **`flush` を呼ぶ場所:** `flush()`（即時送信）は、状態が `active` のまま、送信待ちの値を確実に出したい場面だけで使う。具体的には、`pagehide` のハンドラ（既存の `flushPendingUpdates` と同じ場所）で、hook が返す `flush`（`useMapEditorCollab` は `flushAwareness` として受ける）を呼ぶ。バックグラウンドへ回る場合（bfcache への保存など）に、最後の表示位置を残すため。**退出（`onLeaveCollab`）・終了（`onEndCollab`）・アンマウントでは `flush` しない。** これらは接続が閉じられ、他の参加者の画面から、この参加者の枠と選択が（awareness の削除として）消えるので、最後の表示位置を送る意味が無い。この経路では、hook の effect の cleanup の `dispose()` が、掛かっているタイマーを消す（破棄の後にタイマーが動いて、破棄済みの `document` へ送らない。L-108）。
   - **再接続:** `status` が `active` 以外になると、effect の cleanup で間引きの部品を `dispose()` する。再び `active` になったときに作り直す部品の初回 `request()` が、最新の値を送る。`active` でない間はタイマーが残らないので、「再接続中にタイマーが満了して捨てられる」状況は起きない。
9. **アーキテクチャ文書:** `docs/architecture/overview.md` の「リアルタイム共同編集」節のクライアントの項（`services/collab/`・`hooks/useMapEditorCollab`）に、viewport frame の外部ストア（`MapEditor` の state に上げず、必要な子が直接購読する）と、awareness の間引き（`COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS`。リーディング + トレーリング）を 1〜2 文で追記する。値は写さず定数名で書く。
10. **ROADMAP:** 「現在地」に #111 の完了を 1 行で記録する（ストアへ移したこと、awareness を `COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS` で間引いたこと。値は写さず定数名で書く。再レンダーコストの実測と、実ブラウザ・実 Worker での確認は未実施であること）。

## 決めたこと

- **外部ストア（`useSyncExternalStore`）を、自作の最小のストアで実現する。** 新しい依存（zustand など）は足さない。リポジトリには `useSyncExternalStore` の既存の使用が無いため、API は要件 2 の 3 つの関数に絞る。
- **`useViewportFrameNotification` と `MapStage` の契約は変えない。** ストアへの書き込みは、既存の callback の経路（`onViewportFrameChange`）に `store.publish` を渡すだけにする。変更の範囲が `MapStage` へ広がらず、`useViewportFrameNotification.test.tsx` も変えずに済む。
- **ストアは `MapEditor` が所有し、props で渡す。** モジュールのシングルトンやコンテキストにしない。マップを同時に 2 つ開くことは無いが、テストごとに独立したストアを作れ、状態の持ち越しが無い。コンテキストは、購読する場所が 3 か所（`ViewportFrameMinimap`・`PresenceLayer`・hook）しか無く、props のバケツリレーも 1 段なので、増やさない。
- **`Minimap` は純粋なまま残し、接続コンポーネントを足す。** `Minimap` の props とテストを変えない。`PresenceLayer` は、`viewport` 以外の props と合わせて、描画のたびに `buildPresenceLayout` で計算するので、内部で購読する形にする（接続コンポーネントを挟んでも、同じ数の props を中継するだけになるため）。
- **初回の送信は部品の `request()` に一本化する。** `plan.enterActive` の `publishLocalAwareness` 直接呼び出しは削除し、接続直後の送信を 1 通にする。
- **間引きは「リーディング + トレーリング」の固定間隔にする。** 通知のたびにタイマーを張り直すデバウンスではなく、最初の変化はその場で送り、続く変化は 1 本のタイマーで、最後の送信から一定間隔後に送る。これで、通知が続いても最長 `COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS` で必ず送られ（L-399）、最後の値が（接続が `active` のまま、かつ Worker の上限内なら）必ず送られ、1 秒あたりの通数に上限がつく。
- **間隔は 125ms にした（カードの「100ms 程度」から少し延ばした）。** 理由は要件 7 のとおり。2 タブの余白を確保する最小の整数ミリ秒の間隔。
- **rAF ではなく時間の間隔で束ねる。** 送信の回数を Worker の上限と直接比べるため。rAF は、画面のリフレッシュレートに依存し（120Hz で 120 回/秒）、背景のタブでは止まる。
- **間引き部品を doc の update の束ね（`collabUpdateSendBatcher`）と別にする。** awareness は「最新の値だけ送れば足りる」ので、まとめる処理（`mergeUpdates`）が要らない。送る値は、送る時点で `getAwarenessSelection` から読む。`CollabSendScheduler`・`defaultCollabSendScheduler`・`createFakeCollabSendScheduler`・`maxSendsInWindow` は、そのまま再利用する。
- **awareness を束ねる場所は、`useMapEditorCollab` の `publishLocalAwareness` の手前にする。** `collabDocumentSession.onAwarenessUpdate` の送信を束ねる案もあるが、`setLocalAwareness` ごとに `refreshAwarenessUi`（`MapEditor` の再レンダー）も走るため、送信より手前（呼び出しそのもの）を間引くほうが、再レンダーも減る。`collabDocumentSession` の契約は変えない。
- **viewport 自体の state の扱い:** `MapStage` 内の `useMapViewport` の state によるパン中の `MapStage` の再レンダー（毎フレーム）は、**このカードの範囲外**とする。カードが対象にしているのは「`MapEditor` 本体が 60 回/秒評価される」ことで、`viewport` は `MapStage` 内の描画（Pixi のシーン更新）に必要な値だからである。`MapStage` 内の描画の軽量化は、別カード（#110「Pixi シーンの差分更新」）で扱う。
- **ズームの扱い:** `MapEditor` には、`viewportScale` の state（`onViewportScaleChange={setViewportScale}`）も残る。パンでは `scale` が変わらないので再レンダーされないが、ホイールやピンチのズームでは `scale` が変わるたびに `MapEditor` が再レンダーされる。`viewportScale` は `useMapResolutionFilter`（`resolutionFilter`）と `MapViewportZoomControls` が使い、`MapEditor` 本体の計算に入っているため、ストアへ移すと範囲が広がる。**このカードでは、パンだけを対象にし、ズームは対象外とする。** 必要なら別カードにする。
- **再レンダーコストは計測しない。** カードの「未確認」のとおり、再レンダーの実コスト（ms）は計測しない。完了条件は、「パン中に `MapEditor` が再レンダーされない」ことを、回数で確かめる。

- **反映した知見:** L-002（viewport 未準備を `{0,0}` に倒さない）、L-060（省略可能な props・引数で配線漏れを隠さない）、L-108（破棄後のタイマー）、L-399（上限の無い遅延を作らない）、L-467（レンダー中の副作用の禁止）、L-469（StrictMode で対称な購読の登録と解除）、L-521（ref の更新をレンダー中に行わない。`useCollabAwarenessThrottle` の部品の ref と前回 revision の ref は、effect の中でだけ更新する）、L-295・L-355（上限の数え方と、数値の写しを避けて定数どうしの関係をテストにする）、L-861・L-1332（トレーリングで送る最後の値を、破棄・切り替えの経路で捨てない／捨てる場合を明示する）。

## 対象外

- `MapStage` 内の `useMapViewport` の state によるパン中の `MapStage` の再レンダーと、Pixi の描画の軽量化（#110）。
- ズーム（`viewportScale`）の `MapEditor` への影響。
- 共同編集中の、`publishLocalAwareness` が呼ぶ `refreshAwarenessUi` による `MapEditor` の再レンダー（参加者・他者の選択と表示位置の Map を新しく作り直している）。間引きで 8 回/秒以下に減るが、ゼロにはならない。ローカルの awareness の更新だけでは、他者の Map は変わらないため、スキップできる余地はあるが、`readParticipants` に自分が含まれる可能性があり、別の判断が要る。
- collab-worker の上限の値の変更、`collabDocumentSession` の awareness の送信の契約の変更。
- 他の参加者の awareness の受信側の間引き。
- 再レンダーコスト（ms）の計測、実ブラウザ・実 Worker での確認。

## テスト

どれも Jest（jsdom）。時計とタイマーは、`createFakeCollabSendScheduler` と注入で扱い、Jest の fake timers は、既定の scheduler の配線を確かめる 1 件でだけ使う。

- `client/src/components/map/__tests__/viewportFrameStore.test.tsx`（新規。フックの描画テストを含むため `.tsx`）: 初期値は `null`。`publish` のあと `getSnapshot` が同じ参照を返す（2 回呼んで `toBe`）。値が同じ `publish` は、リスナーを呼ばず、参照も変えない。`subscribe` の解除関数が冪等で、解除後は通知されない。通知中の登録・解除、リスナーの例外が、他のリスナーを止めない。`useViewportFrame`・`useHasViewportFrame` が、`publish` の後に再レンダーされ、`useHasViewportFrame` は 2 回目以降の `publish` で再レンダーされない（描画回数を数えるコンポーネントで）。
- `client/src/components/map/__tests__/ViewportFrameMinimap.test.tsx`（新規）: `null` のあいだは何も描画せず、`publish` の後に `Minimap` が描画され、さらに `publish` すると矩形が更新される。
- `client/src/components/map/__tests__/PresenceLayer.test.tsx`（既存を直す）: `viewport` prop の代わりに `viewportFrameStore` を渡す形にし、`publish` で枠の位置が変わることを確かめる。
- `client/src/services/collab/__tests__/collabAwarenessPublishThrottle.test.ts`（新規）、偽の scheduler で:
  - 最初の `request()` は、その場で `publish` を呼ぶ（リーディング）。
  - 間隔内の `request()` は `publish` を呼ばず、タイマーは 1 本だけ掛かる。間隔がたつと 1 回だけ `publish` を呼ぶ（トレーリング）。
  - **回数の上限:** 偽の時計で、16ms ごとに 3 秒間 `request()` を続けたとき、`maxSendsInWindow(publishTimes, 1000)` が `Math.ceil(COLLAB_AWARENESS_UPDATE_LIMIT.windowMs / COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS)`（8）以下で、`COLLAB_AWARENESS_UPDATE_LIMIT.limit` 以下であること。
  - **最後の値:** `publish` が呼び出し時に読む値の変数を、`request()` のたびに更新しておき、最後の `request()` の後に時計を進めると、最後に更新した値で `publish` が呼ばれること（間引かれた途中の値は捨てられ、最後の値は、接続が `active` のまま、かつ Worker の上限内なら必ず送られる）。
  - 満了時にまだ間隔がたっていなければ、掛け直す（`fireNextTimerEarly`）。時計が巻き戻ったときは経過済みとして扱う。
  - `flush()`: 掛かっているタイマーを消して、すぐ `publish` を呼ぶ。掛かっていないときは何もしない。
  - `dispose()`: タイマーを消す。以後の `request`・`flush` と、`dispose` 前に掛けたタイマーの満了で、`publish` が呼ばれない。
  - `flush()` のあと、同じ間隔の区間で追加の送信が無いこと（`flush` でタイマーが消えているので、時計を進めても `publish` が増えない。`maxSendsInWindow` で上限内も確かめる）。
  - 既定の scheduler で作った部品が、Jest の fake timers の下で、実際に間引くこと（1 件。配線漏れの検出）。
- `client/src/hooks/__tests__/useMapEditorCollab.test.tsx`（既存に追加）: 偽のストアと偽の scheduler（`useMapEditorCollab` に scheduler を注入するオプション `awarenessScheduler?` は足さず、既定の scheduler を Jest の fake timers で進める）で、
  - active 中、ストアの `publish` を 60Hz 相当で 1 秒続けたとき、`document.setLocalAwareness` の呼び出し（awareness の送信の代理）が 8 回以下で、最後の `publish` の値が、最後の呼び出しの `viewportCenter` に反映されていること。
  - active になった直後に `setLocalAwareness` が 1 回だけ呼ばれること（`enterActive` の直接呼び出しを消したので、二重送信が無い）。
  - 選択の変化（`awarenessRevision`）も、同じ間引きを通ること。
  - `active` を離れて再び `active` になると、部品が作り直され、初回の `request()` で最新の値が 1 回送られること。
  - `viewportFrameStore` を渡さない呼び出しが、型で拒否されること（必須。`@ts-expect-error` で固定）。
  - active でないとき（`idle`・`error`）は購読せず、`pagehide` で `flush` が呼ばれても何も送らないこと。
  - アンマウント後、掛かっていたタイマーが満了しても `setLocalAwareness` が呼ばれず、ストアのリスナーが解除されていること（L-108）。StrictMode 相当の「マウント → アンマウント → マウント」でも、購読が 1 つだけ残ること（L-469）。
  - `onLeaveCollab`・`onEndCollab` が `awareness` の `flush` を呼ばないこと（要件 8 の決定の固定）。`pagehide` では呼ぶこと。
- `client/src/domain/collab/__tests__/collabRoomPolicy.sync.test.ts`（既存に追加）: 要件 7 の定数どうしの関係。
- `client/src/components/map/__tests__/MapEditor.test.tsx`（既存に追加）— **完了条件「パン中に `MapEditor` が再レンダーされない」:** `MapEditor` 自身の再レンダーは、`MapEditor` が直接描画していて `memo` されていない子（`MapViewportZoomControls` を、描画回数を数える薄いラッパーにモックして使う）の描画回数を代理にする。`MapStage` の試験用の runtime から、viewport を何度か変えて frame を `publish` する（`MapStage` が内部で `useViewportFrameNotification` を通じてストアへ書く経路を使う）。パンの前後で、ラッパーの描画回数が増えないこと。同じテストで、`Minimap` の矩形（`minimap-viewport-rect`）の位置はパンに追従して変わること（購読する子は更新される）を確かめる。
- 既存のテストのうち、`MapEditor.test.tsx` のミニマップのテスト（ズームでの矩形の追従）、`MapEditorCollab*.test.tsx`、`MapEditorPresentation.test.tsx` は、期待値を変えずに通ることを確認する。
- `client/` で `npm run verify`。
