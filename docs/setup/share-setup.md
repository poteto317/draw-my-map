# 共有・コメント・共同編集を使えるようにする手順書

このアプリの「共有」（Phase 37。候補094・095）、「ノードコメントと変更通知・メンション・メール配信・ミュート」（Phase 38。候補096・097・098・#89・#90）、および「リアルタイム共同編集」（Phase 39。候補099・100）を動かすために、利用者が行う手順をまとめた文書です。機能仕様は `docs/specifications/features.md` の 39〜41 章、設計は `docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md`・`docs/superpowers/specs/2026-11-27-phase38-comments-design.md`・`docs/superpowers/specs/2026-11-30-phase38-notifications-mentions-design.md`・`docs/superpowers/specs/2026-12-01-phase38-notification-email-design.md`・`docs/superpowers/specs/2026-12-01-phase38-notification-mute-design.md`・`docs/superpowers/specs/2026-11-27-phase39-realtime-collab-design.md` を見てください。共同編集 Worker の詳細はリポジトリルートの `collab-worker/README.md` も参照してください。

## 1. 概要

- **所有者**: Google でログインした人だけが、ローカルのマップをクラウドへ公開したり、閲覧／コメント／編集リンクを発行・失効・再発行したり、共同編集セッションを開始・終了したりできます。未ログインでもローカル編集は従来どおり使えます。
- **閲覧者**: 推測困難な URL（`/share/[token]`）を開くだけで、公開スナップショットを閲覧できます（ログイン不要）。編集・保存・書き出しはできません。
- **コメントリンク（Phase 38）**: 所有者は閲覧リンクとは別に、権限が `comment` の「コメントリンク」を発行できます。コメントリンクを開いた人は、ログインせずにコメントを読めます。投稿・返信・解決・削除には Google でログインします（表示名は Google アカウントの名前）。閲覧リンク（`view`）ではコメントもアプリ内通知も見えません。コメントは D1 の `share_comment_threads` / `share_comments`、アプリ内通知・メンションは同 D1 の `share_notifications`、メール宛先は同 D1 の `share_user_emails`、配信設定は同 D1 の `share_notification_prefs` に保存し、ローカルのマップ文書には保存しません。アプリ内通知成功後、設定があれば Resend でメールも送ります（#89）。ミュート・種類別 off・メールのみ off は通知パネルの設定節から変更できます（#90）。comment リンクと所有者の編集画面では未読インボックス入口が出ます。
- **編集リンク・共同編集（Phase 39）**: 権限が `edit` のリンク（URL は `/collab/[token]`）を発行できます。参加には Google ログインが必要です。共同編集セッション中だけ Yjs 文書を Cloudflare Durable Object に置き、終了後は所有者の localStorage へ写します。共有の自動 publish はしません。
- **保存先**: メタは Cloudflare D1、文書スナップショットは Cloudflare R2。共有・コメントは Next.js の Route Handler から HTTP API で読み書きします。共同編集の Yjs 同期は `collab-worker/`（Durable Object）への WebSocket です。
- **イラスト生成との分離**: イラスト用の `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` と、共有・共同編集用の `CF_SHARE_*` / `CF_COLLAB_*` は **別名・別資格情報** にしてください。同じトークンの使い回しは避けます。

**秘密はパスワードと同じ扱いです。** 画面共有・チャット・Git のコミット・ログに出さないでください。漏れた可能性があれば、該当するキーや OAuth クライアントの秘密を無効化し、作り直してください。

## 2. 必要なもの

1. Google Cloud の OAuth クライアント（Web アプリケーション）
2. Cloudflare のアカウント、D1 データベース、R2 バケット、API トークン（D1）および R2 用のアクセスキー
3. このアプリのソースと、ターミナル

## 3. Google OAuth（Auth.js）

1. Google Cloud Console でプロジェクトを開き、OAuth 同意画面を設定する（テスト利用者を自分のアカウントに含める）。
2. 「認証情報」から OAuth クライアント ID（種類: Web アプリケーション）を作る。
3. 承認済みのリダイレクト URI に、開発時は例えば次を追加する（ポートは実際の `npm run dev` に合わせる）。

   ```text
   http://localhost:3000/api/auth/callback/google
   ```

4. クライアント ID とクライアント シークレットを控える（値はリポジトリに書かない）。

## 4. Cloudflare D1 / R2

1. Cloudflare ダッシュボードで、共有専用に使う D1 データベースを作成し、Database ID を控える。
2. R2 バケットを作成し、S3 互換のエンドポイント・アクセスキー ID・シークレットアクセスキーを控える。
3. D1 を操作できる API トークンと、Account ID を控える（イラスト用トークンと分けて発行する）。
4. 新規の共有用 D1 で、データベース名と ID を照合し、システム管理の表を除いて空であることを確認する。空の D1 に限り、[share-base.sql](./share-base.sql) を一度だけ実行して基本3表（`shared_maps` / `share_revisions` / `share_links`）を作成する。既存の D1 ではこの SQL を実行しない。スキーマの正本は設計書 §5.1。
   - **`shared_maps`**: `(owner_user_id, local_map_id)` に **UNIQUE** を付ける（二重共有・孤児リンク防止。アプリ側でも拒否する）。
   - **`owner_user_id`**: Auth.js の Google `sub` をそのまま格納する **不透明な文字列**。Phase 37 では `users` への **FOREIGN KEY は付けない**（OAuth 成功時の D1 `users` upsert も行わない）。`users` テーブルは将来のプロフィール紐付け用の論理枠であり、作成は任意。
   - 基本3表の作成直後に §4.5 の索引を追加し、§4.5.4 で確認する。新規の D1 でも必須。
   - 続いて §4.1〜§4.1c のコメント・通知関連の表、[メール制限](./share-email-limit.sql)、§4.2 の権限制約の確認、§4.3 の共同編集用の列と表の順に進める。新規の D1 では既存環境用の移行を省く。最後にバックアップを取得し、[共有件数制限の導入と復旧](#共有件数制限の導入と復旧129)の手順に従う。

### 4.1 Phase 38: コメント用テーブルの追加

コメント機能（Phase 38）を使うには、Phase 37 のテーブルに加えて、コメント用の 2 つのテーブルを D1 に作ります。リポジトリにマイグレーションを実行する仕組みは無いので、Cloudflare ダッシュボードの D1 コンソールで次の SQL を実行します。

- **実行する前に、コンソールで開いているデータベースの名前が共有用の D1 であることを確かめてください。**
- 既存のテーブル（`shared_maps` / `share_revisions` / `share_links`）は変更しません（`share_links` の CHECK 制約だけは、下の 4.2 の手順で確かめます）。
- FOREIGN KEY は Phase 37 と同じく付けません。削除の順番はアプリが守ります。

```sql
CREATE TABLE share_comment_threads (
  id TEXT PRIMARY KEY,
  shared_map_id TEXT NOT NULL,
  node_id INTEGER NOT NULL,
  node_label_snapshot TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'resolved')),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_by_user_id TEXT,
  resolved_by_name TEXT,
  resolved_at TEXT,
  CHECK (
    (status = 'open' AND resolved_by_user_id IS NULL AND resolved_by_name IS NULL AND resolved_at IS NULL)
    OR (status = 'resolved' AND resolved_by_user_id IS NOT NULL AND resolved_by_name IS NOT NULL AND resolved_at IS NOT NULL)
  )
);
CREATE INDEX idx_share_comment_threads_map ON share_comment_threads (shared_map_id, created_at);

CREATE TABLE share_comments (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  shared_map_id TEXT NOT NULL,
  author_user_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_share_comments_thread ON share_comments (thread_id, created_at);
CREATE INDEX idx_share_comments_map ON share_comments (shared_map_id);
```

このテーブルを作る前にコメント API を呼ぶと、D1 がエラーを返し（API は 502 `storage-error`）、コメントの一覧は「コメントを読み込めませんでした。」、投稿などの操作は「コメントの操作に失敗しました。」と固定文言で失敗します。マップの閲覧と共有の既存機能は影響を受けません。共有解除は、コメント用テーブルが無いこと（`no such table`）だけを許容して最後まで進みます。

### 4.1a Phase 38: 通知用テーブルの追加（候補098）

変更通知・メンション（候補098）を使うには、コメント用テーブルに加えて `share_notifications` を同じ共有用 D1 に作ります。リポジトリにマイグレーションを実行する仕組みは無いので、Cloudflare ダッシュボードの D1 コンソールで次の SQL を実行します。

- **実行する前に、コンソールで開いているデータベースの名前が共有用の D1 であることを確かめてください。**
- 既存のテーブル（`shared_maps` / `share_revisions` / `share_links` / `share_comment_threads` / `share_comments`）は変更しません。
- FOREIGN KEY は付けません。共有解除時にアプリが `shared_map_id` で DELETE します（テーブルが無いこと＝`no such table` だけを許容）。

```sql
CREATE TABLE share_notifications (
  id TEXT PRIMARY KEY,
  shared_map_id TEXT NOT NULL,
  recipient_user_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('reply', 'resolve', 'reopen', 'mention')),
  thread_id TEXT NOT NULL,
  comment_id TEXT,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX idx_share_notifications_recipient
  ON share_notifications (recipient_user_id, shared_map_id, created_at);
CREATE INDEX idx_share_notifications_map
  ON share_notifications (shared_map_id);
```

- `recipient_user_id` / `actor_user_id` は Google `sub`（サーバー内のみ。API 応答には出さない）。
- `actor_name` は行為時点の表示名スナップショット。
- `summary` は UI 用の固定日本語テンプレと短い抜粋（UTF-16 で最大 120）。
- `comment_id` は reply / mention で必須、resolve / reopen では NULL。
- 上限は `(recipient_user_id, shared_map_id)` ごとに 500 件（INSERT 後に古い行から削る）。

このテーブルを作る前にコメントを投稿・返信・解決すると、通知行の INSERT が失敗し、コメント側も補償削除されて 502 `storage-error` になります（通知だけ残す／落とすことはしません）。一覧の取得はテーブル未作成でも失敗します。コメント用テーブルだけの環境では、共有解除はこれまでどおり成功します（通知テーブルの `no such table` も許容）。

### 4.1b Phase 38: 通知メール宛先テーブルの追加（#89）

コメント通知のメール配信（#89）を使うには、同じ共有用 D1 に `share_user_emails` を作ります。リポジトリにマイグレーションを実行する仕組みは無いので、Cloudflare ダッシュボードの D1 コンソールで次の SQL を実行します。

- **実行する前に、コンソールで開いているデータベースの名前が共有用の D1 であることを確かめてください。**
- 既存のテーブルは変更しません。
- FOREIGN KEY は付けません。`user_id` は Google `sub`（サーバー内のみ。API 応答には出さない）。
- **共有解除ではこのテーブルを消しません**（ユーザー単位の宛先のため。`share_notifications` だけマップ単位で DELETE）。

```sql
CREATE TABLE share_user_emails (
  user_id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

- 通知先にはサーバーが取得済みの Auth.js セッションの `email` だけを使います。ログインしただけでは保存されません。リクエスト本文の `email` は通知先に使いません。
- 所有者がマップやリンクを操作するときは、所有者のレート制限を通過してから保存します。コメント・通知・通知設定では読み取りの制限とアクセス確認を通過し、コメントを書き込む場合は利用者別と IP 別の制限も通過してから保存します。本文の検証や操作はその後です。
- HTTP 429 で拒否したときは宛先を保存する SQL を発行しません。保存時は D1 で UPSERT を 1 回実行し、初回とアドレス変更時に `email` と `updated_at` を記録します。アドレスが完全に一致する場合は行を更新しません（#214）。既存のテーブルに変更は不要です。
- テーブルがない場合など、保存に失敗しても共有操作やコメント・アプリ内通知の成否は変わりません。次に上記の条件を満たすリクエストで再試行します。
- メール送信そのものは下の `EMAIL_*` が揃っているときだけ有効です（未設定時はアプリ内通知のみ）。

新規・既存環境とも、メール配信を使う場合は新版への切り替え前に同じ D1 コンソールで [share-email-limit.sql](./share-email-limit.sql) を実行してください（#136）。テーブル未作成・予約失敗時はアプリ内通知のみ届きます。宛先の前後空白を除き小文字にした値の SHA-256 と直近3回の予約時刻を保存します。全マップ・通知種別を通じて同じ宛先への送信は直近600秒に3通までです。超過分は再送せず、送信に失敗しても枠は消費します。

### 4.1c Phase 38: 通知配信設定テーブルの追加（#90）

コメント通知のミュート・配信設定（#90）を使うには、同じ共有用 D1 に `share_notification_prefs` を作ります。リポジトリにマイグレーションを実行する仕組みは無いので、Cloudflare ダッシュボードの D1 コンソールで次の SQL を実行します。

- **実行する前に、コンソールで開いているデータベースの名前が共有用の D1 であることを確かめてください。**
- 既存のテーブルは変更しません。
- FOREIGN KEY は付けません。`user_id` は Google `sub`（サーバー内のみ。API 応答には出さない）。
- **共有解除ではこのテーブルを消しません**（ユーザー単位の prefs のため。`share_notifications` だけマップ単位で DELETE。`share_user_emails` と同方針）。
- INTEGER 列は 0/1。行が無いときはすべて「配信する」扱い（`muted_all=0`、他は 1）。

```sql
CREATE TABLE share_notification_prefs (
  user_id TEXT PRIMARY KEY NOT NULL,
  muted_all INTEGER NOT NULL DEFAULT 0,
  email_enabled INTEGER NOT NULL DEFAULT 1,
  reply_enabled INTEGER NOT NULL DEFAULT 1,
  resolve_enabled INTEGER NOT NULL DEFAULT 1,
  reopen_enabled INTEGER NOT NULL DEFAULT 1,
  mention_enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
```

- 認証済みリクエストで自分の prefs だけ GET／PATCH できます（リクエスト本文に email／`sub` は受理しません。boolean のみ）。
- テーブルが無い・読取に失敗しても、配信判定は **配信する側**に倒します（黙ってミュートしません）。GET／PATCH の失敗は `storage-error` 等で返します。
- ダイジェスト・配信頻度の列は作りません（即時のみ）。

### 4.2 既存の `share_links` の定義を確かめる

Phase 37 には DDL の正本が無かったため、`share_links.permission` に `'comment'` を拒む CHECK 制約（例: `CHECK (permission = 'view')`）を付けている場合があります。その場合、コメントリンクの発行が失敗します（API は 502 `storage-error`）。次の手順で確かめ、必要なら作り直します。

作業中は開発サーバー（アプリ）を止め、共有の操作（共有の開始・更新・リンクの発行・失効・再発行・共有解除）をしないでください。作業中に `share_links` へ書き込まれると、手順 5 の件数が合わなくなったり、行が失われたりします。

1. 作業前に D1 のデータをエクスポートして退避する。Cloudflare 公式の手段（Wrangler の `wrangler d1 export`）を使うか、D1 の Time Travel で戻せる復元点があることを確かめておく（使い方は Cloudflare の公式ドキュメントで確かめる）。
2. 次を実行し、表示された `CREATE TABLE` 文を控える。`permission` に `'comment'` を拒む CHECK が無ければ、ここで終わり（作り直しは不要）。

   ```sql
   SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'share_links';
   ```

3. 次を実行し、既存のインデックスの `CREATE INDEX` 文を控える。`share_links` 上の 2 本（`idx_share_links_token_hash` と `idx_share_links_shared_map_id`）を含む。

   ```sql
   SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'share_links' AND sql IS NOT NULL;
   ```

4. 手順 2 で控えた文をコピーし、テーブル名を `share_links_new` に、CHECK だけを `CHECK (permission IN ('view', 'comment', 'edit'))` に直して実行する（他の列・制約は変えない。Phase 38 時点で `view`/`comment` だけにしている場合も、Phase 39 では `'edit'` を追加する）。
5. 次を実行し、2 つの `COUNT(*)` が一致することを確かめる。手順 4 の `CREATE TABLE` か、この `INSERT` がエラーになった、または件数が一致しない場合は、`DROP TABLE share_links_new;` で戻して中止する（`share_links` はまだ変えていない）。

   ```sql
   INSERT INTO share_links_new SELECT * FROM share_links;
   SELECT COUNT(*) FROM share_links;
   SELECT COUNT(*) FROM share_links_new;
   ```

6. 古いテーブルを消し、新しいテーブルの名前を戻す。

   ```sql
   DROP TABLE share_links;
   ALTER TABLE share_links_new RENAME TO share_links;
   ```

7. 手順 3 で控えた `CREATE INDEX` 文をそのまま実行して、インデックスを作り直す。作り直し対象に `idx_share_links_token_hash`（UNIQUE）と `idx_share_links_shared_map_id` を含める。作り直したあとに、§4.5.1 の `SELECT` で 3 本の索引がそろっていることを確かめる。不足があれば、§4.5 を 4.5.1 から進める。
8. 手順 2 の `SELECT` をもう一度実行し、CHECK が `CHECK (permission IN ('view', 'comment', 'edit'))` に直っていることを確かめる。

公式ドキュメントの URL は検索結果や他人のメッセージからたどらず、Cloudflare / Google の公式サイトのトップから進んでください。

### 4.3 Phase 39: 共同編集用テーブルの追加

共同編集（Phase 39）を使うには、次の 2 つのテーブルを共有用の D1 に作ります。リポジトリにマイグレーションを実行する仕組みは無いので、Cloudflare ダッシュボードの D1 コンソールで実行します。

- **実行する前に、コンソールで開いているデータベースの名前が共有用の D1 であることを確かめてください。**
- FOREIGN KEY は付けません。削除の順番はアプリが守ります。

```sql
ALTER TABLE shared_maps ADD COLUMN collab_closing INTEGER NOT NULL DEFAULT 0;

CREATE TABLE collab_sessions (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  local_map_id TEXT NOT NULL,
  shared_map_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('creating', 'active', 'ended', 'failed')),
  artifact_r2_key TEXT,
  disconnect_pending INTEGER NOT NULL DEFAULT 0,
  room_purged INTEGER NOT NULL DEFAULT 0,
  artifact_confirmed_observed_at TEXT,
  created_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE INDEX idx_collab_sessions_shared_active
  ON collab_sessions (shared_map_id, status, created_at);
CREATE INDEX idx_collab_sessions_owner_local
  ON collab_sessions (owner_user_id, local_map_id, status);

CREATE TABLE collab_participants (
  session_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (session_id, user_id)
);
CREATE INDEX idx_collab_participants_session
  ON collab_participants (session_id, joined_at);
```

#### 既存の共同編集環境の移行（#127）

新規構築で上の SQL を実行済みの場合は不要です。旧環境では参加・開始・再接続を停止し、稼働中の全セッションを保存して終了します。作成中の行や未保存の編集が残っていないことを確認し、最後の旧チケット発行から有効期限（60 秒）が過ぎてから、次の SQL を一度だけ実行してください。

```sql
ALTER TABLE shared_maps ADD COLUMN collab_closing INTEGER NOT NULL DEFAULT 0;
ALTER TABLE collab_sessions ADD COLUMN disconnect_pending INTEGER NOT NULL DEFAULT 0;
```

Worker、Next の順で更新し、両方の更新後に利用を再開します。共同編集を導入していない環境では移行不要です。

#### 既存の共同編集環境に削除用の列を追加する（かんばん #230）

既存の `collab_sessions` に以下の列が無い場合、それぞれ対応する SQL を一度だけ実行してください。新規構築で上の `CREATE TABLE` を実行済みの場合は不要です。

```sql
ALTER TABLE collab_sessions ADD COLUMN room_purged INTEGER NOT NULL DEFAULT 0;
```

```sql
ALTER TABLE collab_sessions ADD COLUMN artifact_confirmed_observed_at TEXT;
```

D1 の列の追加、Worker、Next の順で更新します。利用を止める必要はありません。列が無いまま Next を更新しても開始と終了は動きます。`room_purged` が無い場合、終了したルームの文書を消せても、D1 に記録できず文書の削除を再試行できません。いずれかの列が無い場合、古い成果物は自動削除されません。失敗は `collab-cleanup-failed` として記録されます。列を追加すると、所有者が次に開始・終了したときに後処理が再開します。

共同編集の終了時には、除外前の Yjs 更新データを R2 の `collab/<セッションID>/end-<UUID>.ydoc`（TTL 退避では `ttl-<UUID>.ydoc`）に保存し、同じ原本で切断時の変更を検査します。

1. 一部のノードを除外した場合は、所有者が件数を確認します。共有解除後や TTL 退避後に取り込む場合は、同じマップで現在の内容を必要に応じて書き出し、「成果物から再開」で置き換えを確認します。最新の終了済み成果物から正常なノードを取り込みます。R2 の原本は、新しい成果物に置き換えられた後、[自動で削除される](#終了したルームの文書と古い成果物の削除)まで残ります。
2. 全件不正（`invalid-document` と除外件数）の場合、終了処理は原本を `collab/<セッションID>/invalid.ydoc` に退避し、前回の成果物を維持します。再試行では同じ退避先を使います。退避原本は「成果物から再開」の対象外です。管理者は再試行前に退避原本のコピーを保全し、所有者と手元のバックアップを確認してください。ノード内容はログに残さないでください。

共有解除を開始すると `collab_closing = 1` となり、新規開始を止めます。途中で失敗した場合もこの制限を保持するため、所有者が同じ共有解除を再実行してください。`disconnect_pending = 1` は保存済みで切断未確認です。成果物や行を手動で削除せず、通常終了なら同じセッションの終了、共有解除なら共有解除を再試行してください。

### 4.4 Phase 39: Durable Object（`collab-worker/`）と鍵の共有

Yjs の常時接続はリポジトリルートの `collab-worker/`（Cloudflare Worker + Durable Object）が担います。Next.js の CollabAPI と **同じ秘密** を Worker 側にも置く必要があります。

1. `collab-worker` で依存関係を入れる。今回の切替には下記の「接続前認証の切替」を適用する。

   ```bash
   cd collab-worker
   npm ci
   ```

2. Worker に次の秘密を設定する（値はリポジトリ・ログ・画面共有に出さない）。

   | Worker 秘密 | Next（`.env.local`） | 意味 |
   |-------------|----------------------|------|
   | `TICKET_SECRET` | `CF_COLLAB_TICKET_SECRET` | 参加チケットの署名・検証。**両方で同じ値・32 文字以上** |
   | `SERVICE_SECRET` | `CF_COLLAB_SERVICE_SECRET` | Next → Worker の管理 API と、Worker → Next の呼び出しの共有秘密。**両方で同じ値・32 文字以上** |

   秘密は `openssl rand -base64 32`（44 文字。`-hex 32` は 64 文字）で作る。前後の空白を除いた長さが 32 文字未満だと、Worker も Next も、その秘密を未設定と同じに扱って共同編集を止める（短い秘密を受け入れる経路は無い）。2 つの秘密は別の値にし、`AUTH_SECRET`・`CF_SHARE_TOKEN_SECRET` とも別にする。値の前後に改行や空白を入れない。文字種・エントロピーの検査はしないので、人が選んだ弱い 32 文字は防げない。

   ```bash
   npx wrangler secret put TICKET_SECRET
   npx wrangler secret put SERVICE_SECRET
   ```

3. Durable Object のバインディング名は `wrangler.toml` の `COLLAB_ROOM` と揃える（Next の `CF_COLLAB_DO_BINDING` に同じ名前を書く）。

   `CollabRoom` は SQLite 方式で作られ、保存方式は最初のデプロイの後に変えられない。理由と、key-value 方式で既にデプロイした環境の扱いは [README の「保存方式」](../../collab-worker/README.md#保存方式)を見る。

   Free プランの Durable Objects には次の上限がある（2026-12-26 に公式の料金ページで確認）。どの上限も、超えると操作が失敗することがある。利用が増えるときは Cloudflare の画面で使用量を確かめる。

   | 項目 | 上限 | 戻る時刻 |
   |------|------|----------|
   | リクエスト | 100,000 / 日 | 00:00 UTC |
   | 行の書き込み | 100,000 / 日 | 00:00 UTC |
   | 行の読み取り | 500 万 / 日 | 00:00 UTC |
   | 実行時間 | 13,000 GB 秒 / 日 | 00:00 UTC |
   | 保存量 | 合計 5 GB | 戻らない |

   - **行の書き込み**: 編集の差分 1 通の保存と alarm の設定を、それぞれ 1 行以上に数える。行の上限を超えると、戻るまでアカウント内のルームを起動できない。
   - **実行時間**: 接続中のルームは休止しない。128 MB で計算すると、全ルームの合計で 1 日約 28 時間分になる（見積もり。実測していない）。
   - **保存量**: 終了したルームの文書は[自動で消える](#終了したルームの文書と古い成果物の削除)が、消えないものもある。合計が 5 GB に近づいたら、残っている文書を確かめ、有料プランへの変更も検討する。
   - **共同編集セッションの開始上限（かんばん #208）**:
     - `localMapId`: 128 文字まで（Unicode コードポイント単位。共有側 `SHARE_LIMITS.localMapId` と同じ）。空文字・非文字列・超過は HTTP 400 `invalid-request`。
     - 所有者ごとの未終了セッション（`creating` / `active` / `disconnect_pending = 1`）: **5 件**まで（通常利用で複数マップを並行編集できる余裕を残しつつ、1 人による同時ルーム占有を防ぐ）。
     - 所有者ごとの直近 24 時間の開始数（`status` を問わず `failed` 行も含む）: **20 件**まで（開始失敗の連打を含む D1 行の急増を防ぐ）。
     - 所有者ごとの保持成果物数（`artifact_r2_key IS NOT NULL`）: **200 件**まで（1 人による保存量の無制限な増加を防ぐ）。開始時点の判定であるため、保持成果物 199 件・未終了 0 件の状態から未終了枠（5 件）のセッションを開始して全件終了した場合（並行・逐次を問わず）、終了処理でのデータ損失を避ける設計上、一時的・実体として最大 204 件（`200 + 5 - 1`）まで保持されることがある（205 件目の開始は拒否される）。
     - いずれの件数上限も開始時に D1 の単一 SQL で原子的に判定し、同時開始要求でも開始判定の上限を超過しない。超過時は HTTP 409 `quota-exceeded` を返し、画面に理由を表示する。
     - 保持成果物数の上限で開始できなかったときも、応答の後に[古い成果物を消す](#終了したルームの文書と古い成果物の削除)。消せるものがあれば、後でもう一度開始できる。マップごとの最新の成果物だけで 200 件に達した場合は、自動では解消しない（既知の制限）。
   - **空室の退避**: 1 日の上限を超えている間は、全員が切断した後の退避とルームの終了処理が進まないことがある。上限が戻っても D1 の `collab_sessions` に `status = 'active'` の行が残るときは、編集リンクを開き直して閉じ、5 分以上待つ（ルームが起動し、退避と終了がもう一度予約される。手順 5 の退避先の設定が必要）。画面を閉じた後は「終了」ボタンを使えない。未共有で開始したセッションは編集リンクで開けないため、所有者がログインした状態のアプリの画面から、本文なしの `POST /api/collab/sessions/<id>/end` を送る（[送信元の条件](#変更操作の送信元と本文形式)）。

4. ローカル開発では DO のメモリモックまたは `wrangler` ローカルを使えます。実 DO が無い環境の自動テストは、モック契約テストで固定します。

   - `wrangler dev`（`collab-worker` の `npm run dev`）でローカル実行する場合、ローカル用の秘密（`TICKET_SECRET`・`SERVICE_SECRET` など）は `collab-worker/.dev.vars`（環境別なら `collab-worker/.dev.vars.<環境名>`）に置く。
   - ルートの `.gitignore` で `collab-worker/` 直下の `.dev.vars*`（見本用の `collab-worker/.dev.vars.example` を除く。**現時点では未作成**）を除外しているため、秘密ファイルはコミットしない。将来 `.dev.vars.example` を作成する場合も、`.gitignore` の例外対象となるためダミー値または空欄のみを書き、実値を入れない。
   - ローカルの秘密には必ず本番とは別の値を使う（長さ・ペア一致・秘密同士を別値にする規則は手順 2 と同じで、本番の値をローカルへ持ち込まない）。

5. 全員切断 TTL 5 分後の成果物退避先を Worker に設定する（本番は推奨。未設定だとルームの終了処理の後も D1 が `active` のまま残り得る）。

   | Worker 変数 | Next | 意味 |
   |-------------|------|------|
   | `ARTIFACT_EVACUATE_URL` | `https://<app>/api/collab/evacuate` | TTL 退避 POST 先。`Authorization: Bearer SERVICE_SECRET` と `x-collab-session-id`。空 body は拒否（空文書で上書きしない） |
   | `PARTICIPANT_DROP_URL` | `https://<app>/api/collab/drop-participant` | 再接続猶予（120 秒）脱落時の D1 参加者削除。`Authorization: Bearer SERVICE_SECRET` と `x-collab-session-id` / `x-collab-user-id`。クライアント `leave` に依存しない |

   両 POST 先は全環境でユーザー名・パスワードを含まない HTTPS URL にする。localhost も例外なく HTTPS が必要。リダイレクトには追従しないため、最終 URL を指定する。未設定または不正な宛先には送信しない。退避先が無効なら成果物は Durable Object の storage に残り、取り出す API はない。参加者削除先が無効なら D1 への削除通知を省略し、ルームの参加枠は解放する。

   `CF_COLLAB_TICKET_SECRET`・`CF_SHARE_TOKEN_SECRET` が空のときに `AUTH_SECRET` を使うのは、`NODE_ENV` が `development` か `test` のとき（ローカル開発とテスト）だけ。本番では両方を必ず設定し、本番のホストで `NODE_ENV` を `development`・`test` にしない（フォールバックが効いてしまう）。未設定なら共有 API・共同編集 API は 503（`not-configured`）になる。Worker の `TICKET_SECRET` は `CF_COLLAB_TICKET_SECRET` と同一値にし、`AUTH_SECRET` と同じ値にしない。`AUTH_SECRET` へフォールバックした値にも、共同編集では 32 文字以上の最小長を課す（`NODE_ENV` で緩めない）。開発で `AUTH_SECRET` が 32 文字未満だと共同編集 API は 503 になり、Next のログに `collab-secret-too-short AUTH_SECRET` が 1 回出る。`CF_COLLAB_TICKET_SECRET` が短いまま設定されているときは `AUTH_SECRET` へは倒れず、ログの名前は `CF_COLLAB_TICKET_SECRET`。

   **移行の注意**（本番でフォールバックに頼っていた場合）

   - `CF_SHARE_TOKEN_SECRET` を設定せず `AUTH_SECRET` のフォールバックで動かしていた場合、デプロイ後は共有 API が 503 になる。`CF_SHARE_TOKEN_SECRET` を設定する。
     - 新しいランダムな値にすると、既存の閲覧リンク（トークンの keyed hash を D1 に保存している）は無効になる。既存のリンクを残したい場合は、暫定として、いったん今の `AUTH_SECRET` と同じ値を `CF_SHARE_TOKEN_SECRET` に設定し、後で必ず別のランダムな値へ変えてリンクを発行し直す（同じ値のままにしない）。どちらにするかは運用者が決める。
   - `CF_COLLAB_TICKET_SECRET` を設定していなかった場合、共同編集 API が 503 になる。共同編集は共有の設定（`CF_SHARE_TOKEN_SECRET` を含む）も必要なので、上の共有の移行も済ませる。新しいランダムな値を `CF_COLLAB_TICKET_SECRET` と Worker の `TICKET_SECRET` の両方に設定する。参加チケットは短命なので、値を変えても既存のデータには影響しない（接続中の参加者は再接続でチケットを取り直す）。Worker の `TICKET_SECRET` に `AUTH_SECRET` と同じ値を置いていた場合は、必ず新しい値へ変える。
   - 専用の秘密を設定してもデプロイ後に共有 API・共同編集 API が 503 のままなら、秘密が実行環境に届いているか、ほかの必須の env（`CF_SHARE_*`・`CF_COLLAB_WS_ORIGIN`）が揃っているかを確かめる。`NODE_ENV` が `development`・`test` 以外なら `AUTH_SECRET` へは倒れないので、専用の秘密が届いていなければ 503 になる。

#### 終了したルームの文書と古い成果物の削除

次の条件をすべて満たすものを、アプリが自動で消す（かんばん #230）。「終了確認済み」は、D1 の `collab_sessions` が `status = 'ended'`・`disconnect_pending = 0` で、`artifact_r2_key` がある行を指す。

| 対象 | 条件 | 消す時点 |
|------|------|----------|
| ルームの文書（Durable Object） | 終了確認済み。R2 に保存した内容との一致を Worker が確かめて終了した | 終了の確認の直後。失敗したら、所有者が次に共同編集を開始・終了したときに最大 5 件ずつ再試行する |
| 成果物（R2） | 終了確認済みで、ルームの文書を削除済み（`room_purged = 1`）。同じ所有者・同じマップに、より新しい終了確認済みの成果物があり、その終了時刻と後処理で初めて終了確認済みと記録した時刻の両方から 7 日を過ぎた | 所有者が共同編集を開始・終了したとき（保持成果物数の上限で開始できなかったときも含む）に最大 10 件ずつ |

後処理が終了確認済みの成果物を初めて検出した時刻は、D1 の `artifact_confirmed_observed_at` に記録します。旧版では `ended_at` に切断確認時刻が残らないため、移行後に初めて検出した時点からも 7 日間は前の成果物を保持します。

次のものは自動では消えない。

- マップごとの最新の成果物と、上の 7 日の猶予が過ぎていない成果物。7 日は、誤った内容で終了したときに管理者が前の成果物を R2 から取り出すための猶予
- R2 への保存を確かめずに終了したルームの文書（退避先が無いまま空室で終了した場合など）。Durable Object にしか文書が無いことがある
- `collab/<セッションID>/invalid.ydoc` と、D1 から参照されない R2 オブジェクト
- 所有者がその後一度も共同編集を開始・終了しない場合の、削除に失敗したルームの文書と古い成果物

文書を消したルームにも、終了の記録（約 12 KB）は残る。削除に失敗すると、Next のログに `collab-cleanup-failed`、Worker で失敗したときは Worker のログに `room-purge-failed` が出る。どちらも共同編集の終了の結果には影響しない。

**残りの確認**

文書が残っている終了確認済みのルームは、D1 コンソールで数える。

```sql
SELECT COUNT(*) AS unpurged_rooms FROM collab_sessions
WHERE status = 'ended' AND disconnect_pending = 0
  AND artifact_r2_key IS NOT NULL AND room_purged = 0;
```

**手動での削除**

所有者の次の利用を待たずに消すときは、1 件ずつ次の順に行う。

1. 対象のセッション ID を調べる。この結果に出た行だけを対象にする。

   ```sql
   SELECT id, ended_at FROM collab_sessions
   WHERE status = 'ended' AND disconnect_pending = 0
     AND artifact_r2_key IS NOT NULL AND room_purged = 0
   ORDER BY ended_at;
   ```

2. bash で Worker の管理 API を呼ぶ。`<Worker のホスト>` は `CF_COLLAB_WS_ORIGIN` のホストに、`<セッションID>` は手順 1 の ID に置き換える。`SERVICE_SECRET` は実行後の入力待ちに貼り付ける（画面には出ない）。コマンドに直接書くと、履歴やプロセス一覧に残る。

   ```bash
   (
     set +x
     worker_host='<Worker のホスト>'
     session_id='<セッションID>'
     read -rsp 'SERVICE_SECRET: ' service_secret && echo
     printf 'header = "Authorization: Bearer %s"\n' "$service_secret" |
       curl -q --config - --silent --show-error --proto '=https' --max-time 30 \
         --request POST --output /dev/null --write-out '%{http_code}\n' \
         "https://${worker_host}/rooms/${session_id}/purge"
   )
   ```

3. 表示された応答コードで分ける。

   | 応答 | 対応 |
   |------|------|
   | 204 | 文書を削除できた（削除済みの場合も同じ）。手順 4 へ進む |
   | 409 | R2 への保存を確かめた終了の記録が無く、何も消えていない。ルームの文書、成果物、D1 の行を**消さずに残す**。手順 4 は行わない |
   | 503 | 削除の途中で失敗した。同じ要求をやり直す |
   | そのほか | 手順 4 は行わない。401 は秘密の不一致、404 はセッション ID の誤りか、`purge` に対応していない古い Worker |

4. 204 を確かめた行だけ、削除済みにする。

   ```sql
   UPDATE collab_sessions SET room_purged = 1
   WHERE id = '<セッションID>' AND status = 'ended' AND disconnect_pending = 0
     AND artifact_r2_key IS NOT NULL;
   ```

   成果物の条件を満たせば、その行の古い成果物も、所有者の次の開始・終了時に消える。

#### 共同編集の秘密の最小長と更新手順（#118）

共同編集の共有秘密 2 組（`TICKET_SECRET`／`CF_COLLAB_TICKET_SECRET`、`SERVICE_SECRET`／`CF_COLLAB_SERVICE_SECRET`）は、前後の空白を除いて 32 文字以上でなければ使えない。短い秘密は未設定と同じに扱われ、共同編集が止まる（Worker は管理 API が 401・WebSocket の Upgrade が HTTP 403、Next は、チケットの秘密なら共同編集 API がすべて 503 `not-configured`、管理 API の秘密ならルームの操作がすべて失敗し、Worker からの呼び出しが 503）。**このルールを入れたコードは、運用者が本番の秘密を確認（または再生成）するまで、マージ・デプロイしない。**

秘密の値は、リポジトリ・ログ・チャット・画面共有に出さない。長さの確認も、値を表示せず長さだけを表示する。

**事前確認**

1. **今の長さを確かめる（できる範囲で）**。Worker の秘密は読み出せない（`npx wrangler secret list` は名前だけ）。Next の env は、ホスティング先の画面か、実行環境のシェルで `printf %s "$CF_COLLAB_TICKET_SECRET" | wc -c`（長さだけ）で確かめる。ホスティング先と方法はリポジトリからは分からないので、運用者が決める。Worker 側の長さは確かめられないので、**確認できなければ再生成する**。

**更新**（手順 2〜6）

2. **再生成する場合**。ペアごとに新しい値を 1 つ作り、**両側に同じ値**を入れる。チケット用と管理 API 用で別々に 1 回ずつ実行する。

   ```bash
   openssl rand -base64 32
   ```

   値の前後に改行や空白を入れない（貼り付けの末尾の改行に注意。Next と Worker で値が食い違う原因になる）。
3. **更新の順序**。ペアごとに、先に Next 側の新しい値を準備し（ホスティング先に設定する。反映の仕方は運用者が確認する）、次に Worker の秘密を更新し、すぐに Next を反映する。先にチケット、次に管理 API の順にする。**管理 API の秘密は、共同編集の参加者がいない時間帯に更新する**（手順 4 の退避の損失を避けるため）。

   ```bash
   cd collab-worker
   npx wrangler secret put TICKET_SECRET     # プロンプトに新しい値を貼る
   npx wrangler secret put SERVICE_SECRET
   ```

4. **食い違いの間に起きること**。
   - チケット: Next が発行した参加チケットを Worker が拒否し、新しい接続・再接続の Upgrade が HTTP 403 になる（チケットの有効期限は 60 秒）。すでに認証済みの接続には影響しない。両側が揃った後は、クライアントの再接続で回復する。
   - 管理 API: Next → Worker の `seed`・`export`・`connections`・`revoke-link`・`destroy-if-unchanged`・`purge` が 401 で失敗する（共同編集の開始・参加・終了と、セッション中の編集リンクの失効・共有解除、終了したルームの文書の削除が失敗する）。Worker → Next の参加者削除も 401 で失敗する。
   - **TTL 退避は、秘密が食い違う間は完了しません。** 最後の切断から 5 分後に Worker が Next に退避を依頼します。Bearer が一致しなければ 401、Next の鍵が未設定・32 文字未満なら 503 となります。退避できなかった Worker はルームを保持し、60 秒後に再試行します。Next は保存後に Worker へ比較付き切断を依頼し、その確認後に退避成功を返します。退避再送時は切断を再確認し、未確認のままなら 409 を返します。所有者が同じセッションの終了または共有解除で切断を再確認してください。
   - 緩和: 管理 API の秘密は参加者がいない時間帯に更新し、食い違いの時間を最短にする。参加者がいないことを確実に保証する手段は無い（事前の周知、利用の少ない時間帯、`wrangler tail` での接続の確認）。
5. **新しいコードのデプロイは、両側が 32 文字以上になってから**行う。(a) 両側の秘密を更新して反映、(b) 共同編集が動くことを確認（セッションの作成・参加・退避）、(c) Worker を `npm run deploy`、Next をホスティング先の手順でデプロイ、(d) もう一度確認。先に新しいコードを出すと、短い秘密のままの側で共同編集が止まる。Worker が短い `SERVICE_SECRET` のまま新しいコードになると、TTL 退避は Durable Object の storage にしか保存されず（取り出す API は無い）、編集が失われる。
6. **確認**。チケット秘密の不備は入口で理由を記録せず拒否するため、正常な画面から参加・再接続を試す。Worker の WebSocket の Upgrade が HTTP 403 になっていない、Next の `/api/collab/*` が 503 になっていない、Worker のログに `service-secret-too-short` が出ていない。Next のログに `collab-secret-too-short <変数名>` が出ていない。これらが確認できたら、運用者が下書きの Pull Request を解除してマージし、かんばんのカードの完了を判断する。

**障害時の復旧**

7. **本番が短い秘密のままデプロイされてしまった場合**。手がかりは、Worker のログの `service-secret-too-short`、Next の `collab-secret-too-short <変数名>`、共同編集 API の 503（管理 API の秘密が短いときは、開始の 502 `seed-failed`）、Worker の 401・403。復旧は 2 つの経路がある。
   - 経路 A（秘密を直す）: 両側に 32 文字以上の新しい値を入れる（ペアごとに同じ値。手順 2・3）。
   - 経路 B（コードを戻す）: Worker は `cd collab-worker && npx wrangler rollback`。Next は前のビルドを再デプロイする（ホスティング先は運用者が確認する）。**#178 より前の版へ Worker を戻すときは、先に共同編集の開始・参加・再接続を止め、全セッションを保存・終了する。** 旧版は差分の保存を読まないため、終了せずに戻すと最後の全体保存より後の編集が失われる（[ルームの文書の保存](../architecture/collaboration.md)）。秘密の不備で終了できない（Worker の管理 API が 401、Next が 503 `not-configured`、または Next の管理 API の秘密が使えずルームの操作が失敗する）ときは、経路 B を使わず経路 A だけで復旧する。経路 A の後に別の理由で戻すときは `npx wrangler rollback <version-id>` で戻す版を指定する（`secret put` も版を作るため、指定しないと秘密を直す前の版に戻る）。
   - 全セッションを終了できる場合、または戻す先が #178 以降の版の場合に限り、先に Worker のコードを戻して止血してから、経路 A で秘密を直し、新しいコードを出し直してよい。それ以外は経路 A だけを行う。どちらも両側を同じ値にする。

#### 参加チケットの一回利用への切替（#138）

1. メンテナンス中は全経路で参加・再接続の Upgrade とチケット発行（開始・再発行を含む）を停止する。
2. Next.js を更新し、旧 Worker が受理できた最後のチケットの発行から 60 秒以上経過してから Worker を更新する。旧 Worker が受理したチケットの使用履歴は新 Worker に引き継がれない。
3. 全経路の更新を確認してから発行・参加・再接続を再開する。新券での接続が成功し、同じ券の再提示が HTTP 401 になることを確認する。ヘッダーや本文は記録しない。

#### 接続前認証の切替（#130）

1. Worker の `wrangler.toml` の `[vars]` 例を有効にし、`COLLAB_ALLOWED_ORIGINS` にブラウザで開く画面の Origin をカンマ区切りで指定する。開発例は `http://localhost:3000`。本番には本番用だけを登録する。ブラウザの `location.origin` と完全一致させる。末尾のスラッシュ、パス、ワイルドカード、空要素は不可。未設定または1件でも不正なら全 Upgrade を拒否する。
2. Cloudflare、プロキシ、監視ツールのログ・トレースでリクエストヘッダーとフレーム本文の収集を無効にする。特に `Sec-WebSocket-Protocol` と `Authorization` を保存しない。チケットを URL に付けず、検証でも HAR やリクエスト全体を共有しない。
3. Cloudflare の対象ゾーンで Worker を通すプロキシ済みホストに WAF のレート制限ルールを作る。対象はそのホストの GET でパスが `/collab/` から始まるリクエスト。送信元 IP ごとに集計し、例として10秒間に30件を超えたら10秒間 Block する。契約で使える期間と共有 IP からの再接続量に合わせて調整する。`/rooms/` は対象外。
   - `collab-worker/wrangler.toml` のトップレベルで `workers_dev = false`・`preview_urls = false` を明示しており、デプロイ時にゾーン外の `workers.dev` やプレビュー URL が意図せず有効化されないようにしている（かんばん #211）。
   - 本番の経路（プロキシ済みゾーンの `routes` または Custom Domain）は公開先と本番デプロイ（かんばん #204・#206）の確定後に設定し、Next の接続先も WAF レート制限の対象ホストに揃える。
   - 試験デプロイで一時的に `workers.dev` を使う必要がある場合は、本番のトップレベル設定を書き換えず、別の Worker 名の `[env.<環境名>]` または別の設定ファイルへ分離する。本番の秘密・データと分け、`COLLAB_ALLOWED_ORIGINS` も試験用 Origin に限定したうえで、`--env` / `--config` を明示して本番 Worker を上書きしないようにし、試験終了後に試験用 Worker を削除する（`preview_urls` は試験時も不要なら `false` のまま維持する）。
4. 検証環境で同一 IP からチケットなしの Upgrade を試し、通常の 403 がしきい値超過後に 429 になり、制限解除後に 403 に戻ることを確認する。Cloudflare のイベントで該当ルールの発動を確認し、ルームの待ち枠による 429 と区別する。ログにヘッダー値が残っていないことも確認する。
5. 旧セッションの保存・終了後、メンテナンス中に許可リスト、Worker、Next（ブラウザ配信分を含む）を一緒に切り替える。旧画面は接続・再接続できないため再読み込みを案内する。許可した画面で参加と通信復旧時の再接続が成功し、選択プロトコルが `dmm-v1` だけになること、許可外の Origin は 403 になることを確認して再開する。戻す場合も停止中に両方のビルドと設定を戻す。

### 4.5 既存／新規 D1 への索引追加（#116）

トークン解決（`share_links.token_hash`）とマップ単位のリンク／リビジョン参照（`shared_map_id`）向けの索引です。`idx_share_links_token_hash` は探索加速に加え同一ハッシュ二重行を拒否する一意制約です。他 2 本は探索加速のみです。リポジトリにマイグレーションを実行する仕組みは無いので、共有用の**本番 D1**へ手動で SQL を実行します（Phase 38 コメント表と同じ運用）。

新規に作った D1 にも、この索引が必要です。新規の D1 では 4.5.1 が 0 行を返すので、4.5.2 → 4.5.3 → 4.5.4 の順に実行してください。開始前に、4.5.5 で実行手段を決めておいてください。

- **実行する前に、共有用の本番 D1 であることを、`CF_SHARE_D1_DATABASE_ID` とダッシュボードの Database ID の照合で確認してください。** イラスト用・別用途の D1 には実行しないでください。
- 既存のテーブル定義は変更しません。FOREIGN KEY は付けません。`IF NOT EXISTS` は付けません。同名がある索引は作り直さない・DROP しません。
- **書き込み停止**（次のとおり）。
  - 条件: 4.5.1 で不足があり、CREATE が必要なときだけ。3 行そろって意味一致なら停止は不要です。
  - 開始: 4.5.2 の重複確認の直前。
  - 終了: 4.5.4 の確認 SELECT の後。
  - 止める操作: 共有の開始・更新、リンクの発行・失効・再発行、共有解除。
  - 止める手段: 共有 API の書き込みだけを止める専用のスイッチはありません。利用の無い時間帯に実施するか、利用者へ告知して共有の操作を控えてもらってください。共有の設定（`CF_SHARE_*`）を外して全共有 API を 503 にする方法もありますが、閲覧も止まり、再デプロイが要るので、通常は使いません。
  - 止めきれなかった場合: 重複確認から CREATE までの間に、同じ `token_hash` の行が増える書き込みが入ると、UNIQUE 索引の作成が失敗します（行は消えません）。その場合は 4.5.1 からやり直してください。重複を作らない書き込みは、索引の作成に影響しません。
  - 中止したときの解除: 4.5.1 の意味不一致、4.5.2 の重複、4.5.5 の手順 3（実行手段なし）で止めた場合は、索引を 1 本も作っていなければ、その時点で解除してかまいません。作成の途中で止めた場合は、4.5.3 のとおり、やり直しが終わるまで解除しません。
  - 「CREATE の実行中だけ」止めるのでは足りません。上の開始から終了まで止めてください。
- 重複確認で 1 行でもあれば **3 本とも作らない**でください（非 UNIQUE も進めない）。自動削除はしません。

#### 4.5.1 既存索引の有無

```sql
SELECT name, sql
FROM sqlite_master
WHERE type = 'index'
  AND name IN (
    'idx_share_links_token_hash',
    'idx_share_links_shared_map_id',
    'idx_share_revisions_shared_map_id'
  )
ORDER BY name;
```

結果の解釈:

- **判定の順序:** まず「同名だが意味不一致」が無いかを調べます。1 本でもあれば、返った行数に関係なく停止します（3 本とも触らない）。意味不一致が無いときだけ、下の「3 行かつ意味一致」「0〜2 行」で分岐します。
- **3 行かつ意味一致**（`idx_share_links_token_hash` は表 `share_links`・列 `token_hash`・`sql` に `UNIQUE` を含む。`idx_share_links_shared_map_id` は表 `share_links`・列 `shared_map_id`・`UNIQUE` を含まない。`idx_share_revisions_shared_map_id` は表 `share_revisions`・列 `shared_map_id`・`UNIQUE` を含まない。空白・改行の文字完全一致は要求しない）→ 作成不要。4.5.2〜4.5.3 をスキップし、書き込み停止も不要。4.5.4（再確認）または証拠記録へ進む。
- **0〜2 行**（不足分のみ後で作成）→ 4.5.2 へ。
- **同名だが意味不一致**（1 本でもあれば、行数に関係なくこれを優先）→ DROP せず停止する。3 本とも触らない。

#### 4.5.2 UNIQUE 前の重複確認

**0 行必須**。1 行でもあれば **3 本とも作らない**（4.5.1 で作成スキップした場合は実行しない）。

```sql
SELECT token_hash, COUNT(*) AS c
FROM share_links
GROUP BY token_hash
HAVING c > 1;
```

失効済み（`revoked_at` が入っている）の行も重複に数える。UNIQUE 索引は失効済みの行にも掛かるため。重複が見つかっても行を自動で削除しない。どの行を残すかは運用で判断し、解消してから 4.5.1 からやり直す。

#### 4.5.3 索引の作成

未作成の索引だけ実行する（4.5.2 が 0 行のときのみ）。

```sql
CREATE UNIQUE INDEX idx_share_links_token_hash
  ON share_links (token_hash);
CREATE INDEX idx_share_links_shared_map_id
  ON share_links (shared_map_id);
CREATE INDEX idx_share_revisions_shared_map_id
  ON share_revisions (shared_map_id);
```

途中の 1 文が失敗した場合（1 文ずつ実行すると、先に成功した索引だけが残る）は、4.5.1 からやり直す。作成済みの索引は、意味一致ならそのまま残して作成をスキップする。`DROP INDEX` はしない。やり直しが終わるまで、書き込み停止を解除しない。

#### 4.5.4 適用後の確認

4.5.1 と同じ SELECT を再実行し、3 行かつ意味一致（`idx_share_links_token_hash` の `sql` に `UNIQUE`・他 2 つは非 UNIQUE・表と列が正）であることを確かめる。文字完全一致は要求しない。この結果（`name` / `sql` のみ）がカード完了の証拠になる。

#### 4.5.5 実行手段

1. **優先:** Wrangler でリモートの共有用本番 D1 に実行できる場合。先にダッシュボード等で **Database 名と `CF_SHARE_D1_DATABASE_ID` の対応**を確認する。位置引数には名前を渡す（ID を名前スロットへ渡さない）。公式に `--database-id`（または同等）が使える場合のみ ID 指定でよい。例（`<DATABASE_NAME>` は対応確認済みの名前。秘密をコマンド履歴に残さない）:

```bash
npx wrangler d1 execute <DATABASE_NAME> --remote --command "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND name IN ('idx_share_links_token_hash', 'idx_share_links_shared_map_id', 'idx_share_revisions_shared_map_id') ORDER BY name;"
```

CREATE も `--command` で 1 文ずつ。`collab-worker/wrangler.toml` は共有 D1 のバインディング正本ではない。共有 D1 用設定が無いときはダッシュボードを使う。

2. **代替:** Cloudflare ダッシュボードの D1 コンソールで実行する。開いている DB の ID が `CF_SHARE_D1_DATABASE_ID` と一致することを先に確かめる。分岐は 4.5.1 と同じ: **3 行・意味一致なら 4.5.2〜4.5.3 をスキップ**（書き込み停止も不要）し 4.5.4 へ。不足があるときだけ 4.5.1 → 4.5.2 → 4.5.3 → 4.5.4。

3. wrangler もダッシュボードも使えない（認証・権限・到達不能）場合は 3 本とも作らず停止し、未完了として報告する。

## 5. `.env.local` の作り方

値は `client/.env.local` に書きます。見本の変数名は `client/.env.example` と一致させます。

1. `client` ディレクトリで、`.env.local` があるかを確かめます。

   ```bash
   cd client
   test -f .env.local && echo exists
   ```

2. `exists` と出なければ、見本をコピーします。

   ```bash
   cp .env.example .env.local
   ```

   **`exists` と出たら `cp` を実行しないでください**（既存のイラスト／AI 支援のキーを消します）。その場合は `.env.example` の「共有（Phase 37）」「コメント通知メール（Phase 38 / #89）」「共同編集（Phase 39）」の節を既存の `.env.local` へ追記します。

3. 次の変数に値を入れます（空欄のままでは共有 API は 503 になります）。

   | 変数 | 意味 |
   |------|------|
   | `AUTH_SECRET` | Auth.js のセッション署名用（十分な長さの乱数） |
   | `AUTH_GOOGLE_ID` | Google OAuth クライアント ID |
   | `AUTH_GOOGLE_SECRET` | Google OAuth クライアント シークレット |
   | `CF_SHARE_ACCOUNT_ID` | Cloudflare Account ID（共有用） |
   | `CF_SHARE_API_TOKEN` | D1 等を叩く API トークン（共有用） |
   | `CF_SHARE_D1_DATABASE_ID` | D1 Database ID |
   | `CF_SHARE_R2_ACCESS_KEY_ID` | R2 アクセスキー ID |
   | `CF_SHARE_R2_SECRET_ACCESS_KEY` | R2 シークレット |
   | `CF_SHARE_R2_BUCKET` | R2 バケット名 |
   | `CF_SHARE_R2_ENDPOINT` | R2 の S3 互換エンドポイント URL |
   | `CF_SHARE_TOKEN_SECRET` | 閲覧トークンの keyed hash 用。**本番では必須**（空のとき `AUTH_SECRET` を使うのは開発とテストだけ） |
   | `CF_SHARE_PUBLIC_ORIGIN` | 共有リンク（発行 URL）の origin（優先）。無ければ `AUTH_URL` → `NEXT_PUBLIC_APP_URL` → リクエスト origin。 |

   通知メールには共有リンク、トークン、投稿者名、コメントの抜粋、マップ情報を含めません。リンク失効後も過去の参加者に通知が届く場合があります。

4. コメント通知メール（Phase 38 / #89）を送るときは、続けて次も入れます（名前の見本は `client/.env.example`。値はリポジトリに書かない）。空のままでもアプリ内通知は動きます（メールだけ skip）。

   | 変数 | 意味 |
   |------|------|
   | `EMAIL_RESEND_API_KEY` | Resend API キー。空なら送信しない |
   | `EMAIL_FROM` | 送信元（Resend で許可した From）。空なら送信しない |
   | `EMAIL_ENABLED` | `true` / `false`。未設定時はキーと From の有無で判定。`false` なら送信しない |

5. 共同編集（Phase 39）を使うときは、続けて次も入れます（名前の見本は `client/.env.example`。値はリポジトリに書かない）。

   | 変数 | 意味 |
   |------|------|
   | `CF_COLLAB_TICKET_SECRET` | 参加チケット署名。**本番では必須**（空のとき `AUTH_SECRET` を使うのは開発とテストだけ）。Worker の `TICKET_SECRET` と同一。**32 文字以上**（短いと未設定と同じ。詳細は 4.4 節） |
   | `CF_COLLAB_WS_ORIGIN` | 発行する `wsUrl` の origin 正本（`x-forwarded-host` は使わない）。画面の CSP（Report-Only）の `connect-src` にもこの origin を使う。ホストが IPv6 リテラルや `_` を含む場合は `connect-src` に足されず、違反が報告される（強制の CSP へ切り替えた後は接続できなくなる） |
   | `CF_COLLAB_DO_BINDING` | Durable Object バインディング名（Worker の `COLLAB_ROOM` と揃える） |
   | `CF_COLLAB_SERVICE_SECRET` | Next → collab-worker の管理 API と、collab-worker → Next の呼び出しの共有秘密。Worker の `SERVICE_SECRET` と同一。**32 文字以上**（短いと未設定と同じ。詳細は 4.4 節） |

   `CF_COLLAB_WS_ORIGIN` には `wss://` または `https://` を使う。`ws://` と `http://` は `NODE_ENV` が `development`・`test` の場合か、解析後の hostname が `localhost` と完全一致する場合だけ許可する。本番や環境不明時の `127.0.0.1` は例外に含まれない。資格情報付きや解析できない URL など、不正な設定では共同編集 API が 503 を返し、共有側の切断要求も送信しない。管理 API は検証済みの origin から送信先を組み立て、リダイレクトに追従しない。

6. 公開するときは、`TRUSTED_IP_HEADER`（`x-forwarded-for` にするときは必要に応じて `TRUSTED_PROXY_HOPS` も）を入れます（名前の見本は `client/.env.example`）。ローカルでは空のままでかまいません（全員が 1 つのレート制限の枠を共有します）。値は経路によって違うので、`docs/specifications/api.md` の 7.3 節の表を見て決めます。

   アプリへの直接接続を遮断し、信頼するプロキシが単一 IP のヘッダーを上書きするか、転送元を `X-Forwarded-For` の末尾に追加することを確認します。IPv6 は /64 ごとに枠を共有し、IPv4 射影アドレスは対応する IPv4 と同じ枠を使います。リミッタごとに有効なキーが上限（既定 10,000 件）に達すると、新規キーは空きができるまで 429 になります。複数台で運用するときは前段で全台分を合算して制限します。

7. 開発サーバーを起動し直します（`npm run dev`）。環境変数は起動時に読みます。

注意:

- `.env.local` はコミットしません（`.gitignore` で除外済み）。
- **シェルで同じ名前の変数を `export` していると、`.env.local` より優先されます。**
- イラスト用の `CLOUDFLARE_*` を `CF_SHARE_*` / `CF_COLLAB_*` にコピーして済ませないでください（役割の分離）。
- 平文の edit トークン・参加チケットをログや分析に出さないでください。

### 変更操作の送信元と本文形式

リバースプロキシ経由では、ブラウザで開く公開 URL（例 `https://map.example.com`）を Next の `AUTH_URL` に設定し、`Origin` と `Sec-Fetch-Site` を書き換えずに転送する。共有・共同編集の変更操作では `AUTH_URL` → `NEXT_PUBLIC_APP_URL` の順に最初の空でない設定を使い、両方未設定なら `request.url` の origin を使う。選ばれた URL が解析不能または HTTP(S) 以外なら 403 になる。`Host` や転送ヘッダーを直接参照せず、共有リンク発行用の `CF_SHARE_PUBLIC_ORIGIN` も使わない。

手動実行では認証情報に加え、ローカルでも `curl` に `-H 'Origin: http://localhost:3000'` のように画面の origin を指定する（末尾のスラッシュなし）。省略時は `Sec-Fetch-Site: same-origin` が必要。403 ならスキーム・ホスト・ポートを、415 なら `Content-Type` を確認する。JSON 本文には `-H 'Content-Type: application/json'`、`end-with-update` には `-H 'Content-Type: application/octet-stream'` を指定する。本文が空なら省略できる。

## 6. 動作確認の目安

1. アプリを開き、ヘッダー「共有」から「Google でログイン」できる。
2. 「共有を開始」で閲覧 URL が一度だけ表示され、コピーできる。
3. 別のブラウザプロファイル（またはシークレット）でその URL を開き、マップが表示され、編集ボタンが無い。
4. 所有者側で「リンクを失効」すると、同じ URL が 404 相当の固定文言になる。
5. 「リンクを再発行」後は、旧 URL が無効、新 URL だけが有効。

コメント（Phase 38。4.1 のテーブルを作った後）:

1. 共有ダイアログで「コメントリンクを追加」を押すと、権限「コメント可」の URL が一度だけ表示される。
2. 別のブラウザプロファイルでその URL を開くと、右（狭い画面ではマップの下）に「コメント」パネルが出る。ログインしていなくても一覧を読める。
3. 「Google でログイン」してからノードを選ぶと、そのノードへコメントを投稿できる。自分のスレッドは「解決」「再開」でき、自分のコメントは確認のうえ削除できる。
4. 所有者の編集画面では、ヘッダー「コメント」から同じコメントを一覧・投稿・返信・解決・削除でき、未解決のコメントがあるノードの左下に件数のバッジが出る。
5. 閲覧リンク（権限「閲覧」）の URL ではコメントパネルが出ない。
6. コメントリンクを「リンクを再発行」しても、新しいリンクは「コメント可」のまま。
7. 「共有を解除」すると、そのマップのコメントもすべて削除される。

通知・メンション（Phase 38・候補098。4.1a のテーブルを作った後）:

1. 別プロファイルのログイン利用者がスレッドへ返信すると、残存コメントの投稿者（行為者以外）のインボックスに未読が増える。
2. 所有者の編集画面ではヘッダー「コメント」の隣に通知入口と未読バッジが出る。comment リンクの閲覧シェルではコメントパネル見出し横に同様の入口が出る。view リンクでは出ない。
3. 本文に `@表示名` を入れて投稿すると、参加者（当該マップに残存コメントがある人）へメンション通知が付く（完全一致がちょうど 1 人のときだけ）。入力中はオートコンプリートと注意文が出る。
4. 通知一覧で 1 件既読・「すべて既読」ができ、項目をクリックすると対応スレッドがフォーカスされる。
5. 「共有を解除」すると、そのマップの通知行も削除される（`share_user_emails`・`share_notification_prefs` は残る）。

通知メール（Phase 38・#89。4.1b と `EMAIL_*` を用意したあと）:

1. 2 人の利用者が別々のアカウントでログインし、同じ共有マップのコメント一覧を開きます。両方の宛先が `share_user_emails` に登録されたことを確認します。
2. 受信者が先にコメントを投稿してスレッドを作ります。もう 1 人が一覧を再読み込みし、そのスレッドに返信します。メンションも試す場合は、受信者のコメントを残したまま、もう 1 人が別のスレッドを作り、本文に `@表示名` を入れます。表示名はこのマップの参加者のうち受信者だけに完全一致するものを使います。
3. 受信者のメールの件名が「Draw My Map: コメント通知」、本文が通知種別（返信・解決・再開・メンション）と「アプリで確認」の2行だけであることを確認します。旧リンクを失効させ、新リンクから別の参加者が返信した場合も、旧参加者宛てのメールに新リンクや投稿内容が含まれないことを確認します。
4. `EMAIL_*` を空／`EMAIL_ENABLED=false` にすると、アプリ内通知は従来どおり成功し、メールだけ送られない。

通知ミュート・配信設定（Phase 38・#90。4.1c のテーブルを作ったあと）:

1. 通知パネルの設定節で「すべてミュート」「返信／解決／再開／メンション」「メールで受け取る」を切り替える。
2. すべてミュートまたは種類 off にすると、その受信者へのアプリ内通知もメールも届かない。
3. 「メールで受け取る」だけ off にすると、アプリ内通知は届き、メールだけ送られない。
4. 「共有を解除」しても prefs 行は残る。

共同編集（Phase 39。4.3・4.4 と `CF_COLLAB_*` を用意したあと）:

1. 所有者がヘッダー「共同編集」からセッションを開始できる（未共有でも可）。
2. 共有ダイアログで「編集リンクを追加」し、別プロファイルで `/collab/[token]` を開き、Google ログイン後に同じマップを同時編集できる。
3. 他参加者の選択色とビューポート枠が見える。
4. 所有者の「終了」後、ローカルに保存され、共有中なら「公開を更新しますか？」が任意（自動では公開されない）。
5. 閲覧リンク（`/share/[token]`）では編集できない。

詳細な手動ケースは `docs/testing/browser-test-cases.md` の AP 節（共有）、AQ 節（コメントと通知・メンション）、AR 節（共同編集）です。

## 7. 対象外（見送り）

Phase 37 の見送りのうち #64（Magic Link 等）・#65（他スタック共有保存先）・#66（4B・4C 常時クラウド正本）・#67（6B・6C 招待限定・パスワード付き閲覧リンク）・#68（7B・7C 自動公開・ポーリング）は文書で非採用クローズ済み（comment 権限は Phase 38 で実装済み、リアルタイム共同編集は Phase 39）。

- Magic Link / パスワードアカウント / 所有者無ログイン
- Supabase 等の他スタックは #65 で非採用クローズ。常時クラウド正本（4B・4C）は [#66](https://scrum-board-ajs5phscdq-an.a.run.app/items/66?project=5) で**非採用クローズ**（編集正本は localStorage）
- 招待限定・パスワード付き閲覧リンクは [#67](https://scrum-board-ajs5phscdq-an.a.run.app/items/67?project=5) で**非採用クローズ**（正本はトークン URL・閲覧ログイン不要（6A））
- 有効期限設定 UI
- 保存のたびの自動公開・ポーリング同期（[#68](https://scrum-board-ajs5phscdq-an.a.run.app/items/68?project=5) で**非採用クローズ**。正本は明示「共有を更新」）

コメントのローカル保存・書き出し（[#71](https://scrum-board-ajs5phscdq-an.a.run.app/items/71?project=5)）、編集・入れ子返信・リアクション・添付・Markdown 描画（[#72](https://scrum-board-ajs5phscdq-an.a.run.app/items/72?project=5)）、閲覧リンク（view）でのコメント閲覧・通知 UI（[#73](https://scrum-board-ajs5phscdq-an.a.run.app/items/73?project=5)）、未ログイン（匿名）投稿・通知受信（[#74](https://scrum-board-ajs5phscdq-an.a.run.app/items/74?project=5)）、コメントからノードへの移動（[#75](https://scrum-board-ajs5phscdq-an.a.run.app/items/75?project=5)）、ノード ID の再利用の検出（[#76](https://scrum-board-ajs5phscdq-an.a.run.app/items/76?project=5)）、コメントの監査ログ・削除の取り消し（[#77](https://scrum-board-ajs5phscdq-an.a.run.app/items/77?project=5)）、コメントのリアルタイム同期・ポーリング（[#83](https://scrum-board-ajs5phscdq-an.a.run.app/items/83?project=5)）は**非採用クローズ**。変更通知・メンション（候補098）・コメント通知のメール配信（[#89](https://scrum-board-ajs5phscdq-an.a.run.app/items/89?project=5)）・ミュート・配信設定（[#90](https://scrum-board-ajs5phscdq-an.a.run.app/items/90?project=5)）は実装済み。Phase 38 見送りの未実装はなし。

- コメントのローカル保存・書き出し（[#71](https://scrum-board-ajs5phscdq-an.a.run.app/items/71?project=5) で**非採用クローズ**。正本は D1・共有マップ限定。JSON・OPML・画像の書き出しは MapDocument のみ）
- コメントの編集・入れ子の返信・リアクション・添付・Markdown 描画（[#72](https://scrum-board-ajs5phscdq-an.a.run.app/items/72?project=5) で**非採用クローズ**。1 段返信・プレーンテキストのみ）
- 閲覧リンク（view）でのコメント閲覧・通知 UI（[#73](https://scrum-board-ajs5phscdq-an.a.run.app/items/73?project=5) で**非採用クローズ**。view ではコメント／通知 UI 未マウント・API 404）
- 未ログイン（匿名）投稿・通知受信（[#74](https://scrum-board-ajs5phscdq-an.a.run.app/items/74?project=5) で**非採用クローズ**。投稿・返信・解決・削除と通知受信は Google ログイン必須のまま）
- コメントからノードへの移動（選択・中央表示・パン・折りたたみの自動展開。[#75](https://scrum-board-ajs5phscdq-an.a.run.app/items/75?project=5) で**非採用クローズ**。選択強調のみ。閲覧・所有者シェルとも）
- ノード ID の再利用の検出（[#76](https://scrum-board-ajs5phscdq-an.a.run.app/items/76?project=5) で**非採用クローズ**。検出・自動切り離しはしない。`node_label_snapshot` 併記のみ）
- コメントの監査ログ・削除の取り消し（[#77](https://scrum-board-ajs5phscdq-an.a.run.app/items/77?project=5) で**非採用クローズ**。物理削除のみ。共同編集の監査 #81 とは別）
- コメント通知のダイジェスト・配信頻度（即時のみ。ミュート・種類別／メール off は [#90](https://scrum-board-ajs5phscdq-an.a.run.app/items/90?project=5) で実装済み。4.1c。メール配信 [#89](https://scrum-board-ajs5phscdq-an.a.run.app/items/89?project=5) は 4.1b・`EMAIL_*`）
- コメントのリアルタイム更新・ポーリング（[#83](https://scrum-board-ajs5phscdq-an.a.run.app/items/83?project=5) で**非採用クローズ**。手動再読込・開いたとき・自分の書込み直後のみ。設計は `docs/superpowers/specs/2026-11-30-phase39-comment-rt-defer-design.md`）

次は Phase 39 では実装しません。

- 常時クラウド正本化（4B・4C。[#66](https://scrum-board-ajs5phscdq-an.a.run.app/items/66?project=5) で**非採用クローズ**）
- 長時間オフラインの完全マージ（[#78](https://scrum-board-ajs5phscdq-an.a.run.app/items/78?project=5) で**非採用クローズ**。2 分超は脱落・再参加。短時間再同期は採用済み。設計は `docs/superpowers/specs/2026-11-30-phase39-offline-merge-defer-design.md`）
- 音声の同時編集チャネル（[#79](https://scrum-board-ajs5phscdq-an.a.run.app/items/79?project=5) で**非採用クローズ**。共同編集中の音声チャネルは実装しない。単独編集の音声入力（Phase 36）は従来どおり。設計は `docs/superpowers/specs/2026-11-30-phase39-voice-collab-defer-design.md`）
- モバイル専用 UI（[#80](https://scrum-board-ajs5phscdq-an.a.run.app/items/80?project=5) で**非採用クローズ**。共同編集向けモバイル専用 UI は実装しない。レスポンシブ Web は維持。設計は `docs/superpowers/specs/2026-12-01-phase39-mobile-ui-defer-design.md`）
- 共同編集の監査ログ（[#81](https://scrum-board-ajs5phscdq-an.a.run.app/items/81?project=5) で**非採用クローズ**。セッション操作の監査ログは実装しない。#77 コメント監査とは別。設計は `docs/superpowers/specs/2026-12-01-phase39-collab-audit-defer-design.md`）
- エンドツーエンド暗号（[#82](https://scrum-board-ajs5phscdq-an.a.run.app/items/82?project=5) で**非採用クローズ**。Yjs／awareness の E2E 暗号は実装しない。転送は TLS。設計は `docs/superpowers/specs/2026-12-01-phase39-e2e-crypto-defer-design.md`）
- コメントのリアルタイム同期（[#83](https://scrum-board-ajs5phscdq-an.a.run.app/items/83?project=5) で**非採用クローズ**。手動再読込等。文書同期の Yjs／DO とは別）

## 共有件数制限の導入と復旧（#129）

新規・既存とも、上記のテーブル作成と再構築がすべて終わった後、新版への切り替え前に共有の書き込みを止め、処理中のリクエストが終了してから D1 のバックアップを取ります。共有用 D1 に [share-quota.sql](./share-quota.sql) を一度だけ適用してください。既存の版はすべて整理対象外の状態で始まります。旧アプリと混在させないでください。

```sql
PRAGMA table_info(share_revisions);
SELECT name FROM sqlite_master WHERE name IN
 ('share_writes','apply_share_write','discard_share_write','revoke_when_unpublished');
SELECT COUNT(*) FROM share_writes;
```

retired 列、表とトリガーの計4件、最後の件数が0であることを確認してから新版を起動します。途中で失敗した場合は書き込みを再開せず、バックアップに戻して再適用してください。以後、対象テーブルを再構築するときもトリガーと追加列を維持してください。

- 初回作成、公開、発行、再発行では、上限判定と変更を単一の SQL 文で確定します。公開後は挿入順（rowid）で最新10版を残します。既存データの同時刻も rowid を順序として扱います。
- 公開後の整理で 502 になった場合は、同じマップで再公開してください。現行版がすでに変わった場合もあります。未完了の整理（share_revisions.retired = 1）は R2 の削除、D1 の行削除の順で再試行されます。失敗が続く場合は R2 と D1 の削除権限・接続を確認してください。共有解除も再試行できます。
- D1 の確定応答が失われた場合は一覧で状態を確認します。URL を取得できなかった有効リンクは失効して再作成してください。編集リンクは旧リンクの失効も再試行し、接続を切断してください。R2 に未参照ファイルが残る場合は、書き込みを止め、保留中のリクエストがすべて終了した後で、shares/ 配下のキーと share_revisions.r2_key 全件を照合します。バックアップ後に未参照と確認できたキーだけ削除してください。
