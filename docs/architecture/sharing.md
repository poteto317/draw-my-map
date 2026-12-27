# 共有の基盤と閲覧公開（Phase 37・候補094・095）

[設計概要と依存関係に戻る](overview.md)

編集の正本は従来どおり `localStorage`（MapLibrary）。公開の正本は Cloudflare D1（メタ）＋ R2（MapDocument V3 スナップショット）です。所有者は Auth.js Google（`src/auth.ts`・`/api/auth/[...nextauth]`）で識別し、未ログインでもローカル編集は可能です。共有操作だけログイン必須です。

閲覧の成功パス（`GET /api/share/view/:token`）は、リンク・共有マップ・現在リビジョンを 1 本の JOIN（`resolveShareViewByToken`。結合は `share_revisions.id = shared_maps.current_revision_id`）で取り、D1 の `d1.exec` を 3 回から 1 回にした（#114。文書本体は JOIN が返す `r2Key` から R2 を読み、投稿経路の `loadCurrentShareDocument` は従来どおり `getRevision` を呼ぶ）。コメント一覧（token）のアクセス解決はリンクとマップだけの JOIN（`resolveShareLinkByToken`。revision 表は結合しない）にし、スレッドとコメントの取得は `Promise.all` なので、D1 は 4 回から 3 回（解決 1 + 一覧 2）になる。

D1・R2・共同編集 Worker・Resend への外向き fetch には、呼び出しごとに新しい `AbortSignal.timeout` を渡す（#115。値は `client/src/server/common/externalFetchTimeouts.ts` に集約し、D1 は 8 秒、R2 は 10 秒、共同編集 Worker は 10 秒、Resend は 8 秒）。時間切れは新しいエラー種別を足さず既存の失敗になる。D1 は `D1QueryError`（`failed`。`no-such-table` とは区別しない）、R2 は `r2-request-failed`（`getObject` の本文の読み込みも同じ）、共同編集は各メソッドの失敗理由（`seed-failed`・`export-failed`・`connection-count-failed`・`revoke-failed`・`destroy-failed`。`export-empty` にはしない）、Resend は `resend-network-error`。共有・コメント API では従来どおりの 502 `storage-error` になり、メール送信の時間切れは握りつぶされてコメントとアプリ内通知の結果を変えない。リトライはしない。collab-worker（Worker 側）の外向き fetch は対象外。

- **ドメイン**（`domain/share/`）: `tokenHash`・`shareLinkPermission`・publish／リンク計画・`shareLocalMeta`（未共有／present／read-error を分離）・固定文言 `shareMessages`・`ShareResult`。
- **共通設定**（`server/common/`）: `readShareEnvConfig`（`CF_SHARE_*`、トークン秘密は専用の `CF_SHARE_TOKEN_SECRET`。`server/secrets/dedicatedSecret.ts` の `readDedicatedSecret` で読み、`AUTH_SECRET` へのフォールバックは `NODE_ENV` が `development`・`test` のときだけ）と D1／R2 クライアントの生成を担う。
- **共有ルート**（`app/api/share/`）は GET に `shareRead`、POST・PATCH・DELETE に `shareMutation` を使い、パスパラメータがある場合はそれぞれの `WithParams` 版を使う。`server/share/shareRoutes` は変更時にまず `checkMutationRequest` で検査し、検査が返したエラー応答をそのまま返す。各リクエストで依存を生成し、未設定なら `notConfiguredResponse` を返す。設定済みの場合だけ必要なパスパラメータを解決してハンドラを呼ぶ。
- **共有 API**（`server/share/`）は通知メール設定、公開 origin の解決、`handleShareApi`／`shareService`、レート制限の方針、404 への応答統一を担う。ストア（D1・R2）の例外は、`server/common/` の `guardStorage` で生のメッセージを含まない `storage-error` に変える。共有のサービス、所有者の確認、コメントの権限の解決、リンクと文書の読み込みと、共同編集の `collabService` が使う。所有者の確認は `shareOwnership`（`requireOwnedMap`・`requireOwnedLink`）に置き、ストアの読み取りに失敗したときは「所有者でない」（`not-found`）とは扱わず、後続の書き込みや共同編集の切断を行わずに 502 の `storage-error` を返す。
- **API**: `GET/POST /api/share/maps`、`POST .../publish`・`.../links`、`POST /api/share/links/:id/revoke|reissue`、`DELETE /api/share/maps/:id`、`GET /api/share/view/:token`（失効・不明は 404）。
- **UI**: ヘッダー `ShareControl`／`ShareDialog`（必須 props・Result。一覧は `loading`／`ready`／`error`）。ローカルキャッシュは `draw-my-map.share-local-meta.v1` で、`useMapEditorShare` が `hooks/shareLocalMetaPersistence.ts` を通して読み書きする（保存に失敗しても共有の操作は成功のままにし、警告を出す）。閲覧は `/share/[token]` の `ShareViewer`（読み取り専用 Pixi＋折りたたみアウトライン）。マップとアウトラインの折りたたみは `useShareNodeCollapse` が持つ（状態はビューごと）。親子の関係が壊れた文書では、折りたたまずに全部を表示する。`MapEditor`・書き出し・共有操作はマウントしない。
- **非目標**: Magic Link／パスワード（#64 クローズ）、Supabase／Firebase・自前 Postgres・リンク内巨大スナップショット（#65 クローズ。正本は D1／R2）、常時クラウド正本（4B・4C。#66 クローズ。正本は localStorage＋明示 publish）、招待限定・パスワード付きリンク（6B・6C。#67 クローズ。正本はトークン URL・閲覧ログイン不要（6A））、自動公開・ポーリング（7B・7C。#68 クローズ。正本は明示「共有を更新」（7A））、Phase 37 での comment 権限・UI（#69 クローズ。Phase 38 で実装済み。正本は 40 章）、複数人のリアルタイム edit（Phase 39 で実装）。
