# 共有閲覧・コメント D1 往復まとめ 実装プラン

> **For agentic workers:** AGENTS.md に従い `superpowers:subagent-driven-development` でタスクごとに進める。

**Goal:** 共有閲覧の D1 を 3→1、コメント一覧（token）の D1 を 4→3（threads/comments 並列）にし、呼び出し回数をテストで固定する。

**設計書:** `docs/superpowers/specs/2026-12-11-share-d1-roundtrip-batch-design.md`

**Tech Stack:** TypeScript、D1 REST（`D1Client.exec`）、Jest。

## Global Constraints

- TDD。`cd client && npx jest <file>`。末尾 `tsc --noEmit`。
- コミット禁止（メインがまとめる）。新依存禁止。一括フォーマット禁止。
- D1 batch / 複数文は使わない。ビュー API とコメント API を統合しない。
- コメント解決に revision 表を INNER JOIN しない。
- 本番コードの正本パスは `client/src/server/share/`。

---

### Task 1: link⋈map の 1 クエリ解決

**Files**

- 変更: `client/src/server/share/shareStore.ts`（インターフェース **必須** + D1 実装）
- 変更: `client/src/server/share/testing/memoryShareStore.ts`（**必須**。同じメソッド）
- 変更: `client/src/server/share/resolveShareLinkByToken.ts`
- 変更: 関連テスト（`resolveShareLinkByToken` / shareStore / コメント resolve）
- **維持:** `findLinkByTokenHash` は失効行を返す現行のまま（JOIN メソッドに置き換えない）。

**Interfaces**

```ts
// ShareStore（memory も実装必須）
findLinkAndMapByTokenHash(tokenHash: string): Promise<{
  link: ShareLinkRecord;
  map: SharedMapRecord; // permission, currentRevisionId を含む
} | null>;

// SQL（D1）: share_links AS l INNER JOIN shared_maps AS m ON m.id = l.shared_map_id
// WHERE l.token_hash = ? AND l.revoked_at IS NULL
// SELECT は id/created_at 衝突を避ける別名必須。例:
//   l.id AS link_id, m.id AS map_id, m.permission AS map_permission,
//   m.current_revision_id AS map_current_revision_id, ...
// revision 表は結合しない（SQL 文字列に share_revisions が無いことをテストで断言）
```

- `resolveShareLinkByToken` はこの 1 クエリだけを使う。

**手順**

- [x] テスト RED: (1) `resolveShareLinkByToken` + **D1 store** 成功で `d1.exec` **1 回**（store メソッド単体の 1 回だけでは不合格）。(2) 発行 SQL に `share_revisions` が無い。(3) SELECT に `map_permission` / `map_current_revision_id`（または同等別名）がある。(4) revoke / 未公開は現行挙動。
- [x] 実装（ShareStore + memory + resolve）→ jest + tsc。

### Task 2: 閲覧用 link⋈map⋈current revision

**Files**

- 追加: `client/src/server/share/resolveShareViewByToken.ts`
- 変更: `client/src/server/share/shareStore.ts` + `memoryShareStore.ts`（閲覧 JOIN メソッドが必要なら）
- 変更: `client/src/server/share/shareService.ts`（`viewByToken`）
- 追加/変更: 閲覧用 document 読込（例: `loadShareDocumentFromRevision`）。**`loadCurrentShareDocument(store, map)` は投稿用にシグネチャ維持**し、内部で `getRevision` する現行のまま。
- 変更: `client/src/server/share/__tests__/handleShareApi.test.ts` 等
- 計測: **`viewByToken` / handleView 成功パス全体**の `d1.exec` = 1。R2 fetch は数えない。

**Interfaces**

```ts
type ShareViewBundle = {
  link: ShareLinkRecord;
  map: SharedMapRecord; // permission 必須
  revisionId: string;
  r2Key: string;
  contentSha256: string;
};

resolveShareViewByToken(...): Promise<Result<ShareViewBundle, ...>>
// SQL に必ず: share_revisions.id = shared_maps.current_revision_id
// 別名: link_id, map_id, revision_id, r2_key, content_sha256, map_permission, ...

// 閲覧:
const bundle = await resolveShareViewByToken(...)
const doc = await loadShareDocumentFromRevision(r2, bundle) // getRevision なし
// 投稿: loadCurrentShareDocument(store, map) 維持
```

**手順**

- [x] テスト RED: (a) view 成功で D1 1 回。(b) SQL に `share_revisions.id = shared_maps.current_revision_id`（または同等）があること + 過去 revision 行があっても **current** の文書が返る。(c) revoke / null current / revision 行なし → 現行失敗。(d) R2 欠落 → `not-found`。(e) hash 不一致 → `storage-error`。(f) 戻りに `permission` / `r2Key` / `contentSha256`。
- [x] 実装 → jest + tsc。

### Task 3: コメント一覧の threads∥comments

**Files**

- 変更: `client/src/server/share/shareCommentService.ts`（`commentStore` の list を `Promise.all`）
- 変更: コメント関連テスト（token 経路の結合）

**Interfaces**

```ts
const [threads, comments] = await Promise.all([
  commentStore.listThreadsByMap(mapId),
  commentStore.listCommentsByMap(mapId),
]);
```

- アクセス解決は Task 1（`resolveShareLinkByToken` → D1 1）。
- 回数: shareStore + commentStore が共有する **`d1.exec` 合計 3**（解決 1 + list 2）。
- 並列 RED: 片方の list の Promise が settle する **前に**もう片方の `d1.exec`（または list 呼び出し）が始まっていないと不合格（直列のまま緑にしない）。
- revision 行欠落 + **token 解決を通す**結合で一覧成功。

**手順**

- [x] テスト RED → 実装 → jest + tsc。

### Task 4: overview / ROADMAP / verify

**Files**

- `docs/architecture/overview.md`（1〜2 文）
- `ROADMAP.md`（#114、閲覧 3→1、コメント一覧 4→3）

**手順**

- [x] 文書更新。
- [x] `cd client && npm run verify`。

**完了条件:** overview・ROADMAP に #114 と回数。verify 成功。

---

## Spec coverage

| 要件 | Task |
|------|------|
| コメント解決 link⋈map | 1 |
| 閲覧 JOIN・閲覧専用 document 読込 | 2 |
| コメント Promise.all | 3 |
| 文書 | 4 |
