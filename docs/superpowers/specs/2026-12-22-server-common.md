# #165 サーバー共通処理
#114 完了、#135 の固定窓改善も適用済み。client/src/server/common に汎用の固定窓制限、バイト列・JSONの上限付き読取、共有と共同編集が使う設定解決を集める。#162 で Server に移した D1・R2・外部通信タイムアウトもこの共通ディレクトリに置き、common から server/share・collab・stt に逆依存しない。shareRateLimit.ts、shareBody.ts、shareConfig.ts の旧パスや互換用の再公開は残さない。
機能ごとのキー・上限・プロセス共有インスタンス、メール設定等は機能側に分離する。共同編集の共有ストア依存は getMap と findLinkByTokenHash に限定し、実ストアの作成は既存の組み立て箇所に残す。外部の挙動、HTTPステータス・本文・ヘッダー、設定キーと優先順、秘密の扱い、待ち時間、バケット掃除とIPv6の扱いは変えない。ソース参照を含むテスト・文書を更新し、server テストと client の npm run verify で確認する。
