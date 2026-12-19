# 認証基盤の移行判断（#126）

2026-12-19 時点では既存アプリの Auth.js を継続する。#103 の固定方針を保つ。移行実装やカード起票は行わない。判断を docs/architecture/auth-decision.md に記録し、ROADMAP.md から参照する。

- 利用範囲は client/src と client/jest.setup.ts の文字列参照で再計測する。Google のみ、DB アダプターなしの JWT セッション、Google sub と D1 の所有者・通知・参加者の関係を示す。
- 上流の既存利用者向け方針、npm の配布版、GitHub Releases と GHSA、監査日と結果に基づき修正実績と将来の保証を区別する。
- Better Auth でもステートレス運用が可能。移行するときは Google sub の同一性、サーバーと画面、Jest、再ログインを検証する。運用開始前に切り替える利点も比較し、判断を見直す条件を定める。
- 成果物は文書のみ。秘密・個人情報の記載、認証処理や依存の変更は行わない。
- 監査環境は Node.js 24.15.0、npm 11.12.1、client で npm audit --omit=dev と明記する（L-1599）。
