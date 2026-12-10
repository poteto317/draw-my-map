# 文書 JSON のシリアライズを保存・確定時だけにする（設計）

- かんばん: #112「パフォーマンス[中] 編集のたびに文書全体を JSON へシリアライズするのを保存・確定時だけにする」
- 作成日: 2026-12-11

## 背景と現状

カード #112 の現状認識を、コードで確かめた。

- `useMapPersistence`（`client/src/hooks/useMapPersistence.ts:113-116`）は `nodes` / レイアウト関連が変わるたびに `useMemo` で `serializeMapDocument(createMapDocument(...))` を呼ぶ。ドラッグの `preview` でも `present.nodes` が毎フレーム更新されるため、全文 JSON（イラストの data URL を含みうる）が毎フレーム作られる。
- ローカル保存のデバウンス（`useMapStorageAutoSave.ts` の 300ms）は **既に出来た文字列** の書き込みだけを遅らせる。シリアライズ自体は間引かれない。
- dirty（`hasPendingEdits`）は `currentSnapshot !== confirmedSnapshot` の全文文字列比較（同ファイル 196-197 行付近）。
- `MapEditor` の `scopedJsonSnapshot`（`MapEditor.tsx:704-723`）も `exportDocumentNodes` 経由で `nodes` 変化のたびに全文シリアライズする（書き出していなくても走る）。
- 共同編集 active 時、`persistence.currentSnapshot` 変化の effect（`MapEditor.tsx:1139-1146`）がすぐ `pushLocalDocumentJson` する。送信の WebSocket 束ねは 56ms だが、JSON 化と Y.Doc への投影は同期のまま。**文書全体の Y.Doc 差分送信への置き換えは関連カードの範囲**であり、本カードでは扱わない。
- 既存の `documentRevision`（`useNodes`）は折りたたみ・通知のスコープ用で、並べ替え・挿入など多くの編集では意図的に上がらない。dirty の正本には使えない。

## 決めたこと（ユーザー確認・推奨採用）

1. **シリアライズのタイミング（A）:** 履歴の確定（グループの `finish`、グループ外の `commit` / undo / redo）と、autosave デバウンス発火・明示保存・書き出し・共有／共同編集の開始・競合の別名保存のときだけ。ドラッグ中の `preview` では作らない。
2. **共同編集（A）:** 文書 push は履歴確定・開始に揃え、autosave／書き出しとは分ける（要件 4）。ドラッグ中は相手に途中座標が流れない。差分送信は関連カードへ残す。
3. **`scopedJsonSnapshot`（A）:** 同じ PR で遅延化（書き出し要求時だけ作る）。
4. **dirty（A）:** 文字列比較をやめ、**編集内容用の revision** で判定する（既存の `documentRevision` とは別）。

## 要件

1. **編集内容 revision（名前は実装で `contentRevision` とする。既存 `documentRevision` と混同しない）**
   - `present`（マップ文書の編集状態）が変わったときにだけ増やす。`preview` / `commit` / undo / redo / `reset`（置換）を含む。単調増加（減らさない）。
   - **dirty / 保存状態の正本:** 文字列比較（`currentSnapshot === confirmedSnapshot` 等）をやめる。次をすべて revision で決める。
     - `hasPendingEdits`（復元待ちを除く）: `confirmedContentRevision !== contentRevision`
     - `deriveMapSaveStatus` の `saved` / `pending` / `beforeSave` / `restoreFailed`: 入力を snapshot 文字列から `contentRevision`・`confirmedContentRevision`・`initialPersistedContentRevision`（および既存の `forced` 世代・失敗フラグ）へ切り替える。実装で型を変え、呼び出し側を直す。
     - 競合モニタの `getHasPendingEdits`: 同上の revision 比較。
   - **内容が保存時と同じに戻っても（undo 等）、番号が進めば pending のまま。** 次の保存成功まで `saved` に戻さない。隠れた全文シリアライズで同値判定しない（本カードの目的と矛盾するため）。これは文字列一致時代からの意図した挙動変更であり、テストと PR 本文に書く。
   - **`confirmedContentRevision` を合わせるタイミング（置換との順）:**
     - ローカル保存成功: **書き込みに使った世代**（発火時に読んだ `contentRevision` / その世代のスナップショット）だけを confirmed にする。書き込み開始後に増えた新しい revision は未保存のまま（L-861）。
     - 復元確定・`rebaseSnapshot`・外部リロード採用・共同編集の ended 適用: **採用した文書を履歴へ `reset` / `replaceMap` したあとの** `contentRevision` を confirmed にする。rebase を先に呼ぶ既存順がある場合は、置換後にもう一度 confirmed を合わせる（置換後の番号が残って pending にならないようにする）。
   - L-012: 離脱確認など「未保存の再確認」は、確認時点の `contentRevision` を記憶し、確定操作の直前に再度比べる（一瞬の真偽だけにしない）。
   - 置き場所: **履歴側**（`useMapHistory` / `mapHistory`）で `present` 更新のたびに増やし、永続化がそれを読んで dirty / デバウンス依存にする。二重に持たない。

2. **スナップショット文字列を毎編集の `useMemo` で作らない**
   - `useMapPersistence` の `currentSnapshot = useMemo(serialize...)` を廃止する。
   - 代わりに「要求されたときだけ」`serializeMapDocument(createMapDocument(...))` する関数（例: `getDocumentSnapshot(): string`）を公開する。呼び出し時点の `nodes` / レイアウトを読む（送る時点の値。L-399 系の「要求時ではなく送る時」）。
   - 直近に作った文字列を短時間キャッシュしてよいが、`contentRevision` が変わったら必ず無効化する。キャッシュは必須ではない。

3. **いつシリアライズするか（許可リスト）**
   - autosave: `contentRevision` 変化で 300ms デバウンスを張り、**発火時**に同じ保存先向けの最新 `getDocumentSnapshot()` → 既存の `writeBody`。L-1332: **デバウンスを予約したときに保存先（mapId / セッション）を控え、発火時に保存先が違えば書かない。** マップ切替やセッション進行の前に、控えた保存先へ flush する。発火時の「今の」保存先へ書き直さない（待っていた内容が別マップへ行かない）。同じ保存先にいるあいだだけ、発火時の最新 revision / スナップショットを書く。L-861: 成功時に confirmed にするのは書き込みに使った世代だけ。
   - 明示保存 / flush / 取り込み後の `requestSnapshotSave`
   - JSON 書き出し（全体）: クリック時に `getDocumentSnapshot()`
   - 選択範囲 JSON 書き出し: クリック時だけ scoped 用にシリアライズ（下記 5）
   - 共有の発行・公開、共同編集の開始: その操作の中で 1 回
   - 競合の別名保存: 既存どおり保存操作の中で 1 回
   - バックアップ登録（`registerBackupSnapshot`）: コールバックが呼ばれたときに作る（登録のたびに `useMemo` しない）
   - **履歴の確定（共同編集 push 用）:** 下記 4 の許可入口。スナップショットは **呼び出し時点の `getPresent()`**（または同等の最新 present）から作る。描画 props の `nodes` がまだ古くても、履歴の正本を読む。
   - **禁止:** pointermove 経由の `preview`、および「nodes が変わったから」という理由だけのレンダー中 `useMemo` シリアライズ。グループ中に autosave デバウンスが発火した場合のシリアライズは **許可**（決めたこと1・メモ途中反映のため。禁止は preview 経路と useMemo のみ）。

4. **共同編集の文書 push**
   - `currentSnapshot` 文字列の変化を依存にした毎編集 push（`MapEditor.tsx:1139-1146`）をやめる。
   - **push する（active 中、各 1 回 `getDocumentSnapshot()` → `pushLocalDocumentJson`）:**
     - 履歴グループの `lease.finish`（リサイズ等、`preview` のあと finish する経路を含む）
     - `beginGroup` が前グループを内部で `finishMapHistoryGroup` するとき
     - グループ外で `commitMapHistory` になる経路（グループ外 `preview` が内部 commit になる音声メモ等、通常の `commit`、undo、redo）
     - 共同編集の **開始**（初期 JSON）
   - **push しない:**
     - pointermove 等のグループ中 `preview`
     - `reset` / `replaceMap`（Yjs 投影・外部リロード適用を含む）。エコー抑止は文字列の `lastProjectedSnapshot` 依存をやめ、投影適用中フラグまたは「自分の push 世代」で skip する（番号が増えても投影を押し戻さない）
     - autosave・ローカル flush・JSON 書き出し・共有の発行だけ（ローカル／共有の経路。共同編集の文書同期は上の履歴確定と開始に限る）
     - 競合の別名保存（新規マップへ書くだけで、部屋の Y.Doc へは送らない）
   - Y.Doc への差分書き込みへの置き換え、フィールド単位 `cloneJsonValue` の削減は **対象外**（関連カード）。

5. **`scopedJsonSnapshot`**
   - `useMemo` による常時計算をやめる。`handleExportJson`（scope ≠ all）の中で、その場の `exportDocumentNodes` から 1 回だけ `serializeMapDocument` する（または遅延 getter を `useMapJsonExport` に渡す）。

6. **テストで固定すること（完了条件）**
   - ドラッグ相当（履歴グループ中に `preview` を複数回）では `serializeMapDocument`（または encoder の spy）が **0 回**。
   - グループ `finish` 後、または autosave デバウンス発火後に **1 回以上**走る。
   - dirty: preview 開始後は `hasPendingEdits === true`（まだ保存していなくても）。保存成功後は false。
   - 共同編集 active: preview 中は `pushLocalDocumentJson` / parse が走らない。finish 後に走る。
   - **組み立ての配線（L-060）:** `contentRevision`・`getDocumentSnapshot`・共同編集の push 登録を、`MapEditor` → 永続化 / 書き出し / collab へ渡す経路で外すと落ちるテストを少なくとも 1 本置く。新しい引数に「旧 useMemo / 文字列比較へ戻る」既定値を付けない。
   - 数値・デバウンス ms は定数名で参照し、テストにリテラルを増やさない（L-295）。

7. **文書（L-203）**
   - `docs/architecture/overview.md` に、文書 JSON は保存・履歴確定などの要求時だけ作ること、dirty は content revision で見ることを 1〜2 文で追記する。
   - 同じ変更で、文字列一致・毎編集スナップショットを現契約として書いている次も直す。
     - `docs/specifications/features.md`（ダーティ判定）
     - `docs/specifications/api.md`（`deriveMapSaveStatus` の入力）
     - `docs/specifications/data-model.md` 5.5（編集のたびに currentSnapshot）および 5.6（V1 書き戻し）
     - `docs/superpowers/specs/2026-12-09-collab-update-send-batching-design.md` の「pointermove ごとの JSON 化は #112 で残る」旨の記述（本カード完了後は残らない）
   - **V1 書き戻しと confirmed:** V2/V3 の復元後は `contentRevision` を confirmed に揃え、内容が同じなら再書き込みしない。V1 は正規化後の文字列がディスクと違うため、**復元直後は confirmed に揃えず**（または「要書き戻し」印を立て）、autosave / 保存の **1 回のシリアライズ**で V3 を書く。毎編集の dirty 比較で書き戻しを駆動しない。`writeBody` の楽観ロック（書いた文字列と storage の照合）は書き込み時のまま残す。
   - `ROADMAP.md` の「現在地」に #112 の完了を記録する。シリアライズ 1 回の実測時間は未実施と書く。

## 対象外

- 共同編集の「文書全体を Y.Doc へ書き直さず差分だけ送る」（関連カード）。
- `serializeMapDocument` の整形（`JSON.stringify(..., null, 2)`）やイラスト data URL の格納形式の変更。
- `MapStage` / パン中の再レンダー、awareness の間引き（#111 済み）。
- 既存 `documentRevision` の意味・上げ方の変更（UI スコープ用のまま）。

## 適用する知見

- L-012（未保存の再確認を一瞬の真偽だけに頼らない）
- L-060（省略可能 props で配線漏れを隠さない）
- L-203 / L-355（overview・ROADMAP・設計の追随）
- L-295（定数の写しをテストに置かない）
- L-521（レンダー中に外部へ書く／ミラー ref を壊さない。シリアライズは event / effect / 明示コールバックで）
- L-861 / L-1332（デバウンス保存と dirty・切替・flush の整合）

## リスクと緩和

- **共同編集中のドラッグが相手に見えない:** 意図した暫定。関連カードで差分送信するまで受け入れ。設計書と PR 本文に明記する。
- **autosave 発火前にマップ切替:** 既存の flush / discard 経路を維持し、切替前に最新 `getDocumentSnapshot()` で flush する既存契約をテストで固定（L-1332）。
- **バックアップが古い:** `registerBackupSnapshot` を遅延生成に変えるとき、呼ばれた時点の nodes を読むことをテストする。
