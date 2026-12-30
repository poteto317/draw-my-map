# 返信通知の D1 呼び出しをまとめる実装計画

**目的**　[かんばん #220](https://scrum-board-ajs5phscdq-an.a.run.app/items/220?project=5) と[設計](../specs/2026-12-30-batch-reply-notifications-design.md) に従い、返信とメンションの通知に必要な D1 の直列往復を削減する。

**構成**　対象者の読み取りをストアに、種類別の判定と一括保存を通知サービスに、返信の書き込みと補償、応答用の並列読み取りをコメントサービスに置く。パスはリポジトリ直下、npm コマンドは `client` 基準とする。

## Global Constraints

- Node.js 24、TypeScript、Jest と既存の D1Client を使う。依存、スキーマ、公開 API、通知の種類や権限を変えない。テストで修正前の失敗を確認した後に実装する。実時間、本番データ、外部サービスへの送信を前提にしない。SQL は既存手順の DDL による端末内 SQLite で実行する（L-059）。
- メンションを含み得る返信の対象を 1 文で取得し、配信前のアプリ内通知の設定取得、INSERT、上限整理を各 1 回以内とする。ID の可変長配列や通知は既存の JSON バインドを保つ（L-1118）。投稿の上限付き INSERT と失敗時の理由の判定は維持する（L-862）。応答とメールに内部 ID や秘密を載せない（L-1032）。
- 設定取得の失敗時は配信可の既定値。保存か整理に失敗したら用意した全通知の ID と今回のコメントを順に補償する。補償が失敗しても、後続の補償を試みる（L-001、L-053、L-1344）。保存と整理が済むまでメールを送らない。メール送信は各種類で 10 人ずつ設定・宛先を取り直し、最大 2 件を同時に処理して応答前に完了を待つ（L-8084、L-7591）。配信の失敗はアプリ内通知と投稿の成否に影響させない。
- タスクごとに別の担当者がテストと実装を行い、別の担当者が仕様と品質を確認してから次へ進む。親が設計と計画、各実装とそのテスト、仕様と履歴に分けてコミットする。

## Review Focus

1. 参加者の最新名とスレッドの著者順を混同せず、種類ごとの対象、配信設定、アプリ内通知の件数、補償、メールの再判定が維持されるか。
2. SQL の実行回数と読み取りの並行性を直接検査し、片方の失敗や削除と重なっても誤って再通知や再投稿を行わないか。

### Task 1: 返信とメンションの対象を一度に取得する

**Files**　`client/src/server/share/shareCommentStore.ts`、`client/src/server/share/testing/memoryShareCommentStore.ts`、`client/src/server/share/__tests__/shareCommentStore.replyParticipants.test.ts`、必要に応じて同じディレクトリの `memoryShareCommentStore.test.ts`、`shareCommentStore.test.ts`。

**Interfaces**　`ShareCommentStore.listReplyParticipants(sharedMapId, threadId)` は、マップの参加者を示す `participants: { userId: string; displayName: string }[]` とスレッドに現れた著者の `threadAuthorIds: string[]` を含むオブジェクトを Promise で返す。どちらも行為者を含み得る。Task 2 の通知サービスだけがこの組を使う。

- [x] RED　既存の DDL と D1Client 形式の SQLite 実行器、およびメモリストアで、出現順の重複除去、別スレッドでの改名、時刻が同じ場合の ID 順、同名の別人、対象外のマップ、対象スレッドが空の場合を検査する。既存の参加者一覧とスレッドコメントから求めた結果と比較し、追加する操作の D1 実行を 1 文に限定する。未実装で失敗を確認する。
- [x] GREEN　既存の参加者集計を生かして、対象スレッド内の最初のコメントの並びを取得する。既存の `listParticipants` の応答を変えない。新しい内部用の参加者は名前順を要件としない。最新名、最初の発言順とも作成時刻と同刻の ID に従う。メモリストアの障害注入も追加する。
- [x] `npm test -- --runInBand shareCommentStore memoryShareCommentStore` と型検査で結果を確認する。

### Task 2: 返信処理を一括保存と並列再取得に切り替える

**Files**　`client/src/server/share/shareNotificationService.ts`、`client/src/server/share/shareCommentService.ts`、`client/src/server/share/__tests__/shareNotificationService.test.ts`。関連テストは同じディレクトリの `shareCommentService.reply.test.ts` へも分けられる。

**Interfaces**　Task 1 の `listReplyParticipants` を半角の `@` を含む返信で使う。`notifyForReply` が返信とメンションの両方の保存結果を返し、`notifyForMentions` は新規スレッドの経路に残す。通知ストアの `deleteByIds` とメール配信の呼び出し契約は維持する。

- [x] RED　従来の 2 段階の保存を前提としたテストは失敗時の検査を残し、実際に行を保存した後の例外を再現する。返信のみ、メンションのみ、両方、自己除外、種類別ミュートで期待する行と、読取・設定・保存・整理の回数や引数を検査する。投稿者と同名の別人、投稿者の名前の先頭部分に名前が一致する別人に、投稿者名へのメンションが届かないことを返信経路で検査する。対象の取得失敗、保存・整理の応答喪失、補償自体の失敗、メールの配信途中で設定を変えるケースも含める。
- [x] RED　通知処理完了後のスレッドとコメントの読み直しについて、片方を保留したままもう片方の開始を検査し、処理の完了には両方が必要なことを確認する（L-7549）。消失と同時にコメント取得が失敗しても `not-found`、それ以外の読み取り失敗では `storage-error` になることを確認する。
- [x] GREEN　投稿者を含む全候補で `parseShareMentions` の最長一致と同名判定を済ませてから、投稿者を除外する。種類ごとに候補者を集め、設定と整理の対象にする ID の重複を除く。アプリ内通知の各行は種別、ID、受信者、要約を持ち、同一返信の作成時刻は共通とする。対象がなければ設定読み取りを省き、通知行がなければ保存以降も省く。返信メールの後でメンションのメールを処理し、配信直前の再取得を維持する。不要になったサービス間の補償用メソッドと二重呼び出しを除く。
- [x] GREEN　`reloadThreadView` が両読取を並列に開始し、`Promise.allSettled` 等で両結果を受けてスレッド側の結果を優先する。通知のために取得した内容は再利用しない。再取得の失敗を投稿の補償対象に含めない。
- [x] `npm test -- --runInBand shareNotification shareComment handleShareNotification handleShareComment createShareApiDeps emailLimit` と型検査を実行する。親が設計と同じ 4 条件で SQL と直列の段数を比較し、通知と応答の内容、配信停止、保存と整理の失敗時の補償を検証する。さらに端末内の Miniflare の D1 で 24 人を対象とし、2 種類の通知を同じ時刻で保存したときの一覧の ID 降順、上限 500 件、配信の組を確認する。

### Task 3: コメント通知の設計、履歴と ROADMAP.md を更新する

**Files**　`docs/architecture/comments.md`、`docs/specifications/features.md`、`docs/roadmap-history.md`、`ROADMAP.md`。

**Interfaces**　Task 1 の対象者と Task 2 の通知、補償、配信、再取得の順序と端末内での比較結果を使う。

- [x] 設計書に取得、設定、保存と補償の単位、メールの再判定と順序、配信後の読み直しを記す。機能仕様に同じ受信者への 2 種類の通知、保存失敗時の扱いを反映する。
- [x] 履歴に比較条件と実測値を記し、ロードマップの最終更新・現在地・完了欄を更新する。進行中の Phase、未完了の #205、次の未完了項目、履歴のリンクを維持し、リンク先と `git diff --check` を確認する。

タスクのレビュー完了後とマージ前に、親が `client` で `npm ci` と `npm run verify` を実行する。
