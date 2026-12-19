# #135 レート制限の効率化
**Goal** IPv6 の枠を /64 単位に揃え、毎回の全走査をなくす。
**Architecture** 信頼済みIPの選択後に正規化し、固定窓を持つ共有リミッタの記憶量を制限する。
**Tech Stack** TypeScript、node:net、Jest
**Spec** ../specs/2026-12-20-rate-buckets.md
## Global Constraints
設計全文を守る。テストで RED を先に確認。client で関連 Jest、型検査。外部送信なし。親が責務別コミット。
## Review Focus
圧縮表記、ゾーン、IPv4 射影、信頼ヘッダー、満杯時の回収と計算量。

### Task 1 IP 集計と固定窓
- [ ] client/src/server/clientIp/trustedClientIp.ts と IP 枠の利用側を確認し、信頼済み値から IPv6 を正規化する。同一 /64 の別アドレスが実際に同じ枠で拒否されるテスト、別 /64、表記差、ゾーン、IPv4 射影と unknown をテスト。
- [ ] server/share/shareRateLimit.ts の全走査を削減し、既定上限10,000を導入。時刻注入で期限境界・時計の逆行・上限時の拒否・既存枠・回収・size をテスト。通常・満杯いずれも毎回全走査しないことを時間測定に依存せず検証。共有、共同編集、STT、CSP の回帰テスト。
Interfaces: take と size は既存互換。IPv6 /64 と IPv4 射影の集計は設計どおり。

### Task 2 資料と ROADMAP
- [ ] docs/specifications/api.md、SECURITY.md と関連手順を Task1 に合わせる。複数台の前段合算制限と満杯時の拒否、プロキシ要件を明記。ROADMAP.md の現在地・該当項目・次の未完了・最終更新を更新。git diff --check。親が client で npm run verify。
