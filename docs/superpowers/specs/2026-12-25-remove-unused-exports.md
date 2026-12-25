# カード #198 設計書: 本体から使われていない関数・定数・型の削除

- 対象カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/198?project=5
- タイトル: リファクタリング[低] 本体から使われていない関数・定数・型を削除する
- 作成日: 2026-12-25

## 1. 背景と目的

`client/src/` には、本体のどこからも使われずテストだけが参照している、またはどこからも参照されていない関数・定数・型が残っている。
これらを削除して、使われていないコードの修正漏れや誤認を防ぐ。画面・API の動作は変えない。

着手時の再調査では `client/`、`collab-worker/`、`docs/architecture/` を `git grep` で横断確認し、対象が本体から参照されていないことを確かめた。

## 2. 削除対象とテストの扱い

### 2.1 サーバー・共有・共同編集・テスト補助

| 対象 | ファイル | 扱い | テストの扱い |
| --- | --- | --- | --- |
| `AI_ASSIST_DEFAULT_ALLOWED_HOSTS` | `client/src/server/aiAssist/aiAssistConfig.ts` | export 定数と、未使用になる `DEFAULT_ALLOWED_HOSTS` の import を削除 | 参照なし |
| `STT_DEFAULT_ALLOWED_HOSTS` | `client/src/server/stt/sttConfig.ts` | export 定数と、未使用になる `DEFAULT_ALLOWED_HOSTS` の import を削除 | 参照なし |
| `nextDynamicLoaderEntries` | `client/src/testing/mockNextDynamicSync.ts` | export 関数 `nextDynamicLoaderEntries` のみ削除する（`NextDynamicLoaderEntry` と `entries` は同ファイルの他関数で使用中のため残す） | 参照なし |
| `ShareNotificationMessageKey` | `client/src/domain/share/shareNotificationMessages.ts` | export 型を削除 | 参照なし |
| `planPublishTransition` | `client/src/domain/share/planPublishTransition.ts` | ファイルごと削除 | `planPublishTransition.test.ts` を削除 |
| `collabLocalTransact` | `client/src/domain/collab/collabUndoManager.ts` | export 関数を削除 | `collabUndoManager.test.ts` を `doc.transact(..., COLLAB_LOCAL_ORIGIN)` に書き換え |
| `resolveCollabWsOrigin` | `client/src/server/collab/collabConfig.ts` | export 関数 `resolveCollabWsOrigin` を削除する（内部で `readCollabEnvConfig` を呼んでいるだけで、逆方向の依存はない） | `collabConfig.test.ts` を `readCollabEnvConfig(...)?.wsOrigin ?? null` を通す形に書き換え |

### 2.2 マップライブラリ・テンプレート・ピン

| 対象 | ファイル | 扱い | テストの扱い |
| --- | --- | --- | --- |
| `branchExtractStoredErrorMessage` | `client/src/domain/mapLibrary/mapLibraryMessages.ts` | export 関数を削除 | `mapLibraryMessages.test.ts` の該当テストのみ削除 |
| `selectNextMapAfterRemoval` | `client/src/domain/mapLibrary/mapIndex.ts` | export 関数を削除 | `mapIndex.test.ts` の該当テストのみ削除 |
| `conflictNotice` / `externallyDeletedNotice` / `externalUpdateNotice` | `client/src/domain/mapLibrary/mapConflictMessages.ts` | export 関数 3 件を削除（メッセージ定数は本体使用中のため残す） | `mapConflict.test.ts` の該当 3 アサーションのみ削除 |
| `listBuiltinTemplates` | `client/src/domain/templates/builtinTemplates.ts` | export 関数を削除 | `builtinTemplates.test.ts` を本体利用の入口 `findBuiltinTemplate` と `listBuiltinTemplateSummaries` に書き換え |
| `createEmptyNodePins` | `client/src/domain/pins/pinsModel.ts` | export 関数を削除 | `pinsCodec.test.ts` の該当テスト削除、`nodePinsStorage.test.ts` は `pins: []` に書き換え |

### 2.3 ノード・配置・永続化・設定

| 対象 | ファイル | 扱い | テストの扱い |
| --- | --- | --- | --- |
| `shouldLayoutAfterGeometryChange` | `client/src/domain/nodes/layoutNodesIfChanged.ts` | export 関数を削除 | `layoutNodesIfChanged.test.ts` の該当 `describe` のみ削除 |
| `projectMapDocumentNodeLocked` | `client/src/domain/persistence/mapDocumentNodeLocked.ts` | export 関数を削除 | `mapDocumentNodeLocked.test.ts` の該当 `describe` のみ削除 |
| `areLabelTextStylesEqual` | `client/src/domain/nodes/labelTextStyle.ts` | export 関数を削除 | `labelTextStyle.test.ts` の該当 `describe` のみ削除 |
| `TREE_VERTICAL_GAP` | `client/src/config/shapes.ts` | export 定数を削除 | `nodeAutoLayout.test.ts` を `SIBLING_VERTICAL_GAP * 2` に書き換え |

### 2.4 マップ関係・グループ

| 対象 | ファイル | 扱い | テストの扱い |
| --- | --- | --- | --- |
| `relationConflictKey` | `client/src/domain/map/relationConflict.ts` | export 関数を削除 | `relationGroupModel.test.ts` の `relationConflictKey` 検証を削除（`canCommitRelation` の検証は残す） |
| `withRelations` | `client/src/domain/map/mapRelationMutation.ts` | export 関数 `withRelations` と、未使用になる `NodeMapState` の型 import を削除する（他テストのローカル変数 `const withRelations` は別物のため変更しない） | 参照なし |
| `computeGroupAabb` | `client/src/domain/map/mapGroupGeometry.ts` | 同ファイル内でも未使用（`listDrawableMapGroups` は `computeIndexedGroupAabb` を直接呼ぶ）のため関数ごと削除 | `mapGroupGeometry.test.ts` の AABB 検証 3 件を `listDrawableMapGroups` を通す形に書き換え |

### 2.5 ドキュメント・ロードマップ

- `docs/architecture/config.md`: `TREE_VERTICAL_GAP = 80` の記述を削除。
- `docs/architecture/domain.md`: `areLabelTextStylesEqual`, `relationConflictKey`, `selectNextMapAfterRemoval` の記述を削除。
- `docs/specifications/` は歴史的な仕様記述も含むため今回は範囲外とし、`docs/architecture/` のみ更新する（カード #198 の指示「`docs/architecture` の記述も直す」に合わせる）。
- `ROADMAP.md`（「現在地」を #198 へ更新）と `docs/roadmap-history.md`（#197 の 1 行を履歴先頭へ移動）。

## 3. 残すものと理由

- カードで明示的に残す指定があるもの:
  - `setViewportCullingEnabled`, `emitStorageEventForTesting`, `resetCollabSecretWarnings`, `mergeShareNotificationPrefs`, `NODE_ATTRIBUTE_POLICY`, `buildHeaderRules`, `proxy`, `isDocumentContentEqual`
- 複数テストで利用されており、カードで「手間に見合わなければ残してよい」とされたもの:
  - `recompactYjsUpdate`（`client/src/server/collab/collabDocumentCodec.ts`）: 2 テストファイル 7 箇所で利用されているため残す。
  - `structureInputFingerprintOf`（`client/src/domain/aiAssist/aiStructureProposal.ts`）: 3 テストファイル 16 箇所で利用されているため残す。
- `client/src/domain/mapLibrary/mapConflictMessages.ts` の残り 6 関数（`conflictReloadSuccessNotice`, `conflictReloadNotAppliedNotice`, `conflictReloadGenerationMovedNotice`, `conflictSwitchMapRejectedNotice`, `conflictBranchMoveRejectedNotice`, `conflictRestoreRejectedNotice`）は、それぞれ `useMapConflictController.ts` / `useMapLibrary.ts` / `useMapLibraryBranchActions.ts` / `useMapLibraryBackupActions.ts` から呼ばれているため残す。

## 4. コミット分割方針

カードの指示どおり、機能の領域ごとに分ける。
1. `refactor(server): サーバー・共有・共同編集・テスト補助の未使用コードを削除する`（2.1）
2. `refactor(map-library): マップライブラリ・テンプレート・ピンの未使用コードを削除する`（2.2）
3. `refactor(nodes): ノード・配置・永続化・設定の未使用コードを削除する`（2.3）
4. `refactor(map): マップ関係・グループの未使用コードを削除する`（2.4）
5. `docs: カード #198 の設計書・実装プラン・設計文書・ロードマップを更新する`（2.5 + specs/plans）

## 5. 検証方針

- 各タスク完了時に、変更したテストファイルを `npx jest` で実行して通過を確認する。
- 全タスク完了後、`cd client && npm run tailwind:scan && npm run lint && npm run test:layers && npm run typecheck && npm test -- --maxWorkers=2 && npm run build`（必要に応じて `npm run verify`）で全項目通過を確認する。
