# 6. Server Layer (`src/server/`)

[設計概要と依存関係に戻る](overview.md)

- **責務**: サーバーサイド（Next.js Route Handler）専用ロジック。Cloudflare Workers AI API との通信、認証設定検証、エラー分類、リトライ制御。
- **共通処理**（[実装](../../client/src/server/common/)）は固定窓レート制限、サイズ上限付きの本文・JSON 読み取り、共有と共同編集の設定解決、D1・R2 クライアント、外部通信のタイムアウト値、環境変数の読み取り（`readEnv`。前後の空白を除き、空白だけの値は未設定とみなす）、AI 支援と文字起こしで共有する OpenAI SDK の設定（`createOpenAIClientOptions`。送信先・組織・ログを SDK の環境変数で変えさせない）、`auth()` の結果からのセッションの取り出し、共有と共同編集で使うストアの例外の扱い（`guardStorage`。例外を `storage-error` の結果に変える）を扱う。制限キー・閾値・プロセス内で共有するリミッターは各機能側で管理し、共通処理から各機能には依存しない。
- **構成ファイル（`src/server/illustration/`）**:
  - `handleIllustrationRequest.ts`: リクエストの検証、日本語プロンプト英訳、画像生成のパイプライン処理、NSFW 誤判定（`content-rejected`）時の自動リトライループ（最大 3 回）。翻訳・生成の失敗は `upstreamFailureResponse` で HTTP 応答へ変換する（`quota-exceeded` は 429、それ以外は 502。翻訳の `content-rejected` も再試行せず 502）。翻訳・生成の実装は `IllustrationRouteDeps` で注入する。
  - `cloudflareTranslator.ts`: `@cf/meta/m2m100-1.2b` 機械翻訳モデルの呼び出し（タイムアウト 30 秒）。
  - `cloudflareImageGenerator.ts`: 環境変数（`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`）の検証（`readCloudflareConfig`）および `@cf/black-forest-labs/flux-1-schnell` 画像生成モデルの呼び出し（`steps: 4`, タイムアウト 60 秒）。
  - `cloudflareRunModel.ts`: Workers AI REST API 呼び出しの共通 HTTP クライアント基盤（レスポンス本文の JSON パース完了までタイムアウトを維持する `AbortController` + `setTimeout(() => controller.abort(), timeoutMs)`、HTTP ステータスおよびエラーコード 8007 等の分類）。応答の本文は形が保証されないため `unknown` のまま `domain/shared/unknownRecord.ts` の `readProperty` で読み、`success` が真偽値の `true` のときだけ `result` を返す（`result` の中身は翻訳・画像生成の側で検証する）。
  - `cloudflareErrors.ts`: サーバー側ドメイン例外クラス定義（`ImageGenerationError`, `ImageGenerationErrorKind`）。
- **依存可能レイヤー**: Domain, Config, Types
