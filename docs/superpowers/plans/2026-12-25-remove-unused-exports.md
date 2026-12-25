# カード #198 実装プラン: 本体から使われていない関数・定数・型の削除

- 設計書: `docs/superpowers/specs/2026-12-25-remove-unused-exports.md`
- 対象カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/198?project=5
- 実行方式: サブエージェント駆動（`AGENTS.md` 準拠。1 タスクずつ新しい実装サブエージェントを起動し、完了ごとに別のサブエージェントで二段階レビューを行う）

## Global Constraints

- すべての返答・コメント・ドキュメントは日本語で書く（識別子・コマンド・技術用語は英語可）。
- 画面・API の動作は変えない。
- 消すテストは、削除対象の関数だけを確かめるものに限る。ほかの動作も確かめているテストは、本体で使われている入口を通す形に書き換える。
- 削除に伴い未使用になった import やヘルパーだけを一緒に消す。
- 設計書 §3 の「残すもの」は触らない。
- コミットは行わない（後続の `commit-ja` で機能の領域ごとに 5 コミットへ分ける）。

---

## Task 1: サーバー・共有・共同編集・テスト補助の未使用コードを削除する

**対象ファイル**:
- `client/src/server/aiAssist/aiAssistConfig.ts`: `AI_ASSIST_DEFAULT_ALLOWED_HOSTS` と未使用になる `DEFAULT_ALLOWED_HOSTS` の import を削除
- `client/src/server/stt/sttConfig.ts`: `STT_DEFAULT_ALLOWED_HOSTS` と未使用になる `DEFAULT_ALLOWED_HOSTS` の import を削除
- `client/src/testing/mockNextDynamicSync.ts`: `nextDynamicLoaderEntries` のみ削除（`NextDynamicLoaderEntry` と `entries` は他関数で使用中のため残す）
- `client/src/domain/share/shareNotificationMessages.ts`: `ShareNotificationMessageKey` 型を削除
- 削除: `client/src/domain/share/planPublishTransition.ts`
- 削除: `client/src/domain/share/__tests__/planPublishTransition.test.ts`
- `client/src/domain/collab/collabUndoManager.ts`: `collabLocalTransact` を削除
- `client/src/domain/collab/__tests__/collabUndoManager.test.ts`: `doc.transact(..., COLLAB_LOCAL_ORIGIN)` に書き換え
- `client/src/server/collab/collabConfig.ts`: `resolveCollabWsOrigin` を削除
- `client/src/server/collab/__tests__/collabConfig.test.ts`: `readCollabEnvConfig(...)?.wsOrigin ?? null` を通す形に書き換え

**検証**: `cd client && npx jest src/domain/collab/__tests__/collabUndoManager.test.ts src/server/collab/__tests__/collabConfig.test.ts src/server/aiAssist/__tests__/aiAssistConfig.test.ts src/server/stt/__tests__/sttConfig.test.ts`

---

## Task 2: マップライブラリ・テンプレート・ピンの未使用コードを削除する

**対象ファイル**:
- `client/src/domain/mapLibrary/mapLibraryMessages.ts`: `branchExtractStoredErrorMessage` を削除
- `client/src/domain/mapLibrary/__tests__/mapLibraryMessages.test.ts`: 該当テストのみ削除
- `client/src/domain/mapLibrary/mapIndex.ts`: `selectNextMapAfterRemoval` を削除
- `client/src/domain/mapLibrary/__tests__/mapIndex.test.ts`: 該当テストのみ削除
- `client/src/domain/mapLibrary/mapConflictMessages.ts`: `conflictNotice` / `externallyDeletedNotice` / `externalUpdateNotice` の 3 関数を削除（メッセージ定数は残す）
- `client/src/domain/mapLibrary/__tests__/mapConflict.test.ts`: 該当 3 アサーションのみ削除（unused import 整理）
- `client/src/domain/templates/builtinTemplates.ts`: `listBuiltinTemplates` を削除
- `client/src/domain/templates/__tests__/builtinTemplates.test.ts`: 本体利用の入口 `findBuiltinTemplate` と `listBuiltinTemplateSummaries` を通す形に書き換え
- `client/src/domain/pins/pinsModel.ts`: `createEmptyNodePins` を削除
- `client/src/domain/pins/__tests__/pinsCodec.test.ts`: 該当テストのみ削除
- `client/src/services/persistence/__tests__/nodePinsStorage.test.ts`: `pins: []` に書き換え

**検証**: `cd client && npx jest src/domain/mapLibrary/__tests__/mapLibraryMessages.test.ts src/domain/mapLibrary/__tests__/mapIndex.test.ts src/domain/mapLibrary/__tests__/mapConflict.test.ts src/domain/templates/__tests__/builtinTemplates.test.ts src/domain/pins/__tests__/pinsCodec.test.ts src/services/persistence/__tests__/nodePinsStorage.test.ts`

---

## Task 3: ノード・配置・永続化・設定の未使用コードを削除する

**対象ファイル**:
- `client/src/domain/nodes/layoutNodesIfChanged.ts`: `shouldLayoutAfterGeometryChange` を削除
- `client/src/domain/nodes/__tests__/layoutNodesIfChanged.test.ts`: 該当 `describe` のみ削除
- `client/src/domain/persistence/mapDocumentNodeLocked.ts`: `projectMapDocumentNodeLocked` を削除
- `client/src/domain/persistence/__tests__/mapDocumentNodeLocked.test.ts`: 該当 `describe` のみ削除
- `client/src/domain/nodes/labelTextStyle.ts`: `areLabelTextStylesEqual` を削除
- `client/src/domain/nodes/__tests__/labelTextStyle.test.ts`: 該当 `describe` のみ削除
- `client/src/config/shapes.ts`: `TREE_VERTICAL_GAP` を削除
- `client/src/domain/nodes/__tests__/nodeAutoLayout.test.ts`: `SIBLING_VERTICAL_GAP * 2` に書き換え（import も更新）

**検証**: `cd client && npx jest src/domain/nodes/__tests__/layoutNodesIfChanged.test.ts src/domain/persistence/__tests__/mapDocumentNodeLocked.test.ts src/domain/nodes/__tests__/labelTextStyle.test.ts src/domain/nodes/__tests__/nodeAutoLayout.test.ts`

---

## Task 4: マップ関係・グループの未使用コードを削除する

**対象ファイル**:
- `client/src/domain/map/relationConflict.ts`: `relationConflictKey` を削除
- `client/src/domain/map/__tests__/relationGroupModel.test.ts`: `relationConflictKey` の import と検証を削除し、`describe` 名を `"canCommitRelation"` に合わせる（`canCommitRelation` の検証は残す）
- `client/src/domain/map/mapRelationMutation.ts`: `withRelations` と、未使用になる `import type { NodeMapState } from "@/types/nodeMapState";` を削除
- `client/src/domain/map/mapGroupGeometry.ts`: `computeGroupAabb` を削除
- `client/src/domain/map/__tests__/mapGroupGeometry.test.ts`: AABB 検証 3 件を `listDrawableMapGroups` を通す形に書き換え

**検証**: `cd client && npx jest src/domain/map/__tests__/relationGroupModel.test.ts src/domain/map/__tests__/mapGroupGeometry.test.ts`

---

## Task 5: 設計文書とロードマップを更新する

**対象ファイル**:
- `docs/architecture/config.md`: `TREE_VERTICAL_GAP = 80` の記述を削除
- `docs/architecture/domain.md`: `areLabelTextStylesEqual`, `relationConflictKey`, `selectNextMapAfterRemoval` の記述を削除
- `ROADMAP.md`: 「現在地」の #197 の行を #198 の内容に更新（最終更新は `2026-12-25`、チェックボックスは変えない）
- `docs/roadmap-history.md`: `## 改善と検証の記録` の先頭に #197 の 1 行を移動（重複なし）

**検証**: `git grep -nE "TREE_VERTICAL_GAP|areLabelTextStylesEqual|relationConflictKey|selectNextMapAfterRemoval" -- docs/architecture/` で 0 件を確認する。

---

## 最終検証（全タスク完了後）

`cd client && npm run tailwind:scan && npm run lint && npm run test:layers && npm run typecheck && npm test -- --maxWorkers=2 && npm run build`（必要に応じて `cd client && npm run verify`）を実行し、すべての項目が通過することを確認する。
