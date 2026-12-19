# #136 宛先別メール送信制限

## Global Constraints
同日の email-limit 設計に従う。TDD で失敗を確認して実装する。既存のアプリ内通知、設定、#128 の定型文を維持し、実送信・本番操作は行わない。

## Task 1 送信枠の確保と配信への適用
- client/src/server/share の新規制限器とテストで正規化、別宛先、同時予約、600秒境界、時間差のある予約を検証する。実際の SQL をローカル SQLite でも検証する。
- D1 で宛先ハッシュを主キーに直近3時刻を保持する。ミリ秒精度で単一 UPSERT RETURNING を使う。docs/setup に追加用 SQL と既存のセットアップ手順を用意する。
- shareNotificationService と createShareApiDeps のメール送信経路に組み込む。制限器欠落・障害・超過時は送信せず、通知は残す。異なるマップ・通知種別でも上限共有、本文完全一致、無効時の予約なしをテストする。関連 Jest と型検査を実行する。
- Interfaces は宛先を受け Promise<boolean> を返す予約関数。送信枠の実装と配信統合をテストごとに分けてコミットする。

## Task 2 ROADMAP.md
Task 1 の実装と SQL 手順に合わせて完了項目、現在地、進行中 Phase、次の未完了項目、最終更新を記載する。親が client で npm run verify を実行する。
