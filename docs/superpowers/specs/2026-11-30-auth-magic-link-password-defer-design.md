# 認証: Magic Link / パスワード — 設計（#64）

対象: [かんばん #64](https://scrum-board-ajs5phscdq-an.a.run.app/items/64?project=5)  
親: Phase 37（#42）候補094 の代替 **2B・2C・2D**

## 決めたこと

1. **2B Magic Link・2C パスワードアカウント・2D 所有者ログインなしは実装しない**（見送りのままクローズ）。
2. **正本の所有者認証は Google OAuth（Auth.js）のみ**（既存 Phase 37）。
3. **コード変更なし。** features / ROADMAP / 親設計の見送り表で方針を正本化。
4. **非目標**: メール送信基盤、パスワードハッシュ保存、匿名所有者編集の共有開始。

## 根拠（既存実装との照合）

- `client/src/auth.ts` は Auth.js（next-auth v5）で **`providers: [Google]` のみ**。Magic Link・Credentials（パスワード）・匿名セッションは無い。
- セッションは JWT。Google `sub` を `session.user.id` として共有 API の所有者識別に使う（`jwt` / `session` コールバック）。
- 未ログインでもローカル編集は可能（コメントと設計どおり）。共有操作だけログイン必須。
- メール送信基盤・パスワードハッシュ用テーブル・所有者無ログインの共有開始 API はコードベースに無い。

## 文書更新

1. `docs/specifications/features.md` Phase 37 認証節に 2B/2C/2D 非採用を明記。
2. 親設計 `2026-11-26-phase37-share-view-link-design.md` の見送り一覧で #64 をクローズと明記。
3. `ROADMAP.md` で #64 完了。現在地は Phase 37 見送り #64 完了・次は #65。
4. `cd client && npm run verify`（コード変更なしの回帰）。
