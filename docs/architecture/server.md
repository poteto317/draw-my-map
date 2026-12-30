# 6. Server Layer (`src/server/`)

[設計概要と依存関係に戻る](overview.md)

- **責務**: サーバーサイド（Next.js Route Handler）専用ロジック。Cloudflare Workers AI API との通信、認証設定検証、エラー分類、リトライ制御。
- **共通処理**（[実装](../../client/src/server/common/)）は固定窓レート制限、サイズ上限付きの本文・JSON 読み取り、共有と共同編集の設定解決、D1・R2 クライアント、外部通信のタイムアウト値、環境変数の読み取り（`readEnv`。前後の空白を除き、空白だけの値は未設定とみなす）、AI 支援と文字起こしで共有する OpenAI SDK の設定（`createOpenAIClientOptions`。送信先・組織・ログを SDK の環境変数で変えさせない）、`auth()` の結果からのセッションの取り出し、共有と共同編集で使うストアの例外の扱い（`guardStorage`。例外を `storage-error` の結果に変える）を扱う。制限キー・閾値・プロセス内で共有するリミッターは各機能側で管理し、共通処理から各機能には依存しない。
- **依存可能レイヤー**: Domain, Config, Types

## イラスト生成（[`src/server/illustration/`](../../client/src/server/illustration/)）

`handleIllustrationRequest` は送信元、本文、ラベル、設定の順に検証する。`readCloudflareConfig` が環境変数 `CLOUDFLARE_ACCOUNT_ID` と `CLOUDFLARE_API_TOKEN` を検証した後、ハンドラーは `IllustrationRouteDeps` から受け取った翻訳・画像生成の実装に同じ `request.signal` を渡す。

翻訳は日本語を含むときだけ 1 回（`@cf/meta/m2m100-1.2b`、30 秒）、画像生成は初回を含め最大 3 回（`@cf/black-forest-labs/flux-1-schnell`、`steps: 4`、各 60 秒）。切断通知が届いていないときに限り、画像生成の `content-rejected` を再試行し、3 回とも拒否されたら 422 にする。時間切れでは再試行しない。

### 通信の中断と試行の制御

- `Translator` と `ImageGenerator` は第 2 引数の `AbortSignal` を `runCloudflareModel` に渡す。呼び出しごとに時間切れ用の `AbortController` を作り、`AbortSignal.any` でリクエストの切断通知と組み合わせる。第 2 引数を省略した場合は時間制限だけが効く。
- `runCloudflareModel` は送信前に中断済みなら `fetch` を呼ばない。送信から `response.json()` による本文の読み取りまで同じシグナルを使い、成功時も失敗時も `finally` でタイマーを解除する。時間切れで呼び出し元や別のリクエストを中断しない。
- ハンドラーは検証通過後、翻訳完了時、画像生成の各試行の前後に `request.signal.aborted` を確認する。切断と完了や拒否が重なっても、次の呼び出しや画像の返却を防ぐ。例外名だけで切断を判定しない。

### エラーの分類

`runCloudflareModel` は HTTP ステータスやエラーコード（生成拒否の 8007 など）を基に `ImageGenerationErrorKind` を決め、`ImageGenerationError` で失敗を伝える。応答本文は `unknown` のまま `domain/shared/unknownRecord.ts` の `readProperty` で読み、`success` が真偽値の `true` のときだけ `result` を返す。中身は翻訳・画像生成の側で検証する。

上流の HTTP 429 を受信済みなら、切断や時間切れで本文の読み取りが中断されても `quota-exceeded` を維持する。`upstreamFailureResponse` は翻訳・画像生成とも分類済みの `quota-exceeded` を切断より優先して 429 にする。その他の中断や翻訳時の `content-rejected` は `502 upstream-error` とし、中断理由や内部例外の文言をログや応答に出さない。

### 配信環境

`client/` をルートとする [Vercel の設定](../../client/vercel.json)で、`src/app/api/illustrations/route.ts` だけに [`supportsCancellation`](https://vercel.com/docs/functions/functions-api-reference#cancel-requests) を指定する。プロキシや配信環境から通知が届かなければ、切断後も各呼び出しの時間制限内で処理が続き得る。通信を中断しても、上流で受け付けた処理の停止や消費済みの利用枠の返還は保証できない。[API 仕様の切断時の扱い](../specifications/api.md#43-クライアントの切断と時間切れ)も参照。
