# D1・R2・共同編集 Worker・Resend への fetch タイムアウト（設計）

- かんばん: #115「パフォーマンス[中] D1・R2・共同編集 Worker・Resend への fetch にタイムアウトを入れる」
- 作成日: 2026-12-12

## 背景と現状

- AI 支援（`AI_ASSIST_PROVIDER_TIMEOUT_MS` = 120 秒、`server/aiAssist/aiTextGenerator.ts:3`）とイラスト生成（`server/illustration/cloudflareRunModel.ts:35`、60 秒）の fetch にはタイムアウトがある。下の 4 クライアントの fetch には `signal` もタイムアウトも無い。Cloudflare API や Resend が遅延すると、共有・コメント・共同編集の API は Node（undici）の既定（`headersTimeout` 約 300 秒）までぶら下がる。コメント作成と通知は D1 を直列に数回呼ぶので、遅延が積み重なる。
- 対象の fetch は全部で 9 箇所。

| クライアント | 場所 | fetch | 失敗の返し方（現状） |
| --- | --- | --- | --- |
| D1 | `services/share/d1Client.ts:64` | `exec`（`/query` への POST 1 本。batch は無い） | `fetch` と `response.json()` を同じ `try` に入れ、例外は `D1QueryError("failed")` を throw（:73-75）。非 2xx・`success !== true` も同じ `D1QueryError`（:77-79） |
| R2 | `services/share/r2Client.ts:64`（`signedRequest`）経由の `putObject`・`getObject`・`deleteObject` | PUT / GET / DELETE | `fetch` の例外は `Error("r2-request-failed")`（:70-72）、非 ok も同じ（:78, :84, :90）。ただし **`getObject` の `response.arrayBuffer()`（:85）は `try` の外**で、本文の読み込みが中断されると生の例外が出る |
| 共同編集 Worker | `server/collab/httpCollabRoomClient.ts`：`seed`（:39）、`exportYjsUpdate`（:56。GET / POST）、`getConnectionCount`（:87）、`destroy`（:114） | 5 種 | 全メソッドが `try` で fetch と本文読み込みを囲み、例外は結果型の失敗（`seed-failed` / `export-failed` / `connection-count-failed` / `destroy-failed`）を返す（throw しない） |
| Resend | `server/share/resendEmailSender.ts:30` | `send`（POST 1 本） | 非 2xx は `{ ok: false, reason: "resend-http-<status>" }`（:44）、例外は `{ ok: false, reason: "resend-network-error" }`（:48）。throw しない |

- **呼び出し側の扱い**（タイムアウトを既存の失敗に載せれば変更が要らない根拠）:
  - D1・R2 の例外は、ストア・サービス層が `storage-error` に揃える（`server/share/resolveShareLinkByToken.ts:45`、`resolveShareViewByToken.ts:36`、`loadShareDocumentFromRevision.ts:20`、`loadCurrentShareDocument.ts:24`、`shareCommentService.ts:95-107`）。HTTP では 502 `storage-error`（`docs/specifications/api.md` の共有コメントのエラー表）。
  - 共同編集の失敗は `collabService` が `seed-failed` / `export-failed` などの理由を既存どおり扱う（`server/collab/collabService.ts:200-321`）。
  - メール送信は `shareNotificationService` が `try/catch` で握りつぶし、アプリ内通知とコメントの結果を変えない（`server/share/shareNotificationService.ts:183-193`）。
- **#114 との合成**: #114 で閲覧は D1 1 回、コメント一覧の threads / comments は `Promise.all`。タイムアウトは **1 回の fetch ごと**に付けるので、`Promise.all` の片方が時間切れになれば、その片方の `D1QueryError` で全体が失敗する（現行の「片方失敗なら全体失敗」のまま）。直列の経路は「1 回の上限 × 回数」が最悪値になるが、上限が有限になる点が改善である。
- **本文の読み込み**: `fetch(url, { signal })` の `signal` は、ヘッダー受信後の本文の読み込み（`response.json()` / `arrayBuffer()` / `text()`）にも効く。時間切れで本文の読み込みも reject される（L-054）。そのため、各クライアントは **fetch と本文の読み込みを同じ `try` の中に置く**。D1・共同編集・Resend は既にそうなっており、R2 の `getObject` だけ直す。
- **大きな本文**: 送受信する最大の本文は、共有 R2 のスナップショット（API の本文上限 `SHARE_MAX_BODY_BYTES` = 256 KiB、`server/share/shareBody.ts:4`）と Yjs の更新（同程度の大きさ）。いずれも数百 KiB で、Cloudflare との往復に 10 秒以上かける想定は要らない。長い上限は不要。
- **既存の規約**: タイムアウトの定数は `*_TIMEOUT_MS` の名前で、使うモジュールの近くの `export const` に置く（`AI_ASSIST_PROVIDER_TIMEOUT_MS`、`AI_ASSIST_CLIENT_TIMEOUT_MS`）。この規約の根拠は AI 支援だけで、イラスト生成（`cloudflareRunModel.ts`）は既定引数 `timeoutMs = 60_000` と、`setTimeout`・`AbortController` の手書きで実装している。テストは注入した `fetchImpl` と、中断で reject する偽の fetch で、実ネットワークに出ない（`cloudflareImageGenerator.test.ts:60-128`）。`server/share`・`server/collab` には `console` の使用が無い。

## 決めたこと（推奨採用）

1. **定数は 1 ファイルにまとめる**: `client/src/services/share/externalFetchTimeouts.ts`（新規）。`services` は `server` を import しない一方、`server` は `@/services/share/*` を import している（`shareConfig.ts:1-2`）ので、D1 / R2（`services/share`）と、collab / Resend（`server`）のどちらからも依存できる位置にする。

   | 定数 | 値 | 理由 |
   | --- | --- | --- |
   | `D1_FETCH_TIMEOUT_MS` | 8_000 | 1 文の JSON のやり取り。通常は数十〜数百 ms。コメント作成は直列に数回呼ぶので、1 回の上限は短めにする（最悪 8 秒 × 回数） |
   | `R2_FETCH_TIMEOUT_MS` | 10_000 | 本文は最大でも数百 KiB。D1 よりやや長く |
   | `COLLAB_ROOM_FETCH_TIMEOUT_MS` | 10_000 | Durable Object の起動・Yjs の seed / export を含むためやや長く。ただし管理 API の呼び出しなので 10 秒を上限にする |
   | `RESEND_FETCH_TIMEOUT_MS` | 8_000 | 小さな JSON。メールは best-effort で、遅延でコメント API を待たせない |

   カードの目安（5〜10 秒）に収め、値の根拠を定数のコメントに 1 行ずつ書く。環境変数にはしない（設定の増加と、設定ミスで無制限に戻るリスクを避ける）。

2. **実装は `AbortSignal.timeout(ms)` を `fetch` の `signal` に渡す**: 呼び出しごとに新しい signal を作る（モジュール読み込み時に 1 つ作って使い回さない。L-054）。外部の中断（利用者のキャンセル）を受ける経路は、この 4 クライアントには無いので、`AbortSignal.any` の合成は不要。`setTimeout` と `AbortController` の手書き（`cloudflareRunModel.ts`）はしない。`AbortSignal.timeout` はタイマーを自動で片付けるので、`clearTimeout` の `finally` が要らない。
3. **失敗の写像は既存の形のまま**（新しいエラー種別は足さない）:
   - D1: 時間切れは既存の `catch` に入り `D1QueryError("failed")`（`no-such-table` と区別されず、DDL 未実行とは扱わない）。
   - R2: 時間切れは `Error("r2-request-failed")`。`getObject` は `arrayBuffer()` を `try` に入れ、本文の途中の時間切れも同じエラーにする。
   - 共同編集: 時間切れは各メソッドの既存の失敗理由（`seed-failed` など）。
   - Resend: 時間切れは既存の `catch` に入り `{ ok: false, reason: "resend-network-error" }`。時間切れ専用の reason は足さない。呼び出し側（`shareNotificationService`）は reason を使わずに握りつぶすので、区別しても挙動が変わらず、カードの完了条件（既定のエラーを返す）にも要らない。エラーの `name` による判定も足さない（L-582）。
4. **ログは増やさない**: `server/share`・`server/collab` に `console` を使う慣行が無く、URL や例外の文言にトークン・秘密が混ざりうる（`d1Client.ts:24`、`r2Client.ts` の固定文言の方針）。時間切れを一般の失敗と区別する手段は足さない（必要になったら別のカードで扱う）。
5. **`fetchImpl` の既存の注入口は変えない**: `signal` は `init` に足すだけで、URL・ヘッダー・本文は変えない（既存テストの期待を保つ）。
6. 却下した案:
   - **クライアントごとに定数を各ファイルへ**: 値の見直しが散るので却下（1 ファイルに集約）。
   - **環境変数で調整可能にする**: 設定ミスの余地が増えるので却下。
   - **新しい `timeout` 種別（`D1QueryErrorKind` や HTTP 504）を足す**: 呼び出し側の分岐とテストが増える割に、利用者に出す文言は `storage-error` と同じで済むので却下。
   - **全体にグローバルな `undici` の `headersTimeout` を下げる**: 他の fetch（AI 支援など）への影響が大きいので却下。
   - **リトライを入れる**: 書き込みの二重実行の恐れがあり、別のカードで設計する。

## 要件

1. **定数**: `externalFetchTimeouts.ts` に上の 4 定数を `export const` で置く。他の場所に数値を書かない。テストは定数を import して使い、数値を直書きしない。
2. **D1**: `exec` の fetch に `signal: AbortSignal.timeout(D1_FETCH_TIMEOUT_MS)` を渡す。応答が来ない、または本文が止まる場合は `D1QueryError`（`kind: "failed"`、メッセージ `d1-query-failed`）で reject する。要件は「結果が同じエラーになること」で、経路は問わない。応答が来ない場合は fetch の `catch` を通る。本文が止まる場合は、`exec` の `response.json().catch(() => null)` が中断を受けて body が `null` になり、`classifyD1Failure(null)` が `failed` を返す経路を通る。共同編集の `getConnectionCount` も同じ形（`.json().catch(() => null)`）で、本文が止まると `connection-count-failed` になる。テストは、どちらの経路でも同じ結果になることを確かめる。
3. **R2**: `putObject` / `getObject` / `deleteObject` のすべての fetch に `signal: AbortSignal.timeout(R2_FETCH_TIMEOUT_MS)` を渡す（`signedRequest` の 1 箇所）。`getObject` の `arrayBuffer()` を `try` に入れ、時間切れを `Error("r2-request-failed")` にする。404 は従来どおり `null`。
4. **共同編集**: `seed`・`exportYjsUpdate`（GET / POST の両方）・`getConnectionCount`・`destroy` の fetch に `signal: AbortSignal.timeout(COLLAB_ROOM_FETCH_TIMEOUT_MS)` を渡す。時間切れは、それぞれ `seed-failed`・`export-failed`・`connection-count-failed`・`destroy-failed`（throw しない）。`export-empty` には倒さない（失敗を空にしない。L-002）。
5. **Resend**: `send` の fetch に `signal: AbortSignal.timeout(RESEND_FETCH_TIMEOUT_MS)` を渡す。時間切れは、その他の例外と同じ `{ ok: false, reason: "resend-network-error" }`。非 2xx は従来どおり `resend-http-<status>`。未設定（no-op）のときは fetch も signal も作らない。
6. **正常系を変えない**: URL・メソッド・ヘッダー・本文、成功時の戻り値、非 2xx の写像、`no-such-table` の判定は変えない。署名（SigV4）のヘッダーに `signal` は含まれない。
7. **秘密を出さない**: 時間切れのエラーとメッセージに、トークン・秘密・URL・SQL を載せない。
8. **完了条件**: 4 クライアントの時間切れが上の既存エラーになることをテストで確認する。`docs/architecture/overview.md`、`docs/specifications/api.md`、`ROADMAP.md` を更新する（下記）。

## 対象外

- **collab-worker 側の外向き fetch**: `CollabRoom.ts:576`（`ARTIFACT_EVACUATE_URL`）と `participantDrop.ts:30`（`PARTICIPANT_DROP_URL`）。カードの対象は Node 側の 4 クライアントだけで、Worker は別プロセス・別のテスト基盤（`collab-worker` の Jest）であり、退避（evacuate）は失敗時に DO を壊さない手順（失敗なら `evacuated` を立てない）との整合を別に設計する必要がある。必要なら新カードを起票する。
- リトライ、サーキットブレーカー、指数バックオフ。
- D1 の batch / `db.batch`、書き込みのトランザクション化。
- 利用者のキャンセル（外部 signal の伝播）。
- AI 支援・イラスト生成・STT の既存のタイムアウトの変更。
- 画面の文言の変更（`storage-error` の既存文言のまま）。
- 本番のレイテンシ・時間切れ率の実測。
- Node 全体の `undici` 既定値の変更。
- #116（索引）。

## テスト方針

- すべて注入した `fetchImpl` のみを使い、実ネットワークに出ない。既存のテストの流儀（`/** @jest-environment node */`、`jest.fn` の `fetchImpl`）に合わせる。
- Node の `AbortSignal.timeout` は Jest の偽タイマーでは進まないので、**`jest.spyOn(AbortSignal, "timeout")` で、手元の `AbortController` の signal を返す**。`controller.abort(new DOMException("timeout", "TimeoutError"))` で時間切れを起こす（実時間を待たない）。この差し替えは、各テストファイルの中の小さな関数として置く（`client/src/server/testing` は存在しないので、共通の置き場は作らない）。
- 偽の fetch は 2 種類:
  - 応答が来ない: `init.signal` の `abort` で reject する。
  - ヘッダーは返るが本文が止まる: `response.json()` / `arrayBuffer()` が `signal` の `abort` で reject する（`cloudflareImageGenerator.test.ts` の `stalledBodyFetch` と同型。L-054）。
- 各クライアントで次を確認する。
  1. **signal が渡る**: `AbortSignal.timeout` の spy が **定数の値**で呼ばれること、`init.signal` がその spy の返した signal であること、**呼び出しごとに新しい signal**（2 回呼んで別の値）であること（`expect.any(AbortSignal)` だけにしない）。
  2. **時間切れ → 既存のエラー**: 応答なしと本文停止の両方で、D1 は `D1QueryError`（`kind: "failed"`、`isD1MissingTableError` が false、メッセージに `api-token-secret` を含まない）、R2 は `r2-request-failed`（put / get / delete と、get の本文停止）、共同編集は 4 メソッドそれぞれ（`export-empty` ではなく `export-failed`。GET と POST 両方）、Resend は `{ ok: false, reason: "resend-network-error" }`（非 2xx は `resend-http-<status>` のまま）。
  3. **正常系が変わらない**: 既存のテスト（URL・ヘッダー・本文・戻り値）が、そのまま緑であること。
  4. **Resend 未設定**: no-op のとき `fetchImpl` も `AbortSignal.timeout` も呼ばれないこと。
- #114 との合成として、`shareCommentService.listD1.test.ts` の既存の失敗系を壊さないこと（D1 の `D1QueryError` が `Promise.all` を失敗させ `storage-error` になる）。新規に、D1 クライアントを時間切れにしたときにコメント一覧が `storage-error` になる結合テストを 1 本足してよい（ストア経由で `fetchImpl` を注入できる場合のみ）。
- `client` で `npm run verify`。

## 更新するドキュメント（実装時）

- `docs/architecture/overview.md`: 共有の節（1224 行付近）の D1 / R2 / Resend、共同編集の節に、「外向き fetch には各 8〜10 秒のタイムアウト（`externalFetchTimeouts.ts`）。時間切れは既存の `storage-error`・`seed-failed` 系・`resend-network-error` になる」を 1〜2 文で追記する。
- `docs/specifications/api.md`: 共有コメントの `storage-error`（1383 行付近）に「D1 / R2 の時間切れを含む」を足す。共同編集の失敗理由の説明があれば、時間切れも同じ理由になることを足す。
- `ROADMAP.md`: 「現在地」に #114 の行と同じ形式で #115 の行を足す（完了内容、4 つの定数と値、時間切れの写像、collab-worker は対象外、`npm run verify` の結果、本番の実測は未実施）。「最終更新」は 2026-12-12。

## 適用する知見

- L-054: fetch のタイムアウトは応答本文の読み込みまで守る（signal を fetch に渡す、本文の読み込みを同じ `try` に入れる、呼び出しごとに新しい `AbortSignal.timeout` を作り、spy で値と同一でないことを確認する）。
- L-052: 外部の待機に上限を設け、打ち切り後の状態を保証する（無限にぶら下がらない。リトライ・状態の巻き戻しは対象外と明記）。
- L-582: 時間切れと一般の失敗を、エラーの名前だけで判定しない（今回は時間切れを区別しないので、`name` による判定そのものを足さない）。
- L-575: 後始末の失敗で、確定済みの主処理の結果を変えない（補償の削除が時間切れになっても、元の失敗をそのまま返す。下の「リスクと緩和」）。
- L-002: 失敗を「空」「null」にしない（共同編集の時間切れを `export-empty` にしない。R2 の時間切れを 404 の `null` にしない）。
- L-001: 結果を呼び出し元に伝える（時間切れも既存の失敗の戻り値・例外で返す）。
- L-017: 例外の文言に秘密を混ぜない（固定文言のまま。テストで秘密を含まないことを確認する）。
- L-060: 配線の確認（実際の `createShareClientsFromConfig` / `createHttpCollabRoomClient` / `createResendEmailSender` が signal を付けた状態で組み立てられること）。
- L-203 / L-355: 結合テストで失敗経路まで通す（#114 の `Promise.all` との合成）。
- docs・ROADMAP の同期: 実装と同じ変更で overview・api.md・ROADMAP を更新する。

## リスクと緩和

- **正常でも遅い応答の打ち切り**: D1 / Resend の 8 秒、R2 / 共同編集の 10 秒は通常の応答時間の数十倍以上で、正常な応答を切る可能性は低い。定数 1 箇所で調整できる。
- **書き込みが成功したのにクライアントが時間切れにする**: R2 の PUT や D1 の INSERT は、サーバー側で完了していても失敗として返りうる。リトライを入れないのは、この二重実行を避けるため。補償の削除は失敗を握りつぶしている（`shareService.ts:246` の `store.deleteDocument(r2Key).catch(() => undefined)`、`collabService.ts:316`・`:324` の `store.deleteArtifact(r2Key).catch(() => undefined)`）ので、補償そのものが時間切れになっても、元の失敗がそのまま返る（L-575）。実装計画では、最初に `shareService.ts`・`shareCommentService.ts`・`collabService.ts` の書き込み経路を読み、時間切れで throw / 失敗になる呼び出しが、握りつぶされるか既存の失敗の応答になることを確かめる調査を入れる。あわせて「R2 の put は成功し、続く D1 が時間切れ」のとき、補償の削除が呼ばれ、応答が既存の失敗になるテストを 1 本足す（既存に同じ形の失敗系テストがあれば、それが時間切れのエラーでも通ることの確認で足りる）。
- **最悪の待ち時間と関数の実行時間の上限**: 1 リクエストの最悪値は「定数 × 直列の呼び出し回数」になる（例: R2 の put 10 秒 → D1 8 秒 → 補償の削除 10 秒で 28 秒）。リポジトリには、ホスティング側の関数の実行時間の上限の設定（`maxDuration` など）が無く、ホスティング先の上限は確かめられていない。上限が最悪値より短い環境では、時間切れより先にプラットフォームが打ち切る。それでも、これまでの約 300 秒より短くなるので悪化はしない。実装計画の調査で、経路ごとの直列の呼び出し回数の最大を数え、ROADMAP の #115 の行に最悪値を 1 行で記録する。値は定数 1 箇所で下げられる。
- **`AbortSignal.timeout` と Jest の偽タイマー**: 偽タイマーでは進まないため、spy で signal を差し替える方針にする。
- **collab-worker の fetch が残る**: 対象外に明記し、新カードで扱う。
