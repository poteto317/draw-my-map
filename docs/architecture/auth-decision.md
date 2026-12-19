# 認証基盤の選択（#126）

2026-12-19 時点では Auth.js を継続し、#103 の完全固定方針を維持する。運用開始前なら既存利用者への再ログイン案内やデータ移行の負担を抑えられる。一方、現状の Google ログインに機能上の不足はなく、上流には修正実績がある。今は認証と共有権限を一緒に移行するコストを避ける。移行実装とカード起票は行わない。

## 保守状況と残るリスク

[上流の方針](https://better-auth.com/blog/authjs-joins-better-auth)は新規開発に Better Auth を推奨し、既存の Auth.js 利用者向けに緊急修正とセキュリティ修正を続けるもの。調査日の [npm 配布タグ](https://registry.npmjs.org/-/package/next-auth/dist-tags)では next-auth の latest は 4.24.15、beta は 5.0.0-beta.32。client/package-lock.json の採用版は [next-auth 5.0.0-beta.32](https://github.com/nextauthjs/next-auth/releases/tag/next-auth%405.0.0-beta.32) と [@auth/core 0.41.3](https://github.com/nextauthjs/next-auth/releases/tag/%40auth/core%400.41.3)。両版は 2026-07-20 に公開され、[GHSA-7rqj-j65f-68wh](https://github.com/nextauthjs/next-auth/security/advisories/GHSA-7rqj-j65f-68wh) の修正を含む。

2026-12-19 に Node.js 24.15.0、npm 11.12.1 で client から `npm audit --omit=dev` を実行し、開発専用依存を除く報告は 0 件。未知の脆弱性や将来の修正提供はこの結果から判断できない。ベータ版の互換性変更や固定版への修正取り込みの遅れに備え、[SECURITY.md](../../SECURITY.md) に従い Dependabot と上流リリースを監視し、更新時に間接依存の差分も確認する。

## 移行時に守る条件

[認証設定](../../client/src/auth.ts)は Google OAuth のみで、DB アダプターを使わず JWT に Google の sub を保持し、session.user.id に渡す。共有と共同編集の createShareApiDeps.ts、createCollabApiDeps.ts は auth() の結果をアプリ用に変換する。ID が変わると D1 の所有者（shared_maps.owner_user_id）、通知先（share_notifications.recipient_user_id）、参加者（collab_participants.user_id）との照合が崩れる。

リポジトリ直下で `rg -l 'next-auth|@/auth\b' client/src client/jest.setup.ts` を実行すると、next-auth が 15 ファイル、@/auth が 6 ファイル、重複を除き 20 ファイルに該当する。テストを含む文字列検索であり、変更必須のファイル数は未確定。

[Better Auth のセッション管理](https://better-auth.com/docs/concepts/session-management)でも認証 DB なしの運用が可能。[移行ガイド](https://better-auth.com/docs/guides/next-auth-migration-guide)に沿って検討する際は次を検証する。

- [アカウントの識別子](https://better-auth.com/docs/concepts/database)である providerId と accountId の組から、Google の従来の sub と同じ値をステートレス構成でも取得できるか、同一アカウントで実証する。内部の user.id をそのまま流用せず、既存データへのアクセスと別ユーザーの拒否を確認する。
- 認証ルート、サーバーのセッション変換、画面の Provider とフック、Jest のモックを更新し、未ログイン時のローカル編集、ログイン・ログアウト、エラー表示を確認する。旧 Cookie の互換性を前提にせず、再ログイン後も権限が保たれることを確認する。

## 再評価の条件

運用開始前に保守状況を再確認する。上流が修正終了を告知した場合、影響のある脆弱性を修正版や緩和策で解消できない場合、Next.js 更新に追随できない場合、認証方式を追加する場合は、その時点で移行を再評価する。
