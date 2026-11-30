# Phase 38（098）: 変更通知・メンション — 設計

> 注記: メール配信は [#89](https://scrum-board-ajs5phscdq-an.a.run.app/items/89?project=5) で実装。本設計時点では非目標だった（正本は `docs/superpowers/specs/2026-12-01-phase38-notification-email-design.md`）。ミュート・配信設定は [#90](https://scrum-board-ajs5phscdq-an.a.run.app/items/90?project=5) で実装（正本は `docs/superpowers/specs/2026-12-01-phase38-notification-mute-design.md`）。

対象カード: [スクラム #70](https://scrum-board-ajs5phscdq-an.a.run.app/items/70?project=5)「変更通知・メンション（Phase 38 見送り・候補098）」  
ROADMAP: 候補098「変更通知・メンション」  
前提: `docs/superpowers/specs/2026-11-27-phase38-comments-design.md`（096/097 実装済み）  
親カードの設計入口: 同上。カード本文の「配信手段（アプリ内 / メール）の設計から」に答える。

スコープ外として別カードへ切り出し済み:

- [#89 コメント通知のメール配信](https://scrum-board-ajs5phscdq-an.a.run.app/items/89?project=5)
- [#90 コメント通知のミュート・配信設定](https://scrum-board-ajs5phscdq-an.a.run.app/items/90?project=5)

既存の関連見送り:

- リアルタイム更新・ポーリング・プッシュ: [#83](https://scrum-board-ajs5phscdq-an.a.run.app/items/83?project=5)

## 決めたこと

1. **範囲**: 候補098を **1 PR** で届ける。アプリ内の未読インボックス、返信・解決・再開による関係者通知、本文の `@表示名` メンション解決を含む。
2. **配信手段**: **アプリ内のみ**（推奨採用）。メールは #89、ミュート・設定は #90、ポーリング／プッシュは #83。
3. **通知の発生契機**（いずれも行為者自身には作らない）:
   - スレッドへの **返信** → そのスレッドに **現時点で残っているコメント**の `author_user_id` の distinct（行為者を除く）。スレッドの `created_by_user_id` は、自分のコメントをすべて消したあとは受信者に含めない（残存コメントの author のみが正本）
   - スレッドの **解決 / 再開** → 同上。ただし **ステータスが実際に遷移したときだけ**通知を作る（既に resolved/open の冪等成功では作らない）
   - コメント本文の **@メンション** → 解決できた参加者（下記 5）
4. **参加者ディレクトリ**: 当該 `shared_map_id` について、`share_comments` に 1 件以上残している人（`author_user_id` distinct）だけを参加者とする。**未投稿の所有者は候補にもメンション解決にも載せない**（所有者表示名の永続列が無いため。所有者がメンションを受け取るには一度以上コメントする）。専用の永続 participants テーブルは持たない（YAGNI）。
5. **メンション解決**: 本文中の `@表示名` をサーバーがパースする。照合に使う表示名は、各参加者の **最新コメント行の `author_name`**（`created_at` 最大）のみ。候補 API と同じ集合・同じ名前定義。**完全一致がちょうど 1 人**のときだけ通知する。0 人・2 人以上は本文はそのまま残し、そのメンションについては通知を作らない（投稿は成功）。クライアントは `userId` / `sub` を送らない（L-1032）。
6. **候補 API**: ログイン済み閲覧者がメンション候補を得る `GET .../comment-participants` を owner / token 両経路に置く。応答は `{ displayName }` の配列のみ（`sub`・メール・内部 ID は出さない）。未ログインは空配列。表示名の重複はそのまま返す（曖昧なメンションは通知されないことを UI 注意文で示す）。
7. **保存先**: D1 新テーブル `share_notifications`。コメント正本・MapDocument・ローカル meta は変えない。
8. **API 応答**: 既存どおり `ShareResult`。通知 View に `sub`・メールを含めない。スレッド／コメントへの参照は公開 ID（`threadId`・任意で `commentId`）と要約文言だけ。
9. **未読の取り込み**: コメントと同様、**手動再読み込み・ダイアログ／パネルを開いたとき・自分の書込み直後**に一覧と未読件数を取り直す。ポーリングはしない（#83）。
10. **UI**: 所有者はヘッダー「コメント」の隣に未読バッジ付きの通知入口。閲覧シェル（comment リンク）はコメントパネル見出し横に同様の入口。一覧から項目を選ぶと対応スレッドをフォーカス（既存の節スクロール／展開。ノードへ移動は #75 のまま非目標）。操作結果の `ShareNoticeState`（096/097 §7.5）とインボックスは次表のとおり分離する。

| 種別 | 置き場 | 例 |
| --- | --- | --- |
| 永続インボックス | `share_notifications` の一覧 UI のみ | 未読行・要約・既読状態 |
| 操作の成否 | 既存 `ShareNoticeState` | 一覧取得失敗、既読失敗、投稿成功／失敗 |
| 相互クリア | しない | インボックスを開いても操作 notice を消さない。操作 notice を出しても未読バッジを消さない |
11. **既読**: 1 件既読と「すべて既読」。既読は受信者ごと。削除は持たない（既読で十分）。`POST notifications/read` の更新条件は常に `recipient_user_id = 自分 AND shared_map_id = 当該マップ`。`ids` に範囲外の ID が含まれていても **無視**（エラーにしない）。省略または空配列なら当該マップの自分宛をすべて既読。
12. **共有解除**: 既存のコメント削除に合わせ、当該 `shared_map_id` の通知行も削除する。
13. **上限**: **`(recipient_user_id, shared_map_id)` ごと**に通知 **500 件**（古い未読／既読を問わず、INSERT 後に同キーで `created_at` 古い順に削って 500 に収める）。本文要約は **120 文字**（UTF-16 コード単位で切り詰め）。

## 1. 目的

コメントの返信・解決・@メンションを、関係するログインユーザーがアプリ内で気づけるようにする。メールやリアルタイム配信は持たず、096/097 の D1 コメント基盤の上に薄い通知層を足す。

## 2. 非目標

- メール配信（#89）
- ミュート・種類別 on/off・配信設定（#90）
- ポーリング・WebSocket・プッシュ（#83）
- ブラウザ Notification API / OS 通知
- マップ編集そのもの（ノード追加など）の変更通知（コメント操作に限定）
- メンションのオートコンプリート以外のリッチ編集、Markdown 描画
- view リンクでの通知 UI（view はコメント UI 未マウントのまま）
- 匿名ユーザーへの通知（ログイン必須の受信）
- 通知の削除 UI、既読の取り消し
- Google `sub`・メールのクライアント公開

## 3. データ（D1）

`docs/setup/share-setup.md` に手実行 DDL を追加する（マイグレーションランナーは引き続き無し）。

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

- `recipient_user_id` / `actor_user_id` は Google `sub`（サーバー内のみ）。
- `actor_name` は行為時点の表示名スナップショット。
- `summary` は UI 用の固定日本語テンプレ＋短い抜粋（例: 「太郎さんが返信しました: …」）。
- `comment_id` は reply / mention で必須、resolve / reopen では NULL。
- FOREIGN KEY は付けない（既存方針）。共有解除時にアプリが `shared_map_id` で DELETE。

## 4. メンション・パース

- 正規表現（設計の正本）: 本文を先頭から走査し、`@` の直後に続く表示名候補を切り出す。表示名は参加者リストの各 `displayName` との **完全一致**（大文字小文字・空白も一致）。最長一致を優先する（「@山田」「@山田太郎」が両方いるとき `@山田太郎` を選ぶ）。
- 1 コメントで同一受信者への mention 通知は **1 行まで**（重複 `@名前` は畳む）。
- reply と mention が同じ受信者に重なる場合も **1 行に畳まない**（kind が違う。両方可）。ただし actor＝recipient は常にスキップ。
- 一致規則と永続化の失敗は次の 2 つに分ける（L-001）:
  - **(a) 0 件一致・曖昧一致**: 投稿／解決操作は成功。そのメンションについては通知行を作らない。
  - **(b) 通知行の INSERT 失敗**: コメント成功後に通知だけ残す／落とすことはしない。書込み全体を失敗とし、下の補償を行う（`storage-error`）。

補償の詳細（D1 は文横断トランザクション無し）:

1. 新規スレッド / 返信: コメント行を確定 → 通知行を **1 件ずつ** INSERT（宛先ごと）。いずれかの INSERT が失敗したら、**このリクエストで書いた通知行をすべて DELETE** してから、今回追加したコメント（と、新規スレッドで他コメントが無い場合はスレッド）を補償削除し、`storage-error`。
2. 解決 / 再開: ステータスが **実際に遷移したときだけ** 通知を書く（`changes = 0` の冪等成功では通知も補償も無い）。遷移後に通知を 1 件ずつ INSERT。失敗時は書いた通知行をすべて消し、**自前で遷移させた場合に限り**ステータスを遷移前へ戻して `storage-error`。

## 5. API

Owner 経路 `/api/share/maps/[id]/...` と token 経路 `/api/share/view/[token]/...` の両方。

| Method | Path | 認証 | 成功 value |
| --- | --- | --- | --- |
| GET | `comment-participants` | 一覧閲覧と同じ（token はログイン不要でも可だが、候補はログイン時のみ非空。未ログインは空配列） | `{ participants: { displayName }[] }` 表示名昇順・同一名は重複のまま |
| GET | `notifications` | **ログイン必須**（未ログインは 401 `unauthenticated`） | `{ notifications: ShareNotificationView[], unreadCount: number }` |
| POST | `notifications/read` | ログイン必須 | body `{ ids?: string[] }` — 更新は常に自分宛かつ当該 `shared_map_id` に限定。`ids` 省略または空ならその範囲をすべて既読。範囲外の `ids` は無視。成功 `{ readIds: string[], unreadCount: number }` |

`ShareNotificationView`:

```ts
{
  id: string;
  kind: 'reply' | 'resolve' | 'reopen' | 'mention';
  actorName: string;
  summary: string;
  threadId: string;
  commentId: string | null;
  createdAt: string;
  readAt: string | null;
}
```

既存のコメント書込み API の応答形は変えない（通知は別 GET で取る）。書込み成功後、クライアントは notifications を再取得する。

`GET notifications` / `POST notifications/read` / `GET comment-participants` もすべて `ShareResult`。クライアントは **`ok` のときだけ** 一覧・未読件数・既読状態を差し替える（L-001）。失敗時は既存 `ShareNoticeState` に error を出し、直前の一覧は残す。

レート制限・16 KiB 本文上限は既存コメント API に従う。notifications / participants は読み取り枠。

## 6. サーバー手順

`ShareCommentService` の create/reply/resolve/reopen 成功パスから `ShareNotificationService`（新規）へ委譲する。

受信者集合:

- reply: 返信コメントを INSERT した **あと**の `SELECT DISTINCT author_user_id FROM share_comments WHERE thread_id = ?` から actor を除く（作成者専用の union はしない）
- resolve/reopen: 実遷移時のみ、同上の distinct から actor を除く
- mention: 参加者ディレクトリ（マップ全体の残存コメント author）に対する名前解決結果から actor を除く。スレッド未参加でも、他スレッドで投稿済みならメンション可

未投稿の所有者は候補にも reply 受信者にも入らない。所有者へ知らせるには所有者が一度コメントするか、将来の #90 設定で足す。

## 7. クライアント UI

- 共通: `shareNotificationsApiClient.ts`、hook（controller 拡張または `useShareNotifications`）で list / unread / markRead。
- 所有者: `CommentsControl` 付近にベルまたは「通知」コントロール。未読件数バッジ。パネル／ポップオーバーで一覧、「すべて既読」、項目クリックで `MapCommentsDialog` を開き該当 `threadId` を強調。
- 閲覧: `ShareCommentsPanel` 見出し横。同様。
- メンション: composer に短い注意「@表示名 で参加者に知らせます。同名が複数いると通知されません。」。入力中のオートコンプリートは参加者一覧を使い表示名を挿入（任意だが本 PR に含める。キーボード選択まで。無ければ `@` 手動入力のみでも可——**含める**）。
- 既存 `ShareNoticeState` は操作フィードバック専用のまま。

## 8. 文書

- `docs/setup/share-setup.md`: §4 に `share_notifications` DDL
- `docs/specifications/features.md` 40 章: 098 を実装済みに。メール等は非目標へ
- `docs/specifications/api.md`: 上記エンドポイント
- `docs/testing/browser-test-cases.md`: AQ に通知・メンション節（または AR）
- `docs/architecture/overview.md`: 通知モジュールの一文
- `ROADMAP.md`: 098 完了。Phase 38 の次の未完了を #71 以降の見送り／残に合わせる。現在地更新

## 9. テスト方針（TDD）

- ドメイン: メンションパース（最長一致、曖昧、自己メンション除外）、summary 切り詰め
- Store / Service: 通知 INSERT、既読、上限 500、共有解除削除、補償
- API handler: 未ログイン 401、View に sub が無い、owner/token 両経路
- hook / UI: 未読バッジ、既読、書込み後の再取得、オートコンプリートの基本

実 D1・実ブラウザは従来どおり未実施可とし、ブラウザケースに「未実施」を明記（L-059）。モックの `meta.changes` と D1 エラー形は既存 `d1Client` に合わせる。実環境で後から確かめる項目:

1. 通知テーブル未作成時のコメント書込みが `storage-error` になり、補償後にコメント残骸が残らないこと
2. 複数宛先 INSERT の途中失敗を模擬できない場合でも、共有解除で `share_notifications` が `no such table` 許容または全削除されること（096/097 のコメント削除と同じ方針を文書化）
3. resolve の冪等再実行で通知行が増えないこと（`changes = 0`）
4. `(recipient, shared_map_id)` ごと 500 件を超えたとき古い行から落ちること

## 10. 知見の反映

| ID | 反映 |
| --- | --- |
| L-001 | 書込みの成否を ShareResult で返す。通知失敗時はコメント側も成功扱いにしない（補償）。クライアントは notifications / read も `ok` のときだけ state 更新 |
| L-1032 | 表示名・userId をクライアントから受け取らない。participants も displayName のみ |
| L-166 / 操作 notice | インボックスは永続一覧専用、成否は `ShareNoticeState`、相互クリアしない（決めたこと 10） |
| L-059 | ブラウザケースに未実施を明示し、上の実 D1 確認項目を列挙 |

## 11. 推奨案の採用記録

カードの設計論点への推奨と採用（AskUserQuestion ツールが無い環境のため、feature 手順「回答が無い事項は推奨案を採用」に従う）:

| 論点 | 推奨 | 採用 |
| --- | --- | --- |
| 配信 | アプリ内のみ | 採用（メール→#89） |
| 所有者への常時 reply 通知 | しない（残存コメント author のみ。未投稿所有者は候補外） | 採用 |
| メンション一致 | 完全一致 1 人のみ | 採用 |
| オートコンプリート | 含める | 採用 |
| ミュート設定 | 今はやらない | 採用（#90） |
