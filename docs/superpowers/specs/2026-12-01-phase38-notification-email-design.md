# コメント通知のメール配信（#89）設計

> 注記: ミュート・配信設定は [#90](https://scrum-board-ajs5phscdq-an.a.run.app/items/90?project=5) で実装（正本は `docs/superpowers/specs/2026-12-01-phase38-notification-mute-design.md`）。本設計時点の非目標表は書き換えない。

日付: 2026-12-01  
かんばん: [#89](https://scrum-board-ajs5phscdq-an.a.run.app/items/89?project=5)  
親: [#70 / 候補098](https://scrum-board-ajs5phscdq-an.a.run.app/items/70?project=5)  
関連設計: `docs/superpowers/specs/2026-11-30-phase38-notifications-mentions-design.md`

## 1. 決めたこと（推奨案を採用）

設計確認はユーザー質問なしで推奨案を採用した（feature-queue 継続・意思確認済みの運用）。

| 事項 | 採用 |
| --- | --- |
| 送信基盤 | **Resend** HTTPS API（`fetch`）。既存の D1/Workers AI と同様に `fetchImpl` 注入でテストする |
| 環境変数 | `EMAIL_RESEND_API_KEY`（必須で送信有効）、`EMAIL_FROM`（必須）、任意で `EMAIL_ENABLED=true/false`（未設定時はキー有無で判定） |
| 宛先解決 | D1 新テーブル `share_user_emails`（`user_id` PK = Google `sub`、`email`、`updated_at`）。認証済みリクエストで Auth.js セッションの email を **サーバー側だけ** upsert。API 応答に email / `sub` は出さない（L-1032） |
| 送信タイミング | `insertForRecipients` がアプリ内通知の INSERT＋trim に **成功した直後**。通知 1 行につきメール 1 通 |
| 失敗時 | **best-effort**。メール失敗・未設定・宛先不明はコメント／アプリ内通知の `ShareResult` を変えない（意図的。L-001 の「成否無視」ではなく、成否境界を「コメント＋アプリ内通知」に限定し文書化する） |
| 本文 | 件名＋プレーンテキスト。要約は既存 `buildNotificationSummary` と同じ。リンクは「メール内リンク」行どおり `{CF_SHARE_PUBLIC_ORIGIN}/share/{token}` のみ（編集 URL は書かない）。他人の email・`sub` は書かない |
| ミュート | **本カード（#89）の対象外**（ミュート・配信設定は #90）。本カードでは宛先がある限り常に送信する |
| 共有解除 | `share_notifications` 削除は既存どおり。`share_user_emails` はユーザー単位のため **消さない** |
| メール内リンク | 受信者の種別に依存せず、**コメント用の共有トークン URL**（`{CF_SHARE_PUBLIC_ORIGIN}/share/{token}`）を 1 通りだけ使う。所有者向け編集画面 URL はメールに書かない。トークンが取得できない場合はリンク行を省略し要約のみ送る |
| upsert 失敗 | `share_user_emails` の upsert 失敗も **コメント／アプリ内通知の `ShareResult` に混ぜない**（best-effort。次回リクエストで再試行） |
| 依存の欠落 | `emailDirectory` / `emailSender` が未注入、または sender が未設定（キー／from 無し）のときは **送信を skip**（エラーにしない） |

## 2. 目標

アプリ内通知に加え、返信・解決・再開・@メンションを、宛先ユーザーの登録済みメールへ届ける。

## 3. 非目標

- ミュート・種類別 on/off・配信頻度（#90）
- ポーリング／プッシュ／Notification API（#83 非採用済み）
- HTML テンプレート・添付・ダイジェストまとめ送信
- クライアントへの email / `sub` 公開
- メール未登録ユーザーへの強制取得 UI（次回ログイン／操作時の upsert に任せる）

## 4. データ

### 4.1 `share_user_emails`（同一共有用 D1）

```sql
CREATE TABLE share_user_emails (
  user_id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

手順は `docs/setup/share-setup.md` に 4.1b 節として追記する。

### 4.2 upsert 経路

- 所有者経路: 既存 `toShareSession` が持つ email を、マップ／コメント／通知 API の認証成功時に upsert
- コメント者経路: `commenterFromAuth` の直前でセッション email を読み、`toShareCommenter` は従来どおり email を捨てる。upsert だけ別関数で行う
- リクエスト本文の email は **受理しない**

## 5. 送信

### 5.1 クライアント

`createResendEmailSender({ apiKey, from, fetchImpl })` → `send({ to, subject, text })`。  
キーまたは from が無い／`EMAIL_ENABLED=false` のときは no-op 成功。

Resend: `POST https://api.resend.com/emails`、`Authorization: Bearer …`、JSON `{ from, to, subject, text }`。

### 5.2 サービス接続

`createShareNotificationService` に任意依存:

- `emailDirectory: { upsert, getEmail }`
- `emailSender: { send }`
- `publicOrigin` / リンク組み立て（既存 share 公開 origin）

`insertForRecipients` 成功後:

1. 各 `recipientUserId` について `getEmail`
2. 無ければ skip
3. あれば `send`。`send` が throw しても、失敗 Result（`{ ok: false }`）や非 2xx を返しても、すべて **成功扱いに倒して握りつぶす**（L-001: メール成否をコメント境界に混ぜない）。ログは任意・秘密を出さない

通知 INSERT 失敗時の補償（deleteByIds）のあとにメールは送らない。  
`emailDirectory` / `emailSender` 未注入時は上記ループごと skip。

## 6. API・UI

- 公開 HTTP API の形は変えない（新エンドポイントなし）
- 通知パネルに「メールで通知」トグルは置かない（#90）
- 応答・一覧・participants に email を足さない

## 7. 文書・ロードマップ（L-203 同コミット追随）

grep して揃える対象（「アプリ内のみ」「メールは #89」「未実装の見送りはメール」等）:

- `docs/specifications/features.md`（冒頭 Phase 38 表・40 章・非目標）
- `ROADMAP.md`（現在地・候補098 行）
- `docs/architecture/overview.md`
- `docs/setup/share-setup.md`（4.1b DDL・環境変数表の `EMAIL_*`・非目標）
- `client/.env.example`（`EMAIL_RESEND_API_KEY` / `EMAIL_FROM` / `EMAIL_ENABLED`）
- `docs/testing/browser-test-cases.md`（AQ 前提・非目標。実環境 Resend は未実施と明記）
- `docs/README.md`（該当一行）

親設計 `2026-11-30-phase38-notifications-mentions-design.md` は **履歴文書**として残し、冒頭に「メール配信は #89 で実装。本設計時点では非目標だった」注記を 1 行足すだけにする（本文の当時の非目標表は書き換えない）。

## 8. 知見

- L-001: メールと email upsert はベストエフォート境界を仕様に書く。コメント／アプリ内通知の成否と混ぜない
- L-1032: email は Auth セッション由来のみ。クライアント文字列を保存しない
- L-203: §7 の一覧を同変更で揃える。親設計は注記のみ

## 9. テスト方針（TDD）

1. directory store: upsert / get / 上書き
2. Resend sender: 成功・401・ネットワーク・未設定 no-op
3. `insertForRecipients`: 通知成功後に send が呼ばれる／getEmail null で呼ばれない／send 失敗でも `{ ok: true }`
4. API 応答に email が混入しない回帰
)
