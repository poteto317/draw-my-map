# 共有閲覧・コメント API の D1 往復まとめ（設計）

- かんばん: #114「パフォーマンス[中] 共有閲覧とコメント API の D1 への直列の往復をまとめる」
- 作成日: 2026-12-11

## 背景と現状

- D1 は Node からクエリごとに Cloudflare REST へ HTTP する（`D1Client.exec`。1 リクエスト 1 文、`result[0]` のみ。batch / 複数文なし）。
- **共有閲覧**（`GET /api/share/view/:token`）: `findLinkByTokenHash` → `getMap` → `getRevision` が直列（D1 3 回）のあと R2 GET。map / revision は前段の id に依存するため `Promise.all` 不可。
- **コメント一覧**（token 経路）: アクセス解決で `findLinkByTokenHash` + `getMap`（D1 2 回、**revision は見ない**）のあと `listThreadsByMap` → `listCommentsByMap` が直列（さらに D1 2 回）。合計 4 回。
- `loadCurrentShareDocument` は token を持たず、渡された map の `getRevision` → R2 → sha256 照合を行う（閲覧と投稿の両方）。
- 既存の並列化: 通知一覧の `Promise.all`。既存の JOIN: `listParticipants`。

## 決めたこと（推奨採用）

1. **閲覧の link + map + current revision（A）:** 閲覧専用の解決を 1 本の SQL にまとめ、閲覧成功パスの D1 を **3→1** にする。結合条件は必ず **現在リビジョン**（`share_revisions.id = shared_maps.current_revision_id`）とする（過去リビジョン行を拾わない）。`token_hash` 一致・未 revoke・`current_revision_id IS NOT NULL`・revision 行が存在。返す列は別名で衝突を避ける（例: `link_id` / `map_id` / `revision_id`、R2 用 `r2_key`、SQL 列 `content_sha256`→アプリの `contentSha256`）。R2 GET と sha256 照合は閲覧経路で、JOIN 結果の列から行い、**追加の `getRevision` を呼ばない**。投稿経路の `loadCurrentShareDocument` / `getRevision` は今回対象外。
2. **コメントのアクセス解決と一覧（A）:**
   - アクセス解決は **link ⋈ map のみ**（revision 表を JOIN しない）。
   - **未公開**（`current_revision_id` が null）: 現行のコメント token 解決と同じ判定に従う（現行が拒否なら拒否、許可なら許可。設計で挙動を変えない。実装前に `resolveShareLinkByToken` / コメント resolve の現行を正本にする）。
   - **公開済みだが revision 行が欠落**（id はあるが `share_revisions` に行が無い）: コメント一覧は現行どおり成功しうる（閲覧 JOIN とは別経路）。
   - `listThreadsByMap` と `listCommentsByMap` は `Promise.all`。片方失敗なら一覧全体失敗。
3. **完了の測り方（A）:** 成功パスの `d1.exec`（テストでは D1 向け `fetch`）回数。
   - 閲覧: **ハンドラ／`viewByToken` 成功パス全体**で **3→1**（解決関数の単体だけでは不合格。`getRevision` の渡し忘れを隠さない）。R2 は数えない。R2 欠落・sha256 不一致は現行どおり `not-found`（または現行の失敗種別）を結合テストで固定。
   - コメント一覧（token）: **4→3**（解決 1 + threads 1 + comments 1）。threads/comments の **直列依存が無いこと**をテストで固定。
   - ビュー API とコメント API を画面で 1 本にまとめない。

## 要件

1. **閲覧の D1 往復を減らす**
   - 境界: token → link・map・**current** revision を 1 クエリで返す関数（例: `resolveShareViewByToken`）。`resolveShareLinkByToken`（link+map）とは分ける。
   - JOIN: `share_revisions.id = shared_maps.current_revision_id`。同名 `id` は SQL 別名必須。
   - 閲覧の document 組み立ては JOIN 結果の `r2_key` / `content_sha256` から R2 を読み照合する。成功パスで `getRevision` を呼ばない。
   - 投稿など他経路は壊さない。
   - テスト: (a) `viewByToken`（または HTTP ハンドラ）成功で D1 1 回。(b) revoke / `current_revision_id` null / current revision 行なし → 現行と同じ失敗。(c) R2 欠落・hash 不一致 → 現行と同じ失敗。(d) 別名の列で正しい revision の文書を返す。

2. **コメント一覧の D1 待ちを減らす**
   - token のアクセス解決は link⋈map の 1 クエリ（revision 表なし）。`resolveShareLinkByToken` を JOIN 化してよい（他の token 操作も link+map のまま 1 クエリ化）。
   - **未公開 vs revision 行欠落**は上記「決めたこと」のとおり現行挙動を変えない（テストで両方を固定）。
   - threads と comments は `Promise.all`。並列開始をテストで固定。
   - テスト: コメント一覧成功で D1 3 回。

3. **完了条件**
   - 上記回数・失敗・列のテスト。既存結合が緑。
   - overview 1〜2 文。ROADMAP に #114 と回数（閲覧 3→1、コメント一覧 4→3）。本番レイテンシ実測は未実施でよい。

## 対象外

- R2 のまとめ、ビュー API とコメント API の HTTP 統合。
- D1 REST batch / Workers `db.batch`。
- threads⋈comments の 1 JOIN（今回は Promise.all）。
- 投稿経路の revision 取得のまとめ。
- #115（fetch タイムアウト）、#116（索引）本体。
- 書き込みのトランザクション化。

## 適用する知見

- L-060、L-203 / L-355。

## リスクと緩和

- **閲覧 JOIN の列:** R2 に必要な列を落とさない。テストで document 取得まで通す。
- **コメント解決に revision を入れない:** 現行の成功を `not-found` に変えない。
- **Promise.all の片方失敗:** 一覧全体を失敗にする。
