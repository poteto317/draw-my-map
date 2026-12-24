# コメント・通知・通知設定の HTTP ハンドラの共通手順をまとめる

カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/186?project=5

## 問題

`handleShareCommentsApi.ts`・`handleShareNotificationsApi.ts`・`handleShareNotificationPrefsApi.ts` に、同じ手順が写しで残っている。

- 本文の読み取り（Content-Type → 大きさ → JSON）: 3 か所。コメントの `readCommentBody` と通知の `readMarkReadBody` は同じ内容で、通知設定の `readPrefsPatchBody` は最後の検証だけが違う。
- 通知系の前段（読み取り枠 → サービスの用意 → 権限の解決 → 実行 → 応答のヘッダー）: 通知の `handleNotificationRequest` と通知設定の `handlePrefsRequest` は、ログインを必須にするかどうかだけが違う。
- `RATE_LIMITED`・`INVALID_REQUEST`・`UNAUTHENTICATED` の定数とサービスの用意の関数。

## 決めたこと

- **`shareScopeHttp.ts` に本文の読み取りを 2 つ置く。** `readScopeJson(request)` は Content-Type・大きさ・JSON を確かめて値を返す。`readScopeJsonRecord(request, allowedKeys)` はその上で、オブジェクトであることと許すキーだけであることを確かめる。コメントと通知の既読は後者を使う。通知設定は前者を使い、項目の検証は今の `parseShareNotificationPrefsPatch` に任せる。
- **通知系の共通ハンドラ `handleNotificationScopeRequest` も `shareScopeHttp.ts` に置く。** `requireActor` を引数で受け取る。通知設定は常に `requireActor: true` を渡す。
- **サービスを用意する小さな関数は、通知系の 2 ファイルから無くす。** 共通ハンドラの中で `createShareNotificationServiceFromApiDeps`・`createShareCommentServiceFromApiDeps` を直接呼ぶ。コメント側の `resolveCommentService` は変えない。
- **共通の失敗の定数も `shareScopeHttp.ts` から export する。** `NOT_FOUND` はコメントだけが使うので移さない。
- **コメントの `handleCommentRequest` は統合しない。** 書き込みの枠を権限の解決の後に取り、通知サービスの用意が無いので、まとめると条件の分岐が増える。

## 保つ振る舞い

URL・状態コード・`reason`・応答のヘッダー・本文の上限（`SHARE_COMMENT_MAX_BODY_BYTES`）・コメント側と通知側で同じ通知サービスを使うこと。

確認の順序も変えない。

- コメントの書き込み: 読み取り枠 → 権限 → 書き込み枠 → 本文 → 操作
- 通知・通知設定: 読み取り枠 → 権限 → 本文 → 操作（書き込み枠は取らない）
- 本文の中: Content-Type → 大きさ → JSON → 許すキー

## テスト

既存のテストは変えずに通す。3 つの API それぞれで、次の応答（状態コード・`reason`・`Cache-Control`、リンク経路の `Referrer-Policy`）を確かめるテストがあるかを調べ、無いものを、変更の前に今の動作の固定として足す。

- 本文を受け取る操作: Content-Type の不正は 400、上限超過は 413、JSON でない本文と許さないキーは 400。
- API ごとに代表の操作 1 つ（ログインが必須のもの）: 読み取り枠の超過は 429、未ログインは 401。
- 順序: 未ログインで、かつ本文が上限を超えるときは 401。読み取り枠を超え、かつ未ログインのときは 429。Content-Type が不正で、かつ本文が上限を超えるときは、413 ではなく 400。

## 文書

- `docs/architecture/comments.md` の「サーバー」: HTTP 層の列挙に `shareScopeHttp`（読み取り枠・応答のヘッダー・本文の読み取り・通知系の共通ハンドラ）を足し、本文の読み取りの説明を合わせる。
- `docs/specifications/api.md` の 22.6 節（本文の大きさ）と 22.8 節（関連ソース）に `shareScopeHttp.ts` を書く。

## 対象外

- 上限の値、枠の取り方、サービスの中身。
