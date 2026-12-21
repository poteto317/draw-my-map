# 8. Types Layer (`src/types/`)

[設計概要と依存関係に戻る](overview.md)

- **責務**: アプリケーション横断で共有される TypeScript 型定義、インターフェース、ユニオン型。
- **構成ファイル**:
  - `types/node.ts`: `Node`（`id`, `parentId`, `x`, `y`, `width`, `height`, `label`, `importance`, `illustration?`, `note?`, `links?`, `tags?`, `sources?`, `mapLinks?`, `locked?`, `layoutPinned?`, `labelFontSize?`, `labelBold?`, `labelUnderline?`, `icon?`, `kind?`）、`NodeSource`、`NodeMapLink`。
  - `types/nodeKind.ts`: `NodeKind`（`"question" | "conclusion" | "evidence" | "idea"`）、`NODE_KINDS`、`NODE_KIND_BAR_WIDTH_PX`、`NODE_KIND_BAR_CSS_VARS`、`NODE_KIND_BAR_FALLBACK_COLORS`（Pixi／SVG 用。DOM は CSS 変数）。
  - `types/nodeImportance.ts`: `NodeImportance`（`"high" | "medium" | "low"`）。
  - `types/nodeLayout.ts`: `NodeLayoutMode`（`"manual" | "auto"`）。
  - `types/nodeMapState.ts`: `NodeMapState`（`layoutMode`, `nodes`, 任意の `treeDirection?` / `layoutSpacing?` / `layoutStyle?` / `branchLayouts?` / `relations?` / `groups?`）。
  - `types/mapRelation.ts`: `MapRelation`、`RelationKind`、`RELATION_KINDS`（Phase 28）。
  - `types/mapGroup.ts`: `MapGroup`、`MAP_GROUP_LABEL_MAX_CODEPOINTS`（Phase 28）。
  - `types/mapCanvasSelection.ts`: `MapCanvasSelection`（`nodes` / `relation` / `group`）。
  - `types/nodeResolution.ts`: `ResolutionLevel`（`"high" | "medium" | "all"`）、`ResolutionFilterMode`（`"auto" | ResolutionLevel`）。
  - `types/labelFontSize.ts`: `LABEL_FONT_SIZES`、`LabelFontSize`。
  - `types/treeDirection.ts`: `TreeDirection`（`"lr" | "tb"`）。
  - `types/layoutSpacing.ts`: `LayoutSpacing`（`childGap`, `siblingGap`）。
  - `types/layoutStyle.ts`: `LayoutStyle`（`"orthogonal" | "radial"`）、`normalizeLayoutStyle` / `projectLayoutStyle` / `areLayoutStylesEqual`（Phase 29）。
  - `types/branchLayout.ts`: `BranchLayout`、`BranchLayoutDirection`、normalize／project／equal（Phase 29）。prune／remap／rewrite／append は `domain/map/branchLayoutLifecycle.ts`。
  - `types/viewport.ts`: `Viewport`、`ScreenSize`、`INITIAL_VIEWPORT`、倍率上下限、妥当性判定。
  - `types/mapViewSnapshot.ts`: `MapViewSnapshot`（viewport・選択・折りたたみ・解像度モードのメモリ上スナップショット）。
  - `types/mapDocument.ts`: `MapDocumentVersion`（`1 | 2 | 3`）、`MapDocumentV1`、`MapDocumentV3`、`MapDocument`、`MapDocumentResult<T>`。
  - `types/mapImageExport.ts`: 画像エクスポート関数シグネチャ型（`CreateSvgExport`, `DownloadImage`, `RasterizePng`）。※戻り値型参照のため `domain/imageExport/mapSvgDocument` の `MapSvgDocument` 型のみを `import type`（コンパイル時のみの型参照・実行時依存ゼロ）しています。
  - `types/illustrationGeneration.ts`: `IllustrationGenerationState`（`idle` / `generating` / `succeeded` / `failed` の判別共用体）。
  - `types/operationNotice.ts`: `OperationNotice`（`kind: "status" | "warning" | "error"`, `message: string`）。
  - `types/nodeSearch.ts`: `NodeSearchListItem`（検索の一致結果 `NodeSearchMatch` に、現在の表示で隠れているかを示す `hidden` を加えた候補）。※`domain/search/nodeLabelSearch` の `NodeSearchMatch` 型のみを `import type` しています。
  - `types/nodeLabelEditRequest.ts`: `NodeLabelEditRequest`（`nodeId`, `sequence`, `documentRevision`）。親の挿入の成功の後に、新しいノードのラベルの編集を始める要求（`NodeFocusRequest` と同じ形）。
  - `types/nodeFocusRequest.ts`: `NodeFocusRequest`（`nodeId`, `sequence`, `documentRevision`）。検索からの中央移動要求。
  - `types/revisionScopedNodeRequest.ts`: `RevisionScopedNodeRequest`（`nodeId`, `sequence`, `documentRevision`）。ノードへの要求の共通の形で、要求を発行する `hooks/useRevisionScopedNodeRequest.ts` と、要求を振り分ける `domain/map/nodeRequestProcessing.ts` が共有する（`NodeFocusRequest`・`NodeLabelEditRequest` はこれと同じ形）。
  - `types/mapStorageSession.ts`: `MapStorageSession`（`mapId`, `readBody`, `writeBody`, `registerFlush`, `registerBackupSnapshot`, `readBackupSnapshot`）と結果型 `MapBodyWriteResult`（`saved` / `failed` / `inactive`）・`MapFlushResult`（`saved` / `unchanged` / `failed`）。
  - `types/mapLibraryDialog.ts`: ダイアログの画面（`MapLibraryDialogScreen`、フォルダー管理系 3 画面を含む）、フォーカス先（`MapLibraryDialogFocusTarget`）、行操作型（`MapLibraryRowAction`, `MapLibraryTrashRowAction`, `MapLibraryFolderRowAction`）、ダイアログ内の通知（`MapLibraryDialogNotices`）。
  - `types/pendingMapNavigation.ts`: 他マップの特定ノードへジャンプする際の遷移完了待ち要求（`PendingMapNodeNavigation`: `mapId`, `sessionNumber`, `nodeId`, `token`）。
- **依存可能レイヤー**: なし（最下位層。ただし `types/mapImageExport.ts` から `domain/imageExport/mapSvgDocument` への `import type`、`types/nodeSearch.ts` から `domain/search/nodeLabelSearch` への `import type` のみ例外的に許容）
