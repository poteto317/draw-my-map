# 通知先を保存する順序と更新条件の実装計画

**目的**　[かんばん #214](https://scrum-board-ajs5phscdq-an.a.run.app/items/214?project=5) に従い、[設計](../specs/2026-12-29-share-email-after-rate-limit-design.md) の拒否時の保存抑止と同値時の更新抑止を両立する。

**構成**　TypeScript、Jest、既存の D1 ストアとテスト用の SQLite。以下のテストコマンドは Node 24 で `client` から実行する。実装・文書は個別にレビューし、実装と対応するテストは同じコミットにする。

## Global Constraints

- 認証済みセッションの値だけを使う。投稿者の型や応答にメールを載せず、本文の値を宛先にしない（L-1032）。保存のための新しい認証呼び出しを加えない。
- どの 429 経路でも通知先の保存は 0 回。プロセス共通のレート制限、キー、上限、認証・アクセス・本文の判定順を維持する（L-1230）。コメントの書き込み枠は利用者、IP の順でそれぞれ拒否を試す（L-8062）。
- 1 リクエストにつき保存の試行は高々 1 回。失敗させても API の成否を変えない。D1 は単一の UPSERT（L-862）で処理し、同じ値なら更新日時を変えない。
- 変更前のテスト失敗を確認する。テストのために外部へメールを送ったり本番 D1 に接続したりしない。コミットは親が行う。

## Review Focus

1. 認証と保存が分離され、実際の依存関係の組み立てでも許可時に保存し、拒否時には保存 SQL を発行しないこと（L-060）。
2. SQLite の実行結果とメモリ実装で、最初の保存、同一値、変更後の通知先を区別できること。

### Task 1: 同じ宛先なら更新を省く

**Files**　`client/src/server/share/` の `shareUserEmailStore.ts`、`testing/memoryShareUserEmailStore.ts`、`__tests__/shareUserEmailStore.test.ts`。

**Interfaces**　`ShareUserEmailStore.upsert` と `getEmails` のシグネチャは維持する。利用者ごとにアドレスの完全一致で判定する。

- [x] 既存のテストに、時刻だけ異なる同値の保存を足す。メモリ版と手順書の DDL で動く SQLite 版で日時が維持されることを調べる。SQLite はストア呼び出し直後の `SELECT changes()` などで更新件数も検証する。テスト用 D1 の固定のメタ情報に頼らない。
- [x] `npm test -- --runInBand shareUserEmailStore` で同値のときに更新される失敗を確認する。
- [x] UPSERT の競合時に `WHERE share_user_emails.email <> excluded.email` を付ける。メモリ版も既存行のメールが同じなら代入しない。SQL 契約の期待値を更新する。
- [x] 同じテストを実行し、初回・同値・変更時の変更件数が順に 1・0・1 で、変更後の宛先を取得できることを確認する。

### Task 2: 共有 API で最後のレート制限を通してから保存する

**Files**　`client/src/server/share/` の `shareEmailUpsertProviders.ts`、`shareApiDeps.ts`、`createShareApiDeps.ts`、`handleShareApi.ts`、`handleShareCommentsApi.ts`、`shareScopeHttp.ts`。同ディレクトリの `__tests__/` にある `shareEmailUpsertProviders.test.ts`、`createShareApiDeps.test.ts` と必要な関連テスト。

**Interfaces**　Task 1 のストアを使う。認証プロバイダーに、取得済みのセッションのメールを保存する引数なしの非同期処理（`saveSessionEmail`）を持たせる。本番の `createShareApiDepsFromEnv` は必ずこの処理を渡す。メール保存を使わない注入先では省略できる。セッションを取得していないときは何もしない。

- [x] 実際のラッパーとハンドラーを組み合わせ、所有者 API、所有者・トークンのコメントと通知の読み取り、コメント書き込みの利用者枠と IP 枠で 429 のときに保存が呼ばれないテストを追加する。書き込みのテストは有効なアクセスで、目的の枠に届くようにする。許可時の呼び出しも対にする。
- [x] 本番の依存関係を作る関数を通し、認証とストレージの外側だけをテスト用に差し替える。許可時の初回登録と変更、429 時の保存 SQL なしを確かめる。通知宛先が更新されることも既存の通知テストを使って確かめる。
- [x] `npm test -- --runInBand shareEmailUpsertProviders createShareApiDeps` と追加テストを実行し、実装前に制限を通す前の書き込みを検出する。
- [x] `getSession` と `getCommenter` から自動保存を除く。セッションの取得結果を共有し、`saveSessionEmail` は保存を一度だけ試す。保存に失敗しても処理を続ける。従来の直接呼び出しテストは新しい保存の時点に合わせ、未ログイン・投稿者の代替経路、認証の呼び出し回数、重複保存、失敗の検証を残す。
- [x] `withOwnerRateLimit` で所有者枠の通過後、コメント共通処理ではアクセス確認と必要な書き込み枠の通過後、通知・設定共通処理ではアクセス確認後に保存を待つ。読み取り枠だけを判定する `takeScopeRateLimit` では保存しない。
- [x] `npm test -- --runInBand src/server/share`、`npm run typecheck` と変更箇所の lint を実行する。エラー順序、匿名利用、応答への個人情報の混入防止、保存失敗とリクエスト間の独立を確認する。

### Task 3: 保存時点とロードマップを更新する

**Files**　`docs/setup/share-setup.md`、`docs/architecture/comments.md`、`docs/roadmap-history.md`、`ROADMAP.md`。

**Interfaces**　Task 1 と Task 2 の結果に基づき、拒否時の SQL 発行抑止と同値時の行更新抑止を区別する。テーブルの定義は変えない。

- [x] 認証情報の取得と保存の順序、変更時の更新、保存失敗後の再試行を手順書・設計書に反映する。DDL は変更しない。
- [x] 履歴に #214 の完了内容を追記し、ロードマップの最終更新・現在地を合わせる。進行中の Phase と次の未完了項目、保留中の本番準備は維持する。
- [x] `npm test -- --runInBand shareSetup shareUserEmailStore`、リポジトリ直下の `git diff --check` で手順書の SQL と文書の体裁を確認する。親が `client` の `npm ci` と `npm run verify` を実行する。
