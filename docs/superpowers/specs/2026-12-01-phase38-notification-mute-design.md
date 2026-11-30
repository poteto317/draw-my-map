# コメント通知のミュート・配信設定（#90）設計

日付: 2026-12-01  
かんばん: [#90](https://scrum-board-ajs5phscdq-an.a.run.app/items/90?project=5)  
親: [#70 / 候補098](https://scrum-board-ajs5phscdq-an.a.run.app/items/70?project=5)  
関連設計: `docs/superpowers/specs/2026-11-30-phase38-notifications-mentions-design.md`・`docs/superpowers/specs/2026-12-01-phase38-notification-email-design.md`

## 1. 決めたこと（推奨案を採用）

設計確認はユーザー質問なしで推奨案を採用した（feature-queue 継続・意思確認済みの運用）。

| 事項 | 採用 |
| --- | --- |
| 保存先 | 同一共有用 D1 の新テーブル `share_notification_prefs`（`user_id` PK = Google `sub`） |
| 列 | `muted_all` INTEGER、`email_enabled` INTEGER DEFAULT 1、`reply_enabled` / `resolve_enabled` / `reopen_enabled` / `mention_enabled` INTEGER DEFAULT 1、`updated_at` TEXT。INTEGER は 0/1 |
| 行が無いとき | すべて「配信する」扱い（`muted_all=0`、種類・メールはすべて 1） |
| アプリ内通知 | `insertForRecipients` で **INSERT する直前**に prefs を見る。`muted_all=1` または当該 `kind` の `*_enabled=0` なら **その受信者への INSERT を skip**（メールも送らない） |
| メール | INSERT 対象に残った受信者に対し、既存の best-effort 送信の直前に prefs を再確認。上記ミュート／種類 off に加え、`email_enabled=0` なら **メールだけ skip**（アプリ内は既に書いている） |
| API | GET／PATCH `.../notification-prefs` を所有者経路とトークン（comment）経路の両方に置く。ログイン必須。対象は **Auth セッションの自分だけ** |
| リクエスト本文 | prefs フラグ（boolean）のみ受理。未知キーおよび `email` / `sub` / 表示名などは既存 notifications と同様 **`hasOnlyKeys` で invalid-request**（無視しない） |
| 応答・型 | API 入出力の prefs は **boolean に固定**（DB の INTEGER 0/1 との変換はサーバ内のみ）。email・`sub` は出さない（L-1032）。PATCH で boolean 以外の値は invalid-request |
| UI | `ShareNotificationsPanel` 内の小さな設定節。操作成否は既存の通知 notice 枠（L-166）。トグル極性は §7 |
| 配信頻度 | **非目標**。ダイジェスト・ポーリング間隔・「即時以外」の UI／列は作らない（即時のみ） |
| 共有解除 | `share_notifications` は既存どおり削除。`share_notification_prefs` はユーザー単位のため **消さない**（`share_user_emails` と同方針） |
| prefs 読取／書込失敗 | 配信判定での読取失敗は **配信する側に倒す**（黙ってミュートしない）。GET／PATCH の失敗は既存どおり `storage-error` 等で返す |

## 2. 目標

利用者がコメント通知（アプリ内・メール）を全部ミュートしたり、種類別・メールのみを止めたりできるようにする。

## 3. 非目標

- ダイジェストまとめ送信・配信頻度・スケジュール（即時のみ）
- ポーリング／プッシュ／Notification API（#83 非採用済み）
- マップ単位・スレッド単位のミュート（ユーザー単位のグローバル prefs のみ）
- 他人の prefs の読取・書込
- クライアントへの email / `sub` 公開
- HTML メールテンプレートの変更

## 4. データ

### 4.1 `share_notification_prefs`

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

手順は `docs/setup/share-setup.md` に 4.1c 節として追記する。

### 4.2 既定値と upsert

- 行が無い／読取結果が null → 既定 prefs（すべて on、`muted_all=false`）
- PATCH は `INSERT … ON CONFLICT(user_id) DO UPDATE`（L-862）。存在確認 SELECT→分岐 INSERT/UPDATE はしない
- 部分更新: 送られたキーだけ更新。省略キーは既存値（または新規行なら DEFAULT）を維持

## 5. 配信ゲート

`createShareNotificationService` に任意依存 `prefsStore: { getPrefs(userId) }`（または同等）。**未注入時は prefs 無し／null と同様にすべて配信**（ゲート実質 no-op。#89 の email 未注入時 skip とは逆側＝配信する）。

`insertForRecipients` 内:

1. 各 `recipientUserId` について prefs を取得（失敗・null → 既定＝配信する）
2. `muted_all` または kind 対応列が off → **その受信者はアプリ内 INSERT もメールも行わない**
3. 残った受信者へ既存どおり INSERT＋trim
4. メールループ: 各受信者で prefs を再確認し、`email_enabled=0` または（再取得で）ミュート／種類 off なら send しない。未注入の email 依存は従来どおり skip

通知 INSERT 失敗時の補償（`deleteByIds`）のあとにメールは送らない（#89 と同じ）。

## 6. API

| 方法 | 所有者 | トークン（comment） |
| --- | --- | --- |
| GET | `/api/share/maps/[id]/notification-prefs` | `/api/share/view/[token]/notification-prefs` |
| PATCH | 同上 | 同上 |

- 認証: 既存の comment／通知 API と同じくセッション必須（`requireActor: true`）
- view 権限リンクではコメント／通知と同様に不可（既存 scope 解決に従う）
- GET 応答例: `{ ok: true, value: { mutedAll: false, emailEnabled: true, replyEnabled: true, resolveEnabled: true, reopenEnabled: true, mentionEnabled: true } }`（すべて boolean・camelCase）
- PATCH 本文: 上記キーのサブセット（値は boolean のみ）。未知キー・`email`・`sub` は `hasOnlyKeys` により invalid-request
- レート制限・scope ヘッダは既存 notifications ハンドラと同型

## 7. UI

- `ShareNotificationsPanel` に「通知設定」節を追加
  - トグルと列の対応（ON の意味を固定）:
    | UI ラベル | ON のとき | OFF のとき |
    | --- | --- | --- |
    | すべてミュート | `mutedAll=true` | `mutedAll=false` |
    | 返信 | `replyEnabled=true`（配信する） | `replyEnabled=false` |
    | 解決 | `resolveEnabled=true` | `resolveEnabled=false` |
    | 再開 | `reopenEnabled=true` | `reopenEnabled=false` |
    | メンション | `mentionEnabled=true` | `mentionEnabled=false` |
    | メールで受け取る | `emailEnabled=true` | `emailEnabled=false` |
  - 読み込み中・保存失敗は既存 notice（sequence）で伝える。コメント操作の ShareNotice と相互クリアしない（L-166）
- props で prefs 状態と `onChangePrefs`（または load／save コールバック）を受け取る。データ取得は既存 `useShareNotifications` 系フックに寄せる
- ダイジェスト・頻度の UI は置かない

## 8. 文書・ロードマップ（L-203 同コミット追随）

grep して揃える対象（「ミュートは #90」「未実装の見送りはミュート」「Phase 38 見送り残り」等）:

- `docs/specifications/features.md`（Phase 38 表・40 章・非目標）
- `ROADMAP.md`（現在地・候補098・#90 行。Phase 38 見送りの未実装が無ければその旨）
- `docs/architecture/overview.md`
- `docs/setup/share-setup.md`（4.1c DDL・非目標の #90 完了）
- `docs/testing/browser-test-cases.md`（AQ 前提。実 D1 prefs は未実施と明記可）
- `docs/README.md`（該当一行）

親設計・#89 設計は **履歴文書**として残し、冒頭に「ミュート・配信設定は #90 で実装」注記を 1 行足すだけにする（当時の非目標表は書き換えない）。

## 9. 知見

- L-001: prefs 読取失敗で黙ってミュートしない（配信側に倒す）。メールは引き続き best-effort 境界
- L-1032: prefs API に email／`sub` を出さない・受け取らない
- L-862: prefs 保存は単一 upsert
- L-203: §8 の一覧を同変更で揃える
- L-166: prefs 操作の notice は通知パネル枠を使い、コメント操作 notice と相互クリアしない
- L-059: D1 実挙動はモック＋手順書。実環境確認は AQ で未実施と書く

## 10. テスト方針（TDD）

1. prefs store: get 無し→null／upsert／部分更新／上書き
2. `insertForRecipients`: muted_all・kind off で INSERT も send も無し；email_enabled=0 で INSERT あり・send 無し；prefs 無しは従来どおり両方；**`getPrefs` が throw／reject しても INSERT と send を行う**（黙ってミュートしない。L-001）
3. GET／PATCH API: 認証必須・許可キーのみ・応答に email 無し・他人 userId を指定できない
4. UI: トグル表示・保存コールバック・失敗 notice；**prefs 操作の notice がコメント操作の ShareNotice を消さない／消されない**（相互クリア禁止。L-166）
5. 共有解除が `share_notification_prefs` を DELETE しない回帰
