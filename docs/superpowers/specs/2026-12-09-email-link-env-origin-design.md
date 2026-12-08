# 通知メールのリンクに、リクエストの Host 由来の origin を使わない（設計）

- カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/106?project=5
- 種別: セキュリティ（重要度 低）。通知メールのリンクの origin の決め方の修正
- 参照知見:
  - L-1231（発行 URL の origin に検証なしの X-Forwarded-Host を使う）。この設計書では、メールのように第三者へ届く URL の origin を、env で決めた値だけから作ることの根拠にする。
  - L-060（省略可能な引数と既定値のせいで、組み立て役の配線漏れをどのテストも検出しない）。この設計書では、メール用の origin を `ShareApiDeps` の必須の項目にし、`createShareApiDepsFromEnv` が env から通すことを配線のテストで確かめることの根拠にする。
  - L-044（不正な値を黙ってフォールバックへ流さない）。この設計書では、env の origin が URL として読めないとき、メールではリンクの行を省く（リクエストの origin へ倒さない）ことの根拠にする。
  - L-1877（「欠けたら null」のテストが別の欠如で null になる偽陽性）。この設計書では、メールのリンクが無いことのテストを「env の origin だけが無く、ほかは揃っている」形にすることの根拠にする。
  - L-591・L-355（同じ事実の写しが一部古いまま残る）。この設計書では、origin の決め方を書いた文書の箇所を grep で洗い出して直すことの根拠にする。

## 背景

- `resolveSharePublicOrigin(env, request)`（`client/src/server/share/shareConfig.ts:108-131`）は、`CF_SHARE_PUBLIC_ORIGIN` → `AUTH_URL` → `NEXT_PUBLIC_APP_URL` の順に env を見て、どれも無ければ `new URL(request.url).origin`、リクエストも無ければ `http://localhost:3000` を返す。env の値が URL として読めないときは、末尾の `/` を除いた文字列をそのまま返す。
- `createShareApiDepsFromEnv`（`client/src/server/share/createShareApiDeps.ts:106-149`）は、この値を `ShareApiDeps.publicOrigin`（`client/src/server/share/handleShareApi.ts:47`、必須の `string`）に入れる。
- `publicOrigin` の使い道は 2 つある。
  1. 共有リンクの発行（`client/src/server/share/shareService.ts` の `toIssued`）。発行した URL は、リンクを発行した所有者自身への応答に入る。
  2. コメント通知メールのリンク。`createShareCommentServiceFromApiDeps`（`createShareApiDeps.ts:76-104`）が `deps.publicOrigin` を `createShareCommentService` の `publicOrigin`（省略可能）に渡す。トークン経路のアクセスでは `buildTokenShareUrl`（`shareCommentService.ts:171-177`）が `{publicOrigin}/share/{token}` を作って `CommentAccess.shareUrl` に入れ、通知サービス（`shareNotificationService.ts` の `buildEmailText`）がメール本文の最後の行に書く。所有者経路と origin が無いときは `shareUrl` が `null` で、リンクの行を省く。
- `CommentAccess.shareUrl` は通知にだけ渡り、API の応答（`toThreadView` など）には入らない。
- env の origin が 1 つも無く、`request.url` にクライアントが送った Host が反映される配信構成では、攻撃者が `Host: evil.example` を付けてコメントを投稿すると、通知を受ける所有者や参加者へ、アプリの送信元から `https://evil.example/share/<token>` のリンクが届く。トークンも攻撃者のドメインへ送られうる。
- 1 の発行 URL は、発行した本人への応答にしか入らないので、このカードの対象外にする（攻撃者が Host を変えても影響を受けるのは攻撃者自身）。
- 文書の記述:
  - `docs/specifications/features.md:3782`（メール配信 #89 の行）は、リンクを `{CF_SHARE_PUBLIC_ORIGIN}/share/{token}` と書いている（`AUTH_URL`・`NEXT_PUBLIC_APP_URL`・リクエストの origin には触れていない）。
  - `docs/setup/share-setup.md:318`（`CF_SHARE_PUBLIC_ORIGIN` の行）と `client/.env.example:21` は「無ければ `AUTH_URL` → `NEXT_PUBLIC_APP_URL` → リクエスト origin」と書いている。
  - `docs/setup/share-setup.md:377` はメールの確認手順で、トークン経路ならリンク行がある、と書いている。
- `publicOrigin` はテストの 8 ファイル（16 か所）に出る（`grep -rn publicOrigin client/src | grep __tests__`）。型は 3 種類ある。
  - ① `ShareApiDeps` の fixture（`handle*Api.test.ts`・`client/src/app/api/share/__tests__/routes.test.ts`・`createShareApiDeps.test.ts` の `f.deps` など）。
  - ② `createShareService({ publicOrigin })`（`ShareServiceDeps`。発行 URL 用。例: `shareCommentService.test.ts:138`・`shareNotificationService.test.ts:1530`・`createShareApiDeps.test.ts:82`）。
  - ③ `createShareCommentService({ publicOrigin })`（`ShareCommentServiceDeps`。例: `shareCommentService.test.ts:166`・`shareNotificationService.test.ts:1570`）。
- `createShareApiDeps.test.ts:285-300` は、`createShareCommentServiceFromApiDeps` 経由でトークン経路の `shareUrl` と通知に渡る `shareUrl` が `https://app.example/share/<token>` になることを確かめている（今は `ShareApiDeps.publicOrigin` から来る）。
- `docs/specifications/features.md:3741` の「リンク行」は共有ダイアログの記述で、origin の決め方とは関係しない（対象外）。

## 要件

1. 通知メールのリンクの origin は env だけから決める。順は今と同じ `CF_SHARE_PUBLIC_ORIGIN` → `AUTH_URL` → `NEXT_PUBLIC_APP_URL`（空文字は未設定）。最初に見つかった値を `new URL(value).origin` にした値を使う。
2. env の origin が無い、または最初に見つかった値が使えない（`new URL` が投げる、またはスキームが `http:`・`https:` 以外。例: `"foo:bar"` は投げずに `origin` が文字列 `"null"` になるので、スキームで弾く）ときは、メールのリンクの行を省く（`shareUrl` を `null` にする）。リクエストの origin や `http://localhost:3000` へ倒さない。後ろの順位の env へも進まない（最初に見つかった値が不正なら、設定の誤りとして扱う）。
3. 共有リンクの発行 URL（`ShareApiDeps.publicOrigin` と `resolveSharePublicOrigin`）の決め方は変えない。
4. 完了条件: env の origin が無いとき、リクエストの `Host`（`request.url` の origin）がどうであれ、通知メールの本文にリンクの行が入らないことをテストで確かめる。env の origin があれば、その origin のリンクが入ることも確かめる。
5. 文書（背景の一覧）を、メールのリンクは env の origin だけから作り、無ければリンクの行を省く、と書き直す。発行 URL の決め方（リクエストの origin へのフォールバック）は発行 URL の説明として残す。
6. `ROADMAP.md` の「現在地」に「ロードマップ外・かんばん #106」の行を足し、「最終更新」の日付を更新する（#101〜#105 と同じ扱い）。
7. `client` で `npm run verify` が通る。

## 方針

### env の origin の読み出し

- `shareConfig.ts` に、env だけから origin を読む純関数を足す。

  ```ts
  /**
   * env だけで決める共有の公開 origin（メールなど第三者へ届く URL 用）。
   * 優先: CF_SHARE_PUBLIC_ORIGIN → AUTH_URL → NEXT_PUBLIC_APP_URL。
   * 無い、または最初に見つかった値が http/https の URL として読めなければ null（リクエストの origin へ倒さない）。
   */
  export function readSharePublicOriginFromEnv(
    env: Record<string, string | undefined>,
  ): string | null;
  ```

- env の優先順は、`resolveSharePublicOrigin` と同じ並びを 1 か所に持つ（モジュール内の小さな関数 `firstPublicOriginEnvValue(env): string | null` を作り、両方から使う）。`resolveSharePublicOrigin` の振る舞い（不正な値の扱い、リクエストと localhost へのフォールバック）は変えない。

### 配線

- `ShareApiDeps`（`handleShareApi.ts`）に必須の項目 `emailLinkOrigin: string | null` を足す（省略可能にしない。L-060）。
- `createShareApiDepsFromEnv` は `emailLinkOrigin: readSharePublicOriginFromEnv(env)` を入れる。
- `createShareCommentServiceFromApiDeps` は、`createShareCommentService` の `publicOrigin` に `deps.publicOrigin` ではなく `deps.emailLinkOrigin ?? undefined` を渡す。
- `ShareCommentServiceDeps.publicOrigin` は、名前を `emailLinkOrigin`（`string | null`、省略可能のまま）に変え、JSDoc を「メールのリンク用。env だけで決めた origin。無ければ shareUrl は null」にする。`buildTokenShareUrl` の引数の型も `string | null | undefined` に合わせる。`CommentAccess.shareUrl` の JSDoc（`shareCommentService.ts:38` の「トークン経路のみ `{publicOrigin}/share/{token}`」）も `{emailLinkOrigin}` に直す。
- `ShareApiDeps.publicOrigin` は発行 URL 用として残し、JSDoc に「発行した本人への応答用。リクエストの origin へフォールバックしうるので、メールなど第三者へ届く URL には使わない（`emailLinkOrigin` を使う）」と書く。

### テスト

- `shareConfig.test.ts`: `readSharePublicOriginFromEnv` の表のテスト。
  - 各 env 1 つだけのとき、その origin（パスや末尾の `/` を落とす）。
  - 優先順（3 つとも設定 → `CF_SHARE_PUBLIC_ORIGIN`、上位が空文字 → 次）。
  - どれも無い・すべて空文字 → `null`。
  - 最初に見つかった値が使えない（`"not a url"`・`"foo:bar"`・`"ftp://app.example"`）→ 後ろに正しい値があっても `null`。
  - 既存の `resolveSharePublicOrigin` のテストは変えずに通ること。
- `shareCommentService.test.ts`（または通知まで通す既存のテスト）: トークン経路でコメントを書いたとき、
  - `emailLinkOrigin` が無い（`undefined`・`null`）なら、通知に渡る `shareUrl` が `null`（メール本文にリンクの行が無い）。
  - `emailLinkOrigin` があれば `{origin}/share/{token}`。
- `createShareApiDeps.test.ts`（配線）: `createShareApiDepsFromEnv` に、env の origin が無く `request` の URL が `https://evil.example/...` の env と request を渡したとき、`emailLinkOrigin` が `null` で `publicOrigin` は `https://evil.example`（発行 URL は今のまま）。env に `CF_SHARE_PUBLIC_ORIGIN` があれば `emailLinkOrigin` はその origin。さらに、`createShareCommentServiceFromApiDeps` へ `publicOrigin: "https://evil.example"`・`emailLinkOrigin: null` の deps を渡してトークン経路でコメントを書くと、送られるメールの本文に `evil.example` が入らないこと（完了条件。メール送信はテスト用の `emailSender` で本文を受け取る）。既存のテストの書き方を先に読み、同じ道具を使う。
- 既存のテストの直し方（背景の 3 種類ごと）:
  - ① `ShareApiDeps` の fixture: `emailLinkOrigin` を足す。既定は `null`。`createShareApiDeps.test.ts` の `f.deps` は `publicOrigin` と同じ `"https://app.example"` を `emailLinkOrigin` にも入れ、285-300 行の期待（`https://app.example/share/<token>`）をそのまま通す（この期待が `emailLinkOrigin` から来ることになる）。そのうえで、同じテストか隣のテストで `publicOrigin: "https://evil.example"`・`emailLinkOrigin: null` のとき `shareUrl` が `null` になることを足す（完了条件）。
  - ② `createShareService({ publicOrigin })`: 変えない（発行 URL 用。`emailLinkOrigin` を足すと過剰プロパティの型エラーになる）。
  - ③ `createShareCommentService({ publicOrigin })`: キーを `emailLinkOrigin` に置き換える。値は今のまま（既存の期待が通る origin）。
- 変更の前に、新しいテストが今のコードで落ちることを確かめる（TDD の RED）。`ShareApiDeps.emailLinkOrigin` を必須にした直後（fixture を直す前）に typecheck を流し、① の fixture の箇所だけが型エラーになることを確かめる。`ShareCommentServiceDeps` のキーの名前を変えた直後にも typecheck を流し、③ の箇所だけが型エラーになることを確かめる。

### 文書

- `docs/specifications/features.md:3782`: リンクは env の origin（`CF_SHARE_PUBLIC_ORIGIN` → `AUTH_URL` → `NEXT_PUBLIC_APP_URL`）で作り、無い・読めないときはリンク行を省く（リクエストの Host は使わない）、にする。
- `docs/setup/share-setup.md:318` と `client/.env.example:21`: 発行 URL はこれまでどおりリクエストの origin まで倒れるが、通知メールのリンクは env の origin が無ければ省く、と 1 文足す。`share-setup.md` には移行の注意として「通知メールにリンクを出すには、本番で `CF_SHARE_PUBLIC_ORIGIN`（または `AUTH_URL`・`NEXT_PUBLIC_APP_URL`）を必ず設定する。無いとリンクの行が省かれ、ログも出ない」を足す。
- `docs/setup/share-setup.md:377`: リンク行が出る条件に「env の origin が設定されているとき」を足す。
- 最後に `grep -rn --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.worktrees --exclude-dir=superpowers --exclude-dir=.next --exclude-dir=.claude -e "CF_SHARE_PUBLIC_ORIGIN" -e "リンク行" .` で、メールのリンクがリクエストの origin に倒れると読める記述が残っていないことを確かめる。当たった行のうち、見るのは `CF_SHARE_PUBLIC_ORIGIN` の説明と、メールのリンク行の条件に触れる記述だけ（共有ダイアログの「リンク行」や UI のテストは対象外）。コード内のコメントの写しは `grep -rn "publicOrigin" client/src --exclude-dir=__tests__` で確かめ、メールのリンクの説明に `publicOrigin` が残っていないことを見る（発行 URL 用の `shareService.ts`・`handleShareApi.ts`・`createShareApiDeps.ts` の `publicOrigin` はそのまま）。

## 決めたこと

- 対象はメールのリンクだけにした。共有リンクの発行 URL は、発行した本人への応答にしか入らないので変えない。
- 最初に見つかった env の値が不正なら、後ろの env へ進まず `null` にした（L-044。設定の誤りを別の値で黙って埋めない）。
- `ShareApiDeps` に必須の `emailLinkOrigin` を足す形にした（L-060）。`publicOrigin` の意味を変える案は、発行 URL まで変わるので採らない。
- ログは足さない（env の origin が無いのはローカル利用では普通の状態のため）。
