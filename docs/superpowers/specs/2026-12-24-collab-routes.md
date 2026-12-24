# 共同編集のルートの共通手順をまとめる

カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/191?project=5

## 問題

`client/src/app/api/collab/` の 9 本のルートが、変更の検査 → 依存の生成 → 未設定の応答 → パスパラメータの解決 → ハンドラの呼び出しを、それぞれに書いている。共有のルートは `server/share/shareRoutes.ts` にまとまっているが、共同編集には無い。検査を忘れたルートを足しても、書き方からは気付きにくい。

ログイン中の利用者を取り出す `sessionFromAuth` も、`createCollabApiDeps.ts` と `createShareApiDeps.ts` に同じものがある。

## 決めたこと

- **`server/collab/collabRoutes.ts` に、ルートの種類ごとの高階関数を置く。**

  | 関数 | 検査 | ハンドラに渡すもの | 使うルート |
  | --- | --- | --- | --- |
  | `collabSessionRead(handle)` | なし | `request, sessionId, deps` | `GET sessions/[id]` |
  | `collabMutation(handle)` | JSON | `request, deps` | `sessions`・`join` |
  | `collabSessionMutation(handle, { binary })` | JSON。`binary: true` のときは `application/octet-stream` | `request, sessionId, deps` | `end`・`leave`・`ticket`、`binary` は `end-with-update` だけ |
  | `collabWorkerCallback(handle)` | なし（ハンドラが `Authorization` を確かめる） | `request, deps & { serviceSecret }` | `evacuate`・`drop-participant` |

- ハンドラ（`handleCollabApi.ts`）の引数の順は変えない。パスパラメータは 1 種類（`id`）だけなので、共有のような任意の形は受けず、ID の文字列にして渡す。
- 共有の `shareRoutes` とは統合しない。依存の型・作り方・引数の順・未設定の応答のヘッダーが違い、共有にはサービス間の呼び出しが無い。
- 処理の順は今と同じにする: 検査 → 依存の生成（未設定なら 503）→ パスパラメータの解決 → ハンドラ。サービス間の呼び出しは、サービス用の秘密が無ければ依存を作らずに 503。
- **`sessionFromAuth` は `server/common/sessionFromAuth.ts` に 1 つだけ置く。** 共同編集と共有の両方の依存の生成から使う。今の 2 か所からの再エクスポートはしない（ほかに使う場所が無い）。
- 各 `route.ts` の `dynamic` はそのまま残す（Next.js がファイルごとに静的に読む）。サービス間の 2 本のルートにある、ヘッダーと本文の説明のコメントも残す。

## 保つ振る舞い

- 9 本のルートの応答（状態・ヘッダー・本文）と、検査に落ちたときに依存を作らないこと。
- 共同編集と共有の `getSession` の結果（ログイン中・未ログイン・ID の無い利用者）。

## テスト

- `collabRoutes`（`shareRoutes.test.ts` と同じ形）:
  - 変更の 2 つの関数で、検査に落ちる（別の送信元 403、形式違い 415）と、依存の生成・パラメータの解決・ハンドラの呼び出しをしない。
  - `binary` の有無で、`application/octet-stream` と `application/json` の受け付けが入れ替わる。
  - 4 つの関数で、未設定なら `notConfiguredResponse` を返し、パラメータの解決もハンドラの呼び出しもしない。
  - 検査で作り直したリクエストがハンドラに渡る。
  - `collabWorkerCallback` は、サービス用の秘密が無いと依存を作らない。送信元の検査はしない。
- 既存のテストケースは変えずに通す（`routes.test.ts` には追加だけ行う）。
- `end-with-update` のルートだけが `binary` であることは、`routes.test.ts` に、`end-with-update` は `application/json` を、ほかの変更の 5 本（`sessions`・`join`・`end`・`leave`・`ticket`）は `application/octet-stream` を 415 で拒否するテストを足して固定する。
- `sessionFromAuth`: ログイン中・未ログイン・ID の無い利用者の結果。`createCollabApiDepsFromEnv` が返す `getSession` は `sessionFromAuth` そのもの、`createShareApiDepsFromEnv` が返す `getSession` は `sessionFromAuth` を 1 回だけ経由すること（共有は、メールアドレスの保存のラッパー `wrapShareProvidersWithEmailUpsert` を通す。このラッパーは変えない）。

## 文書

- `docs/architecture/collaboration.md`（ルートの共通手順。`sharing.md` の「共有ルート」にあたる説明）。
- `docs/architecture/auth-decision.md`（`auth()` の結果を変換する場所。セッションは `server/common/sessionFromAuth.ts`、コメントの投稿者は `createShareApiDeps.ts` の `commenterFromAuth` のまま）。
- `docs/architecture/server.md` と `docs/architecture/overview.md`（`server/common/` が扱うものの列挙）。

## 対象外

- ハンドラの中の共通化、レート制限、共有のルート。
