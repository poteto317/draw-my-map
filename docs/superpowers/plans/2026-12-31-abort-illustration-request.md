# イラスト生成 API の切断を上流へ伝える実装計画

**目的**　[かんばん #223](https://scrum-board-ajs5phscdq-an.a.run.app/items/223?project=5) と[設計](../specs/2026-12-31-abort-illustration-request-design.md) に沿い、切断時に進行中の通信を止め、その後に翻訳や画像生成を始めないようにする。

**構成**　モデルの呼び出しごとの時間切れに、リクエスト全体の切断通知を組み合わせる。試行を進めるかどうかはサーバーのハンドラーで判断する。ファイルの場所はリポジトリ直下、npm コマンドは `client` 基準。

## Global Constraints

- Node.js 24、TypeScript、Jest を使う。依存の追加、UI の変更、アカウントへの接続、デプロイは行わない。テストでは外部通信を差し替え、試験専用の値だけを使う。実装前に対応する失敗を確認し、既存の検証を緩めない。
- 既存の送信元・本文・ラベル・設定の判定順、プロンプト、試行回数、HTTP 応答を維持する。中断理由や内部例外をログ・エラー・応答に含めない（L-017、L-027）。`AbortError` という名前だけで切断扱いにしない（L-582）。
- シグナルは要求単位、時間切れは各呼び出し単位。本文まで同じ組み合わせで保護し、成功時と異常時ともタイマーを解放する（L-054）。中断待ちを繰り返してリスナーを残さない（L-447）。上流で既に受け付けた処理の停止や利用枠の回復は保証しない（L-1344）。
- テストでは処理が始まったことを確認してから中断する。偽の時刻を進めず中断通知が伝わることを確認し、通常の時間切れも別に検査する（L-1932）。固定時間の待機に依存せず、失敗時にも保留した処理を終えてモックとタイマーを戻す。
- タスクは順番に異なる担当者が実装し、別の担当者が仕様、品質の順で確認する。コミット、全件検証、マージと進捗の記録は親が行う。

## Review Focus

1. 翻訳中、画像生成の初回・再試行、ヘッダー受信後の本文読み取りで切断が上流まで届くか。切断済みの場合と、完了・拒否・切断が重なった場合に不要な次の通信を始めないか（L-8416）。
2. リクエストの切断と各試行の時間切れが独立し、HTTP 429 を受信済みの場合の分類も維持するか。実際の `POST` から `fetch` までの配線を確認し（L-060）、Vercel の設定を対象 API に限定したか。

### Task 1: 翻訳と画像生成のモデル呼び出しに切断通知を渡す

**Files**　`client/src/server/illustration/` の `cloudflareRunModel.ts`、`cloudflareTranslator.ts`、`cloudflareImageGenerator.ts` と、それぞれに対応する `__tests__/` の単体テスト。

**Interfaces**　`Translator` と `ImageGenerator` は従来の文字列に続く任意の第 2 引数で `signal?: AbortSignal` を受け取る。各ファクトリーの既存の引数を保つ。共通の `runCloudflareModel` は既存オプションに同名の省略可能な項目を加える。

- [x] RED　切断済みで `fetchImpl` が呼ばれないこと、翻訳・生成で送信後に外部のシグナルを中断すると、`fetch` に届いたシグナルが時間を進めずに中断されることを検査する。ヘッダー待ちと `response.json()` 中を分け、後者は読み取り開始を通知してから中断する。秘密を模した理由で中断し、固定の `upstream-error` だけが返ることを調べる。
- [x] RED　外部シグナルを渡したまま中断せず、翻訳 30 秒と生成 60 秒の時間切れで呼び出し元が中断されないことを確かめる。翻訳は 29,999 ms、生成は 59,999 ms 時点で上流のシグナルも未中断、さらに 1 ms 後に上流だけが中断することを検査する。HTTP 429 受信後の本文中断（時間切れと外部の通知）は `quota-exceeded` を維持する。成功、切断、時間切れの後でタイマーの残留も確認する。
- [x] GREEN　呼び出しごとに `AbortSignal.any` で切断と時間切れをまとめ、上流の `fetch` に渡す。中断済みの検査も固定のエラーに変換する。本文を含む既存のタイマーと `finally` を維持する。シグナルや理由を送信内容へ混ぜない。翻訳と生成の両関数からオプションを渡す。
- [x] `npm test -- --runInBand cloudflareRunModel cloudflareTranslator cloudflareImageGenerator`、型検査と変更箇所の lint を実行する。

### Task 2: API の試行を止め、切断が伝わる配線を検査する

**Files**　`client/src/server/illustration/handleIllustrationRequest.ts`、同じディレクトリの `__tests__/handleIllustrationRequest.test.ts`、`client/src/app/api/illustrations/__tests__/route.test.ts`、`client/vercel.json`（新規）。Task 1 の `client/src/server/illustration/__tests__/cloudflareRunModel.test.ts` とルートテストで共通の通信の待機処理を `client/src/testing/stalledFetch.ts`（新規）にまとめる。必要に応じて同じテストディレクトリの `illustrationCancellation.test.ts` も使える。

**Interfaces**　Task 1 の関数へ `request.signal` を渡す。実際の `POST` の引数や応答形式を維持する。中断時は検証後に `502 upstream-error` で終了し、翻訳・画像生成とも既に分類された `quota-exceeded` を切断より優先する。

- [x] RED　切断済みの要求でも送信元不正は 403、本文超過は 413、不正な本文とラベルは 400、設定なしは 503 を返し、上流を呼ばないことを検査する。ハンドラーに注入した関数で、検証通過時に既に切断、翻訳成功と同時に切断、画像生成拒否と同時に切断、生成成功と同時に切断の各条件を分ける。拒否と切断が重なる試行が初回と最終回の両方で 502 となり、生成をそれぞれ 1 回と 3 回で止めることを確認する。不要な呼び出しがないこと、正常時に翻訳と各試行が同一の `request.signal` を受け取ることを確認する。通常の再試行・応答の既存テストで文字列の検査も維持する。
- [x] RED　実際の `POST` に `AbortController` を使った要求を与え、外部の `fetch` だけを差し替える。翻訳中と画像生成中に中断し、進行中の上流のシグナルと呼び出し先・回数を調べる。再試行に入った後の切断も検証する。翻訳と画像生成のそれぞれで HTTP 429 受信後の本文読み取り中に切断すると、ルートが 429 を返すことも確認する。試験中の予想外の追加試行が本物の通信にならないようにする。モデルとルートで共通の試験用通信は開始と後処理を共有し、値の検証は各テストで行う。仮の環境変数を復元する。
- [x] GREEN　ハンドラーで検証後、翻訳後と生成の試行境界で切断状態を確かめ、切断後の試行と応答への画像の格納を止める。切断済みの要求が次の要求に影響しないことも検査する。
- [x] 親の事前確認では切断通知の設定対象が 0 件。`client/vercel.json` で `functions` の `src/app/api/illustrations/route.ts` に限って `supportsCancellation` を有効化する。親はインストール済みの Vercel CLI の `@vercel/build-utils` のスキーマと設定の照合関数で、App Router のソースパスごとに対象かどうかを調べる。
- [x] `npm test -- --runInBand illustration cloudflareRunModel cloudflareTranslator cloudflareImageGenerator requestOrigin`、型検査と変更箇所の lint を実行する。親は `npm run build` 後に端末内の Next.js と模擬上流を使い、変更前と同じ 5 条件で切断を再現する。本文読み取り中の切断では `response.json()` が始まっていることを計測する。保留中の応答を解放する前に上流のシグナルが中断し接続が閉じること、追加呼び出しがないことを確認する。接続を継続したときの成功・拒否の上限・利用枠超過も確認する。検証用コピーでシグナルの受け渡しや中断判定を一つずつ外し、対応するテストが失敗することも検査する（L-060、L-187）。

### Task 3: 切断時の契約と検証結果を記録し、ROADMAP.md を更新する

**Files**　`docs/specifications/api.md`、`docs/architecture/server.md`、`docs/roadmap-history.md`、`ROADMAP.md`。

**Interfaces**　Task 1 の通信の範囲、Task 2 の試行条件、応答、配信設定、親の計測に合わせる。API キーや本番のデータを例に含めない。

- [x] API 仕様とサーバーの設計に、中断の通知が有効な範囲・時間切れ・再試行・エラーの優先順と、Vercel で対象にしたパスを記録する。[公式資料](https://vercel.com/docs/functions/functions-api-reference#cancel-requests) を示し、配信環境で通知されない場合の制約も記す。
- [x] ロードマップの最終更新、Phase 7 の完了欄と現在地を更新し、未完了の #205 と次の項目、進行中の Phase、履歴リンクを維持する。履歴は端末内の模擬上流で検証したこと、本番未配備を明記する。リンクと `git diff --check` を確認する。

親がレビュー後と PR 先頭で `npm ci` と `npm run verify` を実行し、PR の本番ビルドでも切断と設定を再確認する。
