# Draw My Map データモデル・永続化仕様書

本書は、**Draw My Map** におけるデータモデル、TypeScript 型定義、JSON 永続化スキーマ（Version 1 〜 Version 3）、デコード・マイグレーション・バリデーション、枝のクリップボード形式（5.10）、箇条書きからの追加で受け渡す型（2.6。保存形式は変えない）、およびブラウザ `localStorage` 永続化アーキテクチャ（複数マップのインデックスと本体、起動時の移行、ゴミ箱、マップライブラリメタデータ。5.1〜5.15）の完全な技術仕様書です。

---

## 目次

1. [データモデル概要](#1-データモデル概要)
   - 1.1 [マインドマップのデータ構造](#11-マインドマップのデータ構造)
   - 1.2 [データモデルの設計原則](#12-データモデルの設計原則)
2. [TypeScript 型定義リファレンス](#2-typescript-型定義リファレンス)
   - 2.1 [ノード・キャンバス状態型](#21-ノードキャンバス状態型)
   - 2.2 [レイアウト・解像度フィルタリング型](#22-レイアウト解像度フィルタリング型)
   - 2.3 [永続化・ドキュメント型](#23-永続化ドキュメント型)
   - 2.4 [AI イラスト生成・通知型](#24-ai-イラスト生成通知型)
   - 2.5 [画像エクスポート型](#25-画像エクスポート型)
   - 2.6 [箇条書きからの追加の型](#26-箇条書きからの追加の型)
   - 2.7 [兄弟ノードの順序変更の型](#27-兄弟ノードの順序変更の型)
   - 2.8 [階層の上げ下げの型](#28-階層の上げ下げの型)
   - 2.9 [途中への親ノード挿入の型](#29-途中への親ノード挿入の型)
   - 2.10 [枝の移動の型](#210-枝の移動の型)
3. [MapDocument JSON スキーマ仕様](#3-mapdocument-json-スキーマ仕様)
   - 3.1 [Version 1 スキーマ（Phase 5 初期）](#31-version-1-スキーマphase-5-初期)
   - 3.2 [Version 2 スキーマ（Phase 6）](#32-version-2-スキーマphase-6)
   - 3.3 [Version 3 スキーマ（Phase 7 現行）](#33-version-3-スキーマphase-7-現行)
   - 3.4 [バージョン間差分対照表](#34-バージョン間差分対照表)
4. [デコード・マイグレーション・バリデーション仕様](#4-デコードマイグレーションバリデーション仕様)
   - 4.1 [デコード・パイプライン概要](#41-デコードパイプライン概要)
   - 4.2 [バージョンマイグレーション規則](#42-バージョンマイグレーション規則)
   - 4.3 [ノード入力値バリデーション仕様](#43-ノード入力値バリデーション仕様)
   - 4.4 [イラスト画像・Data URL バリデーション仕様](#44-イラスト画像data-url-バリデーション仕様)
   - 4.5 [グラフ構造整合性バリデーション仕様](#45-グラフ構造整合性バリデーション仕様)
   - 4.6 [エラーメッセージ一覧](#46-エラーメッセージ一覧)
5. [ブラウザ localStorage 永続化仕様](#5-ブラウザ-localstorage-永続化仕様)
   - 5.1 [ストレージキーと保存フォーマット](#51-ストレージキーと保存フォーマット)
   - 5.2 [インデックスの型と読み込み・正規化](#52-インデックスの型と読み込み正規化)
   - 5.3 [起動の分岐と移行](#53-起動の分岐と移行)
   - 5.4 [書き込み順序と途中失敗の扱い](#54-書き込み順序と途中失敗の扱い)
   - 5.5 [自動保存ライフサイクル（useMapStorageAutoSave）と flush](#55-自動保存ライフサイクルusemapstorageautosaveと-flush)
   - 5.6 [初期ロード・復元ライフサイクル（useMapStorageRestoration）](#56-初期ロード復元ライフサイクルusemapstoragerestoration)
   - 5.7 [ストレージ容量ハンドリングと防御機構](#57-ストレージ容量ハンドリングと防御機構)
   - 5.8 [JSON ファイル エクスポート／インポート仕様](#58-json-ファイル-エクスポートインポート仕様)
   - 5.9 [マップの一覧の操作通知メッセージ (OperationNotice) 一覧](#59-マップの一覧の操作通知メッセージ-operationnotice-一覧)
   - 5.10 [枝のクリップボード形式](#510-枝のクリップボード形式)
   - 5.11 [枝の移動のジャーナル](#511-枝の移動のジャーナル)
   - 5.12 [全マップの一括バックアップと追加復元（Phase 16・候補007）](#512-全マップの一括バックアップと追加復元phase-16候補007)
   - 5.13 [複数タブの編集競合検出（Phase 16・候補008）](#513-複数タブの編集競合検出phase-16候補008)
   - 5.14 [削除マップのゴミ箱（Phase 16・候補015）](#514-削除マップのゴミ箱phase-16候補015)
   - 5.15 [マップライブラリメタデータ（Phase 19・候補031・032）](#515-マップライブラリメタデータphase-19候補031032)
6. [Markdown・箇条書き書き出しと保存形式（Phase 15）](#6-markdown箇条書き書き出しと保存形式phase-15)

---

## 1. データモデル概要

### 1.1 マインドマップのデータ構造

Draw My Map のキャンバスデータは、**多重ツリー（フォレスト: Forest）** 構造を持つ有向グラフとしてモデル化されています。

```text
[Forest 構造の表現]

Root Node A (id: 1, parentId: null)
 ├── Child Node A1 (id: 2, parentId: 1)
 └── Child Node A2 (id: 3, parentId: 1)
      └── Leaf Node A2a (id: 4, parentId: 3)

Root Node B (id: 5, parentId: null)
 └── Child Node B1 (id: 6, parentId: 5)
```

- **フォレスト（多重ツリー）対応**:
  マインドマップ全体で単一の根（Root）を強制せず、複数の独立したルートノード（`parentId: null`）が共存できます。各ルートノードを頂点とする互いに独立したツリー群（木構造の集合）を構成します。
- **暗黙的エッジ表現（Adjacency List on Node）**:
  エッジ（親子接続線）を個別のデータエンティティ（例: Edge オブジェクト）として管理せず、子ノードが親ノードの ID を参照する `parentId: number | null` 属性によって暗黙的に表現します。
  これにより、エッジIDの管理オーバーヘッドを排除し、ノードの追加・削除に伴うエッジ同期の整合性不整合を根本から防ぎます。
- **フラットなノード配列**:
  メモリ上および永続化データにおいて、階層構造を入れ子オブジェクト（ネストされた `children: []`）ではなく、フラットな `Node[]` 配列として保持します。これにより、インデックスアクセスや特定ノードの検索・更新を `O(1)` 〜 `O(N)` でシンプルに処理できます。

### 1.2 データモデルの設計原則

1. **正規化とプロジェクション（Normalization & Projection）**:
   - 永続化されるドキュメントおよびメモリ上の状態は、厳密に必要なプロパティのみを持つ正規化された形で管理されます。
   - 未知のプロパティや余分なプロパティが注入された場合、エンコーダーおよびデコーダー（`projectMapDocumentNode`）によって確実に除外されます。
2. **不変データ（Immutable Data Flow）**:
   - ノード編集、位置移動、自動レイアウト計算、永続化処理のすべてのパイプラインにおいて、既存のノードオブジェクトを直接破壊的に変更（ミューテート）しません。
   - 常に新しいオブジェクトおよび配列を生成して状態を更新します。
3. **循環参照の完全排除（Acyclic Guarantee）**:
   - ツリー構造であるため、親子関係に閉路（サイクル）が存在してはなりません。
   - 自身を親とする自己ループ（`id === parentId`）や、子孫を親とする循環関係（`1 -> 2 -> 3 -> 1`）は、デコード時およびノード移動時に有向非巡回グラフ（DAG）検出アルゴリズムによって厳密に拒絶されます。
4. **レイアウトと幾何情報の分離**:
   - ノードの幾何座標（`x`, `y`）およびサイズ（`width`, `height`）はノード自体が保持しますが、配置方針（`layoutMode`: `"manual"` または `"auto"`）はマップドキュメント全体のグローバル状態として管理されます。
   - 自動配置モード時でも、計算されたレイアウト座標はそのまま各ノードの `x`, `y` に反映され、保存されます。
   - 箇条書きからの追加（Phase 13）は、解析の結果（`ParsedOutline`）を通常の `Node` として `nodes` の末尾に足すだけで、`Node` 型、`NodeMapState`、編集履歴、V3 の保存形式、JSON の形式に項目を足しません（2.6 節）。
   - 兄弟ノードの順序変更（Phase 14）は、`nodes` 配列の中で移動する枝の根ノード1つの位置を変える（手動配置では縦位置も変える）だけで、順序のフィールドや保存形式・JSON・編集履歴の項目を足しません（2.7 節）。
   - 階層の上げ下げ（Phase 14）は、上げ下げする枝の根ノード1つの `parentId` と `nodes` 配列内の位置を変える（手動配置では枝の座標も平行移動する）だけで、保存形式・JSON・編集履歴の項目を足しません（2.8 節）。
   - 親の挿入（Phase 14）は、新しいノードを1つ足し、T（選択中のノード）の `parentId` を変える（手動配置では T の枝を平行移動する）だけで、保存形式・JSON・編集履歴の項目を足しません（2.9 節）。新しいノードは通常の `Node` です。
   - 枝の折りたたみ（Phase 11）は画面表示専用の状態で、`NodeMapState`、編集履歴、JSON、`localStorage` に含めません。自動配置で折りたたみ中に使う表示用の座標（`displayNodes`）も保存せず、正本の `nodes` の `x`, `y` は変えません。import、自動復元、成功した Undo / Redo の後は全展開に戻ります。

---

## 2. TypeScript 型定義リファレンス

システムの中核を構成する共有型定義は `client/src/types/` 配下の全 27 ファイルに集約されています。

| ファイルパス | エクスポートされる型名 | 役割・用途 |
| :--- | :--- | :--- |
| `client/src/types/node.ts` | `Node`, `NodeSource`, `NodeMapLink` | マインドマップのノードエンティティ型、出典型、マップ間リンク型（任意属性に `icon?` / `kind?` / `layoutPinned?` を含む） |
| `client/src/types/nodeKind.ts` | `NodeKind`, `NODE_KINDS`, `NODE_KIND_BAR_WIDTH_PX`, `NODE_KIND_BAR_CSS_VARS`, `NODE_KIND_BAR_FALLBACK_COLORS` | ノード種別（`"question" \| "conclusion" \| "evidence" \| "idea"`）、左端色バー幅・CSS 変数・Pixi／SVG 用フォールバック色 |
| `client/src/types/nodeImportance.ts` | `NodeImportance` | ノード重要度レベル（`"high" \| "medium" \| "low"`） |
| `client/src/types/nodeLayout.ts` | `NodeLayoutMode` | レイアウト配置モード（`"manual" \| "auto"`） |
| `client/src/types/nodeMapState.ts` | `NodeMapState` | マップ全体のインメモリ状態（`layoutMode`, `nodes`, 任意の `treeDirection` / `layoutSpacing` / `layoutStyle` / `branchLayouts` / `relations` / `groups` / `tour` / `learn`） |
| `client/src/types/mapTour.ts` | `MapTour`, `MapTourStep`, `normalizeTour`, `projectTour`, `areMapToursEqual` | プレゼンテーションツアー（Phase 31・072/073） |
| `client/src/types/mapLearn.ts` | `MapLearnState`, `MapReviewCard`, `normalizeLearn`, `projectLearn`, `areMapLearnsEqual` | 学習・復習（Phase 35・088/089） |
| `client/src/types/mapRelation.ts` | `MapRelation`, `RelationKind`, `RELATION_KINDS` | 親子以外の関連線（Phase 28・061/062） |
| `client/src/types/mapGroup.ts` | `MapGroup`, `MAP_GROUP_LABEL_MAX_CODEPOINTS` | ノード集合のグループ枠（Phase 28・063） |
| `client/src/types/mapCanvasSelection.ts` | `MapCanvasSelection` | キャンバス選択（`nodes` / `relation` / `group`） |
| `client/src/types/nodeResolution.ts` | `ResolutionLevel`, `ResolutionFilterMode` | 解像度フィルタの表示レベルとフィルタモード |
| `client/src/types/labelFontSize.ts` | `LABEL_FONT_SIZES`, `LabelFontSize` | ラベル文字サイズの許可集合 |
| `client/src/types/treeDirection.ts` | `TreeDirection` | ツリー方向（`"lr" \| "tb"`） |
| `client/src/types/layoutSpacing.ts` | `LayoutSpacing` | 配置間隔（`childGap`, `siblingGap`） |
| `client/src/types/layoutStyle.ts` | `LayoutStyle`, `normalizeLayoutStyle`, `projectLayoutStyle`, `areLayoutStylesEqual` | レイアウト様式（`"orthogonal" \| "radial"`。Phase 29・064） |
| `client/src/types/branchLayout.ts` | `BranchLayout`, `BranchLayoutDirection`, `normalizeBranchLayouts` ほか | 枝ごとの配置方向（Phase 29・065） |
| `client/src/types/viewport.ts` | `Viewport`, `ScreenSize`, `INITIAL_VIEWPORT` | キャンバス viewport・画面サイズと妥当性判定 |
| `client/src/types/mapViewSnapshot.ts` | `MapViewSnapshot` | viewport・選択・折りたたみ・解像度のメモリ上スナップショット |
| `client/src/types/mapDocument.ts` | `MapDocumentVersion`, `MapDocumentV3`, `MapDocument`, `MapDocumentResult` | JSON 永続化ドキュメントスキーマおよび Result 型 |
| `client/src/types/illustrationGeneration.ts` | `IllustrationGenerationState` | AI イラスト生成の非同期状態マシン（判別共用体） |
| `client/src/types/operationNotice.ts` | `OperationNotice` | ヘッダー通知バーに表示する操作結果・警告・エラー通知型 |
| `client/src/types/mapImageExport.ts` | `CreateSvgExport`, `DownloadImage`, `RasterizePng` | SVG / PNG 画像エクスポート処理の依存注入用関数シグネチャ型 |
| `client/src/types/nodeSearch.ts` | `NodeSearchListItem` | ノード検索の候補（一致結果 `NodeSearchMatch` に、現在の表示で隠れているかの `hidden` を加えたもの） |
| `client/src/types/nodeFocusRequest.ts` | `NodeFocusRequest` | 検索からの中央移動要求（`nodeId`, `sequence`, `documentRevision`） |
| `client/src/types/nodeLabelEditRequest.ts` | `NodeLabelEditRequest` | 親の挿入の後のラベルの編集の開始要求（`nodeId`, `sequence`, `documentRevision`。2.9 節） |
| `client/src/types/revisionScopedNodeRequest.ts` | `RevisionScopedNodeRequest` | ノードへの要求（中央移動・ラベルの編集）の共通の形（`nodeId`, `sequence`, `documentRevision`）。発行側の `useRevisionScopedNodeRequest` と振り分け側の `classifyNodeRequest` が共有する |
| `client/src/types/mapStorageSession.ts` | `MapStorageSession`, `MapBackupSnapshot`, `MapBodyWriteResult`, `MapFlushResult` | 開いているマップの本体の読み書き、flush とバックアップ snapshot の登録（5.5 節） |
| `client/src/types/mapLibraryDialog.ts` | `MapLibraryDialogScreen`, `OpenMapLibraryDialogScreen`, `MapLibraryRowAction`, `MapLibraryTrashRowAction`, `MapLibraryFolderRowAction`, `MapLibraryDialogFocusTarget`, `MapLibraryDialogNotices` | マップ管理ダイアログの画面（一覧・ゴミ箱・フォルダー管理・バックアップ/復元確認等）、行操作、フォーカス先、ダイアログ内通知 |
| `client/src/types/pendingMapNavigation.ts` | `PendingMapNodeNavigation` | 他マップの特定ノードへジャンプする際の遷移完了待ち要求（`mapId`, `sessionNumber`, `nodeId`, `token`） |

### 2.1 ノード・キャンバス状態型

#### `Node` (`client/src/types/node.ts`)
マインドマップ上の個々のノードを表す基本型です。

```typescript
import type { NodeImportance } from "@/types/nodeImportance";

export type Node = {
  /** ノードの一意識別子（1以上の安全な整数） */
  id: number;
  /** 親ノードのID。ルートノードの場合は null */
  parentId: number | null;
  /** キャンバス上の X 座標（左端） */
  x: number;
  /** キャンバス上の Y 座標（上端） */
  y: number;
  /** ノード矩形の幅（px） */
  width: number;
  /** ノード矩形の高さ（px）。イラスト保持時は getIllustratedNodeMinHeight により最低 116px */
  height: number;
  /** ノード内に表示されるテキストラベル */
  label: string;
  /** ノードの重要度（Phase 6 以降） */
  importance: NodeImportance;
  /**
   * 縮小済みのイラストの data URL（Phase 7 以降）。
   * イラストを持たないノードでは、プロパティ自体が存在しない（undefined）
   */
  illustration?: string;
  /**
   * 詳細メモ（Phase 18 以降）。最大 10,000 文字。メモが無いノードではプロパティ自体が存在しない。
   * 10,000 文字は `string.length`（UTF-16 のコード単位）で数える（絵文字などは 2 文字分）
   */
  note?: string;
  /**
   * 添付した URL（Phase 18 以降）。正規化した http / https の URL（URL.href）の読み取り専用の配列。
   * 最大 10 件、各 2,048 文字以内、重複なし。URL が無いノードではプロパティ自体が存在しない（空配列も持たない）
   */
  links?: readonly string[];
  /**
   * タグ（Phase 18 以降）。正規化したタグ名（前後の空白を削り、連続する空白を半角スペース 1 個にまとめた名前）の
   * 読み取り専用の配列。最大 10 件、各 30 文字以内。`nameComparisonKey`（`U+200D`・`U+FE0E`・`U+FE0F` の除去 → NFKC → 空白のまとめと trim → 小文字化 → NFKC）で同じになるものは持たない（表記は最初のもの）。
   * タグが無いノードではプロパティ自体が存在しない（空配列も持たない）
   */
  tags?: readonly string[];
  /**
   * 出典（Phase 18 以降）。タイトル必須・ページ任意・URL 任意の読み取り専用の配列。
   * 最大 10 件。同じ出典とみなすもの（`nodeSourceKey`）は持たない。出典が無いノードではプロパティ自体が存在しない（空配列も持たない）。
   * 各要素の任意の `page` / `url` も無いときキーごと持たない
   */
  sources?: readonly NodeSource[];
  /**
   * マップ間リンク（Phase 19 以降）。`targetMapId` 必須・`targetNodeId` 任意の読み取り専用の配列。
   * 最大 10 件（`NODE_MAP_LINKS_MAX_COUNT`）。`nodeMapLinkKey`（`targetNodeId` なしは `${targetMapId}:map`、ありは `${targetMapId}:node:${targetNodeId}`）が同じものは持たない。
   * リンクが無いノードではプロパティ自体が存在しない（空配列も持たない）。任意の `targetNodeId` も無いときキーごと持たない
   */
  mapLinks?: readonly NodeMapLink[];
  /**
   * 編集ロック（Phase 25 以降）。値があるノードでは `true` のみキーを持つ。無いノードでは項目ごと持たない
   */
  locked?: true;
  /**
   * 自動配置時の位置固定（Phase 29・066）。`true` のみキーを持つ（欠落＝非固定）。`locked` とは別。
   * 分割では元のノードにだけ残し、統合では survivor-else-first、親の挿入では新しい親に持たせない。複製・clipboard は値コピー
   */
  layoutPinned?: true;
  /**
   * ラベル文字サイズ（#53）。許可値は `12 | 14 | 18 | 24`（`LABEL_FONT_SIZES`）。
   * 欠落・不正は標準 14（キー削除）。encode 時 14 はキー省略必須（`projectLabelTextStyle`）
   */
  labelFontSize?: 12 | 14 | 18 | 24;
  /**
   * ラベル太字（#53）。`true` のみキーを持つ（欠落＝通常）
   */
  labelBold?: true;
  /**
   * ラベル下線（#53）。`true` のみキーを持つ（欠落＝下線なし）
   */
  labelUnderline?: true;
  /**
   * 絵文字アイコン（Phase 26）。書記素ちょうど 1・コードポイント 1〜16・Extended_Pictographic 必須。
   * 欠落＝無し。不正はキー削除。encode 時も欠落キー省略
   */
  icon?: string;
  /**
   * ノード種別（Phase 26）。`question` | `conclusion` | `evidence` | `idea`。
   * 欠落＝種別なし。許可外はキー削除
   */
  kind?: "question" | "conclusion" | "evidence" | "idea";
};

/**
 * 出典 1 件（Phase 18 以降）。任意の page / url は無いときキーごと持たない
 */
export type NodeSource = {
  title: string;
  page?: string;
  url?: string;
};

/**
 * マップ間リンク 1 件（Phase 19 以降）。任意の targetNodeId は無いときキーごと持たない
 */
export type NodeMapLink = {
  readonly targetMapId: string;
  readonly targetNodeId?: number;
};
```

- **任意属性ポリシー（`client/src/domain/nodes/nodeAttributePolicy.ts`）**: `OptionalNodeKey` は `illustration`・`note`・`links`・`tags`・`sources`・`mapLinks`・`locked`・`layoutPinned`・`labelFontSize`・`labelBold`・`labelUnderline`・`icon`・`kind` です。`NODE_ATTRIBUTE_POLICY.layoutPinned` は `{ split: "original-only", merge: "survivor-else-first", parentInsert: "none" }` です（`locked` と同型）。`NODE_ATTRIBUTE_POLICY.mapLinks` は `{ split: "original-only", merge: "union", parentInsert: "none" }` です。ノード分割では元のノードにのみ残し、ノード統合では選択ノード群の `mapLinks` を配列順に連結し、現在マップの統合するノードを指すリンク（`targetMapId` が現在マップで `targetNodeId` が残すノードまたは吸収されるノードの ID。追加時の `self-node` と同じ判定 `isSelfNodeMapLink` を選んだ各ノードに当てる。除いた件数は `mapLinkSelectedTargetCount`）を除いてから `nodeMapLinkKey` で重複除去します（除いた後で 10 件超過時は `map-links-too-many` で拒否）。親の挿入では新しい親へ引き継ぎません。枝の複製・コピー＆ペーストでは値コピーでそのまま引き継ぎます。別マップへの枝の移動では、移動先でノード ID を振り直すので、枝の中のノードを指していたリンク（`targetMapId` が移動元マップで `targetNodeId` が枝の中の旧 ID）は、移動先マップ・新しい ID へ付け替えます（付け替えて重複したら 1 件にまとめます。`remapMovedBranchMapLinks`）。枝の外のノード・マップ全体・ほかのマップを指すリンクは値のまま写します。枝の外（移動元マップのほかのノードや、ほかのマップ）から枝の中を指していたリンクは書き換えません（割り切り。移動の後は「リンク切れを確認」で「ノードなし」として見つかり、利用者が直します）。削除は配列添字ではなく `nodeMapLinkKey` による値一致で行い、最後の 1 件削除時に `mapLinks` キーごと外します。履歴（`mapHistory.ts`）と複数タブ競合判定（`mapConflict.ts`）の同値比較でも `areNodeMapLinksEqual` で検証します。`locked`・`labelFontSize`・`labelBold`・`labelUnderline`・`icon`・`kind` はいずれも `{ split: "original-only", merge: "survivor-else-first", parentInsert: "none" }` です（ラベル書式は欠落＝標準として `resolveLabelFontSize` / `resolveLabelBold` / `resolveLabelUnderline` で比べ、encode 時は `projectLabelTextStyle` で正規化します。`icon` / `kind` はキー有無ごと（欠落＝無し）に比べ、履歴の `areNodesEqual` と競合の `areNodesEqual` の両方で検証します）。

- 兄弟とルートの順は `nodes` 配列の相対順です（同じ `parentId` を持つノード同士の、配列の中の前後）。並べ替えは根ノード1つの配列内の位置を変え、子孫の位置は変えません。順序のフィールド（`order` など）は持ちません。親子は `parentId` で表すので、子が親より前にあってもかまいません（[features.md の 14 章](./features.md#14-兄弟ノードの順序変更)）。
- `parentId` は接続（`Shift` + ドラッグ）に加えて、階層の上げ下げ（[features.md の 15 章](./features.md#15-階層の上げ下げ)）でも変わります。上げ下げは、上げ下げする枝の根 T の `parentId` と、T の根ノード1つの配列内の位置を変え、子孫の `parentId` と位置は変えません（下げて新しい親に子が無いときは T の位置も変えません）。
- `parentId` は途中への親ノード挿入（[features.md の 16 章](./features.md#16-途中への親ノード挿入)）でも変わります。挿入は、新しいノード N を T の直前の配列の位置に足し、T の `parentId` を N の ID に変えます。N の `parentId` は T の元の親（T がルートなら `null`）です。子孫の `parentId` と位置は変えません。

#### `NodeImportance` (`client/src/types/nodeImportance.ts`)
ノードの重要度を表現するユニオン型です。解像度フィルタリングの基準となります。

```typescript
export type NodeImportance = "high" | "medium" | "low";
```

#### `NodeMapState` (`client/src/types/nodeMapState.ts`)
アプリケーション内部のマップ状態を表す型です。

```typescript
import type { BranchLayout } from "@/types/branchLayout";
import type { LayoutSpacing } from "@/types/layoutSpacing";
import type { LayoutStyle } from "@/types/layoutStyle";
import type { MapGroup } from "@/types/mapGroup";
import type { MapRelation } from "@/types/mapRelation";
import type { MapLearnState } from "@/types/mapLearn";
import type { MapTour } from "@/types/mapTour";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";
import type { TreeDirection } from "@/types/treeDirection";

export type NodeMapState = {
  layoutMode: NodeLayoutMode;
  nodes: Node[];
  // 自動レイアウトのツリー方向。無いときは lr
  treeDirection?: TreeDirection;
  // 自動レイアウトの間隔。無いときは config/shapes.ts の既定値
  layoutSpacing?: LayoutSpacing;
  // レイアウト様式。欠落キー＝orthogonal。orthogonal はエンコード時にキー省略
  layoutStyle?: LayoutStyle;
  // 枝ごとの配置方向。欠落キー＝空。空配列はエンコード時にキー省略
  branchLayouts?: readonly BranchLayout[];
  // 親子以外の関連線。欠落キー＝空。空配列はエンコード時にキー省略
  relations?: readonly MapRelation[];
  // ノード集合のグループ枠。欠落キー＝空。空配列はエンコード時にキー省略
  groups?: readonly MapGroup[];
  // プレゼンテーションツアー。欠落キー＝ツアーなし。steps が空の下書きは永続化時にキー省略
  tour?: MapTour;
  // 学習・復習。欠落キー＝学習状態なし。進捗もカードも空なら永続化時にキー省略
  learn?: MapLearnState;
};
```

#### `MapTour` / `MapTourStep`（Phase 31）

```typescript
// client/src/types/mapTour.ts
type MapTourStep = {
  id: string; // ツアー内一意（ノード id と別）
  snapshot: MapViewSnapshot;
  caption?: string; // 空白・不正は省略
};
type MapTour = {
  version: 1;
  title: string; // 1〜80 コードポイント（trim 後）
  steps: readonly MapTourStep[]; // 永続化時 1〜50。0 件なら tour キーごと省略
};
```

- **正規化**: `normalizeTour`（`mapDocumentDecoder`）。`version !== 1`・不正 `title`・非オブジェクト → `tour` 項目ごと削除。不正ステップは個別除外。51 件超は先頭 50。残 0 なら `tour` 削除。`caption` 不正はキャプション無しでステップ残存。
- **投影**: `projectTour`（エンコード）。`steps.length === 0` ならキー省略。
- **equal**: `areMapToursEqual` が `mapHistory` / `mapConflict` に接続。
- **§3.2**: 新規マップ・別名保存・テンプレ新規・枝切り出し先には `tour` を含めない（`mapDocumentOptionsForNewMap`）。

#### `MapLearnState` / `MapReviewCard`（Phase 35）

```typescript
// client/src/types/mapLearn.ts
type MapReviewCard = {
  id: string;
  prompt: string; // 1〜500 コードポイント（trim 後）
  answer: string;
  sourceNodeIds: readonly number[]; // 1〜3、昇順で保存
};
type MapLearnState = {
  version: 1;
  revealedNodeIds: readonly number[]; // 開示済みノード ID（欠落・[] 同等）
  cards?: readonly MapReviewCard[]; // 永続化時最大 100。0 件ならキー省略
};
```

- **正規化**: `normalizeLearn`（`mapDocumentDecoder`）。`version !== 1`・非オブジェクト → 項目ごと削除。不正カードは個別除外。101 件超は先頭 100。`revealed` も `cards` も空なら `learn` 削除。
- **投影**: `projectLearn`（エンコード）。`revealedNodeIds` と `cards` が共に空相当ならキー省略。
- **equal**: `areMapLearnsEqual` が `mapHistory` / `mapConflict` に接続（`revealedNodeIds` は昇順集合比較、`cards` は配列順）。
- **§3.2**: 新規マップ・別名保存・テンプレ新規・枝切り出し先には `learn` を含めない（`mapDocumentOptionsForNewMap` / `omitLearnFromMapDocument`）。

Phase 32 の AI 支援（候補075・076・077）は提案・採否を保存せず、適用の結果は既存の `note`・`importance` の更新なので、保存形式（`MapDocument` V3・`localStorage`）は変わらない。

Phase 33 の AI 支援（候補078–081）も提案・採否を保存しません。適用の結果は通常のノード追加・`parentId`・兄弟順・既存の統合によるノード削除として V3 に残るだけで、AI 用の新しい任意属性は増やしません（`MapDocument` V3・`localStorage` の形は変わらない）。

#### `LayoutStyle` / `BranchLayout`（Phase 29）

```typescript
// client/src/types/layoutStyle.ts
type LayoutStyle = "orthogonal" | "radial";
// 未知・欠落 → undefined（文書既定＝orthogonal）。文書失敗にはしない

// client/src/types/branchLayout.ts
type BranchLayoutDirection = "lr" | "rl" | "tb" | "bt";
type BranchLayout = { nodeId: number; direction: BranchLayoutDirection };
// 不正エントリ・未知 direction・存在しない nodeId・同一 nodeId 重複は除去（先勝ち）
```

- **正規化**: `normalizeLayoutStyle` / `normalizeBranchLayouts`。`layoutStyle` の未知値はキー削除。`branchLayouts` はエントリ除去で文書成功。
- **GC**: `pruneBranchLayoutsAfterRemovedNodeIds`・`remapClosedBranchLayouts`・`rewriteBranchLayoutsAfterNodeMerge` が削除／統合／枝移動・切り出し／クリップボード経路で処理（`relations`/`groups` 同型）。
- **投影**: `projectLayoutStyle`（`orthogonal`／欠落はキー省略）・`projectBranchLayouts`（空はキー省略）。

#### `MapRelation` / `MapGroup` / `MapCanvasSelection`（Phase 28）

```typescript
// client/src/types/mapRelation.ts
type RelationKind = "dependency" | "conflict" | "reference" | "related";
type MapRelation = {
  id: number;
  fromId: number;
  toId: number;       // fromId !== toId
  kind: RelationKind;
  directed: boolean;  // true = from→to 矢印
};

// client/src/types/mapGroup.ts
type MapGroup = {
  id: number;
  nodeIds: readonly number[]; // 2 件以上・重複無し
  label: string;              // 空可。最大 100 コードポイント
};

// client/src/types/mapCanvasSelection.ts
type MapCanvasSelection =
  | { type: "nodes"; ids: readonly number[] }
  | { type: "relation"; id: number }
  | { type: "group"; id: number };
```

- **ID 採番**: `MapRelation.id` / `MapGroup.id` はノード ID と同一の正整数空間を共有する。`nextAvailableEntityIds`（`nodeIdAllocator.ts`）と `collectUsedEntityIds`（`relationGroupModel.ts`）が nodes∪relations∪groups を見て採番する。
- **重複規則**（追加・更新とも）: 無向は `{min(a,b), max(a,b), directed:false}` キー一致で拒否。有向は `(from,to,directed:true)` 一致で拒否。無向と有向の混在は拒否。逆向き有向は許可。衝突時は id 昇順で 1 本残す（`canCommitRelation` / `relationConflictKey`）。
- **正規化**: `normalizeRelations` / `normalizeGroups`（`relationGroupModel.ts`）。不正要素（未知 kind、自己ループ、欠落端点、nodeIds が 2 未満、ラベル超過など）はエントリ除去で文書成功。配列全体が非配列ならキー無視。
- **GC**: `pruneAfterRemovedNodeIds`・`rewriteAfterNodeMerge`・`remapClosedForNodeIdMap` が削除／統合／枝移動・切り出し／クリップボード経路で端点欠損・メンバー不足を処理する。

#### 編集履歴（`client/src/domain/history/mapHistory.ts`）
`NodeMapState` を1操作ぶんのスナップショットとして、過去・現在・未来の配列でメモリ上に保持します。

- 上限は `MAP_HISTORY_LIMIT`（100操作）です。変更のないノードオブジェクトと画像文字列は履歴間で共有し、操作のたびに deep clone や JSON 化は行いません。
- 復元対象は `nodes`・`layoutMode` および任意の `treeDirection` / `layoutSpacing` / `layoutStyle` / `branchLayouts` / `relations` / `groups` / `tour` / `learn` です（ノード任意属性 `layoutPinned` も含む）。選択、パン・ズーム、表示フィルター、枝の折りたたみ、イラスト生成のプレビュー、**学習モードのメモリ状態（`learningActive`）** は含めません。文書級フィールドのみが違う場合も equal は偽です。
- 履歴は保存も書き出しもしません。JSON と `localStorage` の Version 3 形式は版を上げず、文書級任意キーとして `layoutStyle` / `branchLayouts` / `relations` / `groups` / `tour` / `learn` を載せます（欠落＝既定／空、空配列・空ツアー・空学習状態はエンコード時キー省略）。
- 初回の保存データ復元と JSON 読み込みの成功は新しい起点となり、過去・未来・進行中のドラッグのグループを消去します。

### 2.2 レイアウト・解像度フィルタリング型

#### `NodeLayoutMode` (`client/src/types/nodeLayout.ts`)
ノードの配置方式を指定するモードです。

```typescript
export type NodeLayoutMode = "manual" | "auto";
```
- `"manual"`: ユーザーによる自由なドラッグ配置。
- `"auto"`: 多重ツリー（フォレスト）対応の階層的水平自動レイアウトアルゴリズムによる自動配置。

#### `ResolutionLevel` / `ResolutionFilterMode` (`client/src/types/nodeResolution.ts`)
キャンバス上のノード表示閾値を指定する型です。

```typescript
export type ResolutionLevel = "high" | "medium" | "all";

export type ResolutionFilterMode = "auto" | ResolutionLevel;
```
- `ResolutionLevel`:
  - `"high"`: 重要度 `high` のノードのみ表示。
  - `"medium"`: 重要度 `high` および `medium` のノードを表示。
  - `"all"`: すべてのノード（`high`, `medium`, `low`）を表示。
- `ResolutionFilterMode`:
  - `"auto"`: キャンバスのズーム率に応じて `ResolutionLevel` を自動切り替え（ヒステリシス制御付き）。
  - `"high"` / `"medium"` / `"all"`: ユーザーによる手動固定表示。

### 2.3 永続化・ドキュメント型

#### `MapDocumentVersion` (`client/src/types/mapDocument.ts`)
保存フォーマットのスキーマバージョンを表す型です。

```typescript
export type MapDocumentVersion = 1 | 2 | 3;
```

#### `MapDocumentV3` / `MapDocument` (`client/src/types/mapDocument.ts`)

旧 Version 1 の JSON も読み込めます。`version: 1`、`layoutMode`、`nodes` を持ち、各ノードの項目は `id`、`parentId`、`x`、`y`、`width`、`height`、`label` です。`importance` と `illustration` は含みません。保存には Version 3 を使います。

```typescript
import type { NodeMapState } from "@/types/nodeMapState";

/** Version 3 ドキュメント（現行フォーマット） */
export type MapDocumentV3 = NodeMapState & { version: 3 };

/** 共通ドキュメント型（最新の Version 3 と等価） */
export type MapDocument = MapDocumentV3;
```

#### `MapDocumentResult<T>` (`client/src/types/mapDocument.ts`)
パースやバリデーションの結果を表現する Result 型です。例外（throw）を使用せず、型安全な成功/失敗の分岐を提供します。

```typescript
export type MapDocumentResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };
```

#### `MapIndexEntry` / `MapIndexV1` (`client/src/domain/mapLibrary/mapIndex.ts`)
複数マップの一覧（インデックス）の型です。`localStorage` のキー `draw-my-map.maps.v1` に JSON で保存します。型の定義と読み込み時の正規化は 5.2 節を参照してください。マップ本体（`MapDocument`）にはマップ名を含めず、名前・作成日時・更新日時はこの型だけが持ちます。

#### `MapStorageSession` / `MapBackupSnapshot` / `MapBodyWriteResult` / `MapFlushResult` (`client/src/types/mapStorageSession.ts`)
エディタが開いているマップの本体を読み書きするための、マップ id とセッション番号を閉じ込めた保存先の型です。定義と照合の規則は 5.5 節を参照してください。

### 2.4 AI イラスト生成・通知型

#### `IllustrationGenerationState` (`client/src/types/illustrationGeneration.ts`)
ノードイラスト生成機能の非同期状態マシンを表す型です。

```typescript
/**
 * generating・succeeded の label は、生成開始時点のノードテキスト。
 * テキストが途中で変更されたかを検知するために保持される。
 */
export type IllustrationGenerationState =
  | { status: "idle" }
  | { status: "generating"; nodeId: number; label: string }
  | { status: "succeeded"; nodeId: number; label: string; dataUrl: string }
  | { status: "failed"; nodeId: number; message: string };
```

#### `OperationNotice` (`client/src/types/operationNotice.ts`)
自動保存失敗時や復元時の警告を UI ヘッダーのトースト通知へ伝える型です。

```typescript
export type OperationNotice = {
  kind: "status" | "warning" | "error";
  message: string;
};
```

### 2.5 画像エクスポート型

#### `CreateSvgExport` / `DownloadImage` / `RasterizePng` (`client/src/types/mapImageExport.ts`)
SVG および PNG 画像エクスポートフック（`useMapImageExport`, `useMapSvgExport`, `useMapPngExport`）とサービス層の間で共有される関数シグネチャ型です。

```typescript
import type { MapSvgDocument } from "@/domain/imageExport/mapSvgDocument";
import type { Node } from "@/types/node";

export type CreateSvgExport = (nodes: readonly Node[]) => MapSvgDocument | null;
export type DownloadImage = (blob: Blob, fileName: string) => void;
export type RasterizePng = (
  svg: string,
  width: number,
  height: number,
) => Promise<Blob>;
```
- `CreateSvgExport`: ノード配列から SVG XML 文字列と寸法（`MapSvgDocument: { svg: string; width: number; height: number }`）を生成する関数型（ノードが空の場合は `null`）。
- `DownloadImage`: 生成された画像 `Blob` を指定ファイル名でブラウザダウンロードさせる関数型。
- `RasterizePng`: SVG XML 文字列と論理幅・高さを受け取り、PNG `Blob`（原則 2 倍、寸法の上限に応じて等倍）へ非同期ラスタライズする関数型。

### 2.6 箇条書きからの追加の型

箇条書きからの追加（Phase 13。[features.md の 13 章](./features.md#13-箇条書きからの追加)）および OPML／CSV 取り込み（Phase 30）の解析と挿入で受け渡す型です。いずれもメモリ上だけで使い、保存形式（V3）・JSON・`localStorage`・編集履歴には現れません。箇条書きから追加したノードは通常の `Node`（重要度 `"medium"`、イラスト無し、幅100・高さ60）として保存されます。OPML／CSV 取り込みでは `ForestItem` の任意属性（`importance` / `note` / `tags`）を載せることができます。

#### `OutlineItem` / `OutlineWarning` / `ParsedOutline` / `OutlineParseError` / `OutlineParseResult` (`client/src/domain/outline/outlineParser.ts`)
`parseOutlineText(text: string): OutlineParseResult` の結果の型です。成功と失敗を判別共用体で返し、呼び出し元（`useOutlineImport`）は成功したときだけプレビューへ進みます。

```typescript
export type OutlineItem = {
  label: string; // 記号・前後の空白を除き、制御文字を半角空白にした値。空でない
  depth: number; // 0 が一番上の階層。直前の項目の depth + 1 以下
  parentIndex: number | null; // items の添字（自分より前）。depth 0 は null
  lineNumber: number; // 1 始まりの入力の行番号
};

export type OutlineWarningKind =
  | "depth-adjusted"
  | "empty-label"
  | "long-label";

export type OutlineWarning = {
  kind: OutlineWarningKind;
  count: number; // 1 以上
  lineNumbers: number[]; // 先頭の OUTLINE_WARNING_LINE_NUMBER_LIMIT 件まで（昇順）
};

export type ParsedOutline = {
  items: OutlineItem[]; // 入力の順（先行順）。1件以上 OUTLINE_MAX_ITEMS 件以下
  rootCount: number; // depth 0 の件数
  maxDepth: number; // depth の最大値
  warnings: OutlineWarning[]; // count が1以上のものだけ。種類の順は固定
};

export type OutlineParseError =
  | { kind: "too-long"; length: number }
  | { kind: "too-many-lines"; lines: number }
  | { kind: "no-items" };

export type OutlineParseResult =
  | { ok: true; outline: ParsedOutline }
  | { ok: false; error: OutlineParseError };
```
- `OUTLINE_WARNING_LINE_NUMBER_LIMIT`（5）は `outlineParser.ts` に、`OUTLINE_MAX_ITEMS`（10,000）は `outlineLimits.ts` に定義しています。文字数の上限 `OUTLINE_MAX_TEXT_LENGTH`（1,000,000。UTF-16 コード単位）を超えると `too-long`、空行でない行が 10,000 を超えると `too-many-lines`、取り込める行が無いと `no-items` になります。
- `items` は先行順で、親は常に自分より前にあります。プレビュー用の木（`buildOutlinePreview`、`client/src/domain/outline/outlinePreview.ts`）は、この並びの先頭の最大200件から作ります。

#### `ForestItem` / `ForestInsertionTarget` / `ForestInsertionResult` (`client/src/domain/nodes/nodeForestInsertion.ts`)
`insertNodeForest(current, items, target, mode, allocateIds): ForestInsertionResult` の引数と結果の型です。`domain/nodes` は `domain/outline` を参照せず、`OutlineItem` は `ForestItem` の形を満たすので、`useOutlineImport` が `ParsedOutline.items` をそのまま渡します。OPML／CSV 取り込みでは `decodeOpml` / `decodeCsv` の結果を `useExchangeImport` が `ForestItem[]` として同じ API に渡します。

```typescript
export type ForestItem = {
  label: string;
  parentIndex: number | null; // parentIndex は自分より前の添字
  importance?: NodeImportance;
  note?: string;
  tags?: readonly string[];
};

export type ForestInsertionTarget =
  | { kind: "root" }
  | { kind: "child"; parentId: number };

export type ForestInsertionFailureReason =
  | "parent-missing"
  | "invalid-items"
  | "placement-failed"
  | "locked";

export type ForestInsertionResult =
  | { ok: true; nodes: Node[]; rootIds: number[] } // rootIds は深さ0の項目の新しい ID（入力の順）
  | { ok: false; reason: ForestInsertionFailureReason };
```
- `importance`・`note`・`tags` は Phase 30（OPML／CSV 取り込み）で任意に載せます。箇条書き取り込みは従来どおり `label` と `parentIndex` だけを渡せば振る舞いは不変です（欠落時は既定の `medium`・属性なし）。
- 成功時の `nodes` は、`current` を変えずに、その後ろへ `items` の順で新しいノードを足した配列です。ID は検査（項目の形、親の存在、座標）をすべて済ませた後に `allocateIds` を1回だけ呼んで採番します。子として追加する際、親が `locked` のときは `locked` で失敗します。
- `useNodes.insertForest(items, target)` は、これを `applyTreeChange` の1回の commit の中で呼び、`InsertForestResult`（`{ ok: true; rootId: number; count: number } | { ok: false; reason: ForestInsertionFailureReason }`。`client/src/hooks/useNodes.ts`）を返します。自動配置での全体の再配置に失敗したときは `placement-failed` です。

### 2.7 兄弟ノードの順序変更の型

兄弟ノードの順序変更（Phase 14。[features.md の 14 章](./features.md#14-兄弟ノードの順序変更)）で受け渡す型です。定義元はすべて `client/src/domain/nodes/nodeSiblingOrder.ts` です。いずれもメモリ上だけで使い、保存形式（V3）・JSON・`localStorage`・編集履歴には現れません。

#### `SiblingReorderDirection` / `SiblingReorderTarget` / `SiblingReorderRequest` (`client/src/domain/nodes/nodeSiblingOrder.ts`)

```typescript
export type SiblingReorderDirection = "up" | "down";

// anchorId は、移動するノード T と同じ親を持つ「見えている」兄弟。
// "before": T を anchor の直前へ移す（anchor は T より前）。"after": T を anchor の直後へ移す（anchor は T より後ろ）
export type SiblingReorderTarget = {
  position: "before" | "after";
  anchorId: number;
};

export type SiblingReorderRequest =
  | { kind: "step"; direction: SiblingReorderDirection } // ショートカット・ボタン
  | { kind: "drop"; target: SiblingReorderTarget }; // ドラッグ
```
- 対象と挿入先は ID で指定し、配列の添字は受け渡しません。`step` は、`useNodes.reorderSibling` が `applyTreeChange` のコールバックの中で呼ぶ `reorderSiblingByRequest` が、最新のノード配列から `findSiblingReorderTarget` で挿入先へ解決します。

#### `SiblingReorderResult` (`client/src/domain/nodes/nodeSiblingOrder.ts`)
`reorderSiblingNodes(nodes, nodeId, target, visibleNodeIds, mode): SiblingReorderResult` の結果の型です。

```typescript
export type SiblingReorderFailureReason =
  | "node-missing" // T が無い
  | "node-hidden" // T が見えていない
  | "invalid-target" // anchor が無い・見えていない・兄弟でない・T 自身・向きが合わない・枝が重複している
  | "placement-failed"; // reorderSiblingNodes では手動配置の座標の計算の失敗（有限でない・桁落ち）。useNodes.reorderSibling ではそれに加えて自動配置の失敗も含む

export type SiblingReorderResult =
  | {
    ok: true;
    nodes: Node[];
    direction: SiblingReorderDirection; // "before" なら "up"、"after" なら "down"
    visibleIndex: number; // 移動後の、見えている兄弟の中での位置（0始まり）
    visibleCount: number; // 見えている兄弟の数（T を含む）
    isRoot: boolean;
  }
  | { ok: false; reason: SiblingReorderFailureReason };
```
- 成功時の `nodes` は、`nodes` を1回走査して作った新しい配列です。座標を変えないノードは同じオブジェクトのままです。手動配置では `swapSiblingBranchPositions`（`client/src/domain/nodes/nodeSiblingSwapPlacement.ts`）で2つの組の `y` を平行移動し、自動配置では先頭のルートが変わるときだけ旧先頭の `x` / `y` を新しい先頭へ引き継ぎます。

#### `ReorderSiblingResult` (`client/src/domain/nodes/nodeSiblingOrder.ts`)
`useNodes.reorderSibling(nodeId, request, visibleNodeIds): ReorderSiblingResult` の戻り値の型です。domain の `formatSiblingReorderNotice` からも参照するため、`hooks/useNodes.ts` ではなく domain に置きます。

```typescript
export type ReorderSiblingResult =
  | {
    ok: true;
    direction: SiblingReorderDirection;
    visibleIndex: number;
    visibleCount: number;
    isRoot: boolean;
  }
  | {
    ok: false;
    reason: "at-edge";
    direction: SiblingReorderDirection;
    hiddenBeyond: boolean; // その向きに隠れた兄弟が1つ以上ある
    isRoot: boolean;
  }
  | { ok: false; reason: SiblingReorderFailureReason };
```
- `applyTreeChange` を1回だけ呼びます。成功したときだけ1回の commit になり、選択と `documentRevision` は変えません。端と失敗ではノード・選択・履歴・「やり直す」を変えません。自動配置の `layoutNodeForest` が失敗したときは `placement-failed` です。

### 2.8 階層の上げ下げの型

階層の上げ下げ（Phase 14。[features.md の 15 章](./features.md#15-階層の上げ下げ)）で受け渡す型です。定義元はすべて `client/src/domain/nodes/nodeIndent.ts` です。いずれもメモリ上だけで使い、保存形式（V3）・JSON・`localStorage`・編集履歴には現れません。`useNodes.changeNodeIndent` の戻り値の型も、domain の `formatNodeIndentNotice`（`client/src/domain/nodes/nodeIndentMessages.ts`）から参照するため、`hooks/useNodes.ts` ではなく domain に置きます。

#### `NodeIndentDirection` / `NodeIndentAvailability` (`client/src/domain/nodes/nodeIndent.ts`)

```typescript
export type NodeIndentDirection = "indent" | "outdent"; // indent = 階層を下げる、outdent = 階層を上げる

export type NodeIndentAvailability = { indent: boolean; outdent: boolean };
```
- `getNodeIndentAvailability(nodes, nodeId, visibleNodeIds): NodeIndentAvailability` が、ヘッダーのボタンの有効・無効を返します。未選択（`nodeId` が `null`）・対象が無い・見えていないときは両方 `false`、それ以外は `indent` が「見えている直前の兄弟があるか」、`outdent` が「ルートでないか」です。座標の失敗や不正なデータはここでは予測しません。

#### `NodeIndentFailureReason` / `NodeIndentResult` (`client/src/domain/nodes/nodeIndent.ts`)
`changeNodeIndent(nodes, nodeId, direction, visibleNodeIds, mode): NodeIndentResult` の結果の型です。

```typescript
export type NodeIndentFailureReason =
  | "node-missing" // T が無い
  | "node-hidden" // T が見えていない
  | "invalid-structure" // 不正なデータ。下げるとき新しい親が T の子孫か、新しい親の祖先の鎖に循環がある。上げるとき親または祖父母が配列に無い。移した後の T の祖先の鎖が途切れる・循環している（深さが求められない）
  | "placement-failed"; // 手動配置の座標が有限でない・桁落ちする・間隔が取れない。useNodes.changeNodeIndent ではそれに加えて自動配置の失敗も含む

type NodeIndentSuccess = {
  ok: true;
  direction: NodeIndentDirection;
  newParentId: number | null; // 上げてルートになったら null
  newParentLabel: string | null; // 新しい親の label（生の値。空文字もそのまま）。ルートなら null
  depth: number; // 移した後の T の深さ。ルートが 1
};

type NodeIndentAtEdge =
  | { ok: false; reason: "at-edge"; direction: "indent"; hiddenBeyond: boolean; isRoot: boolean }
  | { ok: false; reason: "at-edge"; direction: "outdent" }; // 上げられないのはルートだけ

export type NodeIndentResult =
  | (NodeIndentSuccess & { nodes: Node[] })
  | NodeIndentAtEdge
  | { ok: false; reason: NodeIndentFailureReason };
```
- 下げる `at-edge` の `hiddenBeyond` は、T より前に隠れた兄弟が1つ以上あるとき `true`、`isRoot` は T がルートのとき `true` です。
- 成功時の `nodes` は、`nodes` を1回走査して作った新しい配列です。T 以外のノードは、座標を変えなければ同じオブジェクトのままです。手動配置では `calculateIndentTranslation` / `calculateOutdentTranslation` と `translateBranch`（`client/src/domain/nodes/nodeIndentPlacement.ts`）で T の枝を平行移動し、自動配置では座標を変えません（呼び出し元の `applyTreeChange` が `layoutNodeForest` で配置し直します）。
- `NodeIndentSuccess` と `NodeIndentAtEdge` は export しない内部の型で、`NodeIndentResult` と `ChangeNodeIndentResult` の部品です。

#### `ChangeNodeIndentResult` (`client/src/domain/nodes/nodeIndent.ts`)
`useNodes.changeNodeIndent(nodeId, direction, visibleNodeIds): ChangeNodeIndentResult` の戻り値の型です。

```typescript
export type ChangeNodeIndentResult =
  | NodeIndentSuccess
  | NodeIndentAtEdge
  | { ok: false; reason: NodeIndentFailureReason };
```
- `applyTreeChange` を1回だけ呼び、新しい親はそのコールバックの中で最新のノード配列から解決します。成功したときだけ1回の commit になり、選択と `documentRevision` は変えません。端と失敗ではノード・選択・履歴・「やり直す」を変えません。自動配置の `layoutNodeForest` が失敗したときは `placement-failed` です。
- 下げたときの新しい親の展開は、この型を受け取った `useNodeIndentAction` が、成功した下げのときだけ `expandNodes([newParentId])` で行います。

### 2.9 途中への親ノード挿入の型

途中への親ノード挿入（Phase 14。[features.md の 16 章](./features.md#16-途中への親ノード挿入)）で受け渡す型です。いずれもメモリ上だけで使い、保存形式（V3）・JSON・`localStorage`・編集履歴には現れません。`useNodes.insertParentNode` の戻り値の型 `InsertParentNodeResult` も、挿入の型を1か所にまとめるため `hooks/useNodes.ts` ではなく domain に置き、`hooks/useNodes.ts` から再 export しません。`useNodes` と `useNodeParentInsertionAction` はどちらも domain から import します。domain の `formatNodeParentInsertionFailureNotice`（`client/src/domain/nodes/nodeParentInsertionMessages.ts`）は `NodeParentInsertionFailureReason` だけを参照し、hooks を import しません。

#### `NodeParentInsertionFailureReason` / `NodeParentInsertionResult` (`client/src/domain/nodes/nodeParentInsertion.ts`)
`insertParentNode(nodes, nodeId, newNodeId, visibleNodeIds, mode): NodeParentInsertionResult` の結果の型です。

```typescript
export type NodeParentInsertionFailureReason =
  | "node-missing" // T が無い
  | "node-hidden" // T が見えていない
  | "invalid-structure" // T の親が配列に無い、T が自分自身を親にしている
  | "id-conflict" // 渡された新しい ID が既存のノードと重なる
  | "placement-failed"; // 手動配置の座標が有限でない・桁落ちする・間隔が取れない。useNodes.insertParentNode ではそれに加えて自動配置の失敗も含む

export type NodeParentInsertionResult =
  | { ok: true; nodes: Node[]; insertedId: number }
  | { ok: false; reason: NodeParentInsertionFailureReason };
```
- 検査はこの順で行い、最初に当たった理由を返します。端（`at-edge`）はありません（見えているノードなら、ルートを含めて必ず親を入れられます）。
- 成功時の `nodes` は、`nodes` を1回走査して作った新しい配列です。新しいノード N（`createParentNode(T, newNodeId)`。`client/src/domain/nodes/nodePlacement.ts`）を T の直前に積み、T を `parentId: newNodeId` に置き換えます。T 以外のノード（子孫を含む）は同じオブジェクトのままです。手動配置では `calculateIndentTranslation` と `translateBranch`（`client/src/domain/nodes/nodeIndentPlacement.ts`）で T の枝を平行移動し、自動配置では座標を変えません（呼び出し元の `applyTreeChange` が `layoutNodeForest` で配置し直します）。
- ヘッダーのボタンの有効・無効は `canInsertParentNode(nodes, nodeId, visibleNodeIds): boolean` が返します。未選択（`nodeId` が `null`）・見えていない・対象が無いときは `false` です。座標の失敗や不正なデータはここでは予測しません。

#### `InsertParentNodeResult` (`client/src/domain/nodes/nodeParentInsertion.ts`)
`useNodes.insertParentNode(nodeId, visibleNodeIds): InsertParentNodeResult` の戻り値の型です。

```typescript
export type InsertParentNodeResult =
  | { ok: true; insertedId: number }
  | { ok: false; reason: NodeParentInsertionFailureReason };
```
- `applyTreeChange` を1回だけ呼び、そのコールバックの中で、T は最新のノード配列から解決し、新しい ID は関連線とグループの ID も避けて採番します（`nodeIdAllocator.nextAvailableEntityIds`）。成功したときだけ1回の commit になり、N を選択します。`documentRevision` は変えません。失敗ではノード・選択・履歴・「やり直す」を変えません。自動配置の `layoutNodeForest` が失敗したときは `placement-failed` です。
- この型を受け取った `useNodeParentInsertionAction` が、成功したときだけ通知の枠を空にし（`clearNotice`）、ラベルの編集の要求を出します。失敗したときだけ `formatNodeParentInsertionFailureNotice(reason)`（理由によらず `{ kind: "error", message: "親ノードを挿入できませんでした。" }`）を通知します。

#### `NodeLabelEditRequest` (`client/src/types/nodeLabelEditRequest.ts`)
親の挿入の後に、`MapEditor` から `MapStage` へラベルの編集の開始を頼む要求です。検索の `NodeFocusRequest` と同じ形です。

```typescript
export type NodeLabelEditRequest = {
  nodeId: number;
  sequence: number;
  documentRevision: number;
};
```
- `useNodeParentInsertionAction` が、挿入が成功するたびに `sequence` を1増やして作ります。要求の `documentRevision` が今の値と等しいときだけ `labelEditRequest` として返し、違えば `null` を返します（成功した Undo / Redo・マップの置き換えの後に古い要求で編集を始めない）。
- `MapStage` の `useNodeLabelEditRequest` が受け取り、まだ処理していない `sequence` で、`documentRevision` が一致し、ノードがあるときだけ `startEditing(nodeId, "")` を1回呼びます。保存・書き出しの対象ではありません。

### 2.10 枝の移動の型

枝の切り取り・移動（Phase 14。[features.md の 17 章](./features.md#17-枝の切り取り移動)）で受け渡す型です。保存形式（V3）と JSON は変えません。別マップへの移動の間だけ使うジャーナルは 5.11 節を参照してください。

#### `BranchMoveFailureReason` / `BranchMoveResult` / `BranchTransferResult` (`client/src/domain/nodes/nodeBranchMove.ts`)
`moveNodeBranch(nodes, rootId, parentId, mode): BranchMoveResult`（同一マップ）と `transferNodeBranch(source, target, rootId, allocateIds): BranchTransferResult`（別マップ）の結果の型です。

```typescript
export type BranchMoveFailureReason =
  | "missing-node"
  | "invalid-parent"
  | "same-parent"
  | "placement-failed";

export type BranchMoveResult =
  | { ok: true; nodes: Node[]; rootId: number }
  | { ok: false; reason: BranchMoveFailureReason };

export type BranchTransferResult =
  | { ok: true; source: NodeMapState; target: NodeMapState; rootId: number }
  | { ok: false; reason: BranchMoveFailureReason };
```

#### `MoveBranchResult` (`client/src/hooks/useNodes.ts`)
`useNodes.moveBranch(rootId, parentId)` の戻り値です。

```typescript
export type MoveBranchResult =
  | { ok: true; rootId: number }
  | { ok: false; reason: BranchMoveFailureReason };
```

#### `BranchMoveMapTarget` (`client/src/hooks/branchMoveDialogState.ts`)
ダイアログの移動先の選択肢です。`MapIndexEntry` はこの形を満たすので、`Home` は `view.maps` をそのまま渡します。`updatedAt` は同じ名前のマップを見分ける表示に使います。

```typescript
export type BranchMoveMapTarget = Pick<MapIndexEntry, "id" | "name" | "updatedAt">;
```

#### `MapLibraryOperationResult` の `enteredProtectedMode` (`client/src/hooks/mapLibraryState.ts`)
操作の失敗で保護モードへ移ったことを示す値です。編集画面が作り直されてダイアログのエラー表示が消えるので、`useMapLibraryDialogState` はこの値を見てシェルの通知へ出し、フォーカスをヘッダーの「JSON書き出し」へ移します。

```typescript
export type MapLibraryOperationResult =
  | {
      ok: true;
      remounted: boolean;
      notice: OperationNotice | null;
      saveRetryNotice: OperationNotice | null;
    }
  | {
      ok: false;
      notice: OperationNotice;
      enteredProtectedMode?: true;
      canPermanentDelete?: boolean;
    };
```

---

## 3. MapDocument JSON スキーマ仕様

### 3.1 Version 1 スキーマ（Phase 5 初期）

Phase 5 の初期実装で策定された基本フォーマットです。ノードの基本幾何情報とラベル、ツリー構造のみを記録します。

#### JSON サンプル (Version 1)
```json
{
  "version": 1,
  "layoutMode": "manual",
  "nodes": [
    {
      "id": 1,
      "parentId": null,
      "x": 0,
      "y": 0,
      "width": 160,
      "height": 64,
      "label": "プロジェクト構想"
    },
    {
      "id": 2,
      "parentId": 1,
      "x": 240,
      "y": -50,
      "width": 160,
      "height": 64,
      "label": "要件定義"
    }
  ]
}
```

#### プロパティ仕様 (Version 1)
| プロパティ名 | 型 | 必須 | 制約・解説 |
| :--- | :--- | :---: | :--- |
| `version` | `1` (数値) | ○ | 必ず数値の `1` |
| `layoutMode` | `string` | ○ | `"manual"` または `"auto"` |
| `nodes` | `Array<object>` | ○ | ノードオブジェクトの配列 |
| `nodes[].id` | `number` | ○ | 1 以上の安全な整数 |
| `nodes[].parentId` | `number \| null` | ○ | `null` または 1 以上の安全な整数 |
| `nodes[].x` | `number` | ○ | 有限の数値 (`Number.isFinite`) |
| `nodes[].y` | `number` | ○ | 有限の数値 (`Number.isFinite`) |
| `nodes[].width` | `number` | ○ | 0 より大きい有限の数値 |
| `nodes[].height` | `number` | ○ | 0 より大きい有限の数値 |
| `nodes[].label` | `string` | ○ | ノード文字列 |

---

### 3.2 Version 2 スキーマ（Phase 6）

Phase 6 で追加された解像度フィルタリング（ズーム連動表示切り替え）に対応し、各ノードに `importance` プロパティが追加されました。

#### JSON サンプル (Version 2)
```json
{
  "version": 2,
  "layoutMode": "auto",
  "nodes": [
    {
      "id": 1,
      "parentId": null,
      "x": 0,
      "y": 0,
      "width": 160,
      "height": 64,
      "label": "プロジェクト構想",
      "importance": "high"
    },
    {
      "id": 2,
      "parentId": 1,
      "x": 240,
      "y": -50,
      "width": 160,
      "height": 64,
      "label": "要件定義",
      "importance": "medium"
    },
    {
      "id": 3,
      "parentId": 2,
      "x": 480,
      "y": -50,
      "width": 160,
      "height": 64,
      "label": "細部仕様メモ",
      "importance": "low"
    }
  ]
}
```

#### プロパティ仕様 (Version 2 追加項目)
| プロパティ名 | 型 | 必須 | 制約・解説 |
| :--- | :--- | :---: | :--- |
| `version` | `2` (数値) | ○ | 必ず数値の `2` |
| `nodes[].importance` | `string` | ○ | `"high"`, `"medium"`, `"low"` のいずれか（必須） |

---

### 3.3 Version 3 スキーマ（Phase 7 現行）

Phase 7（現行バージョン）で策定されたスキーマです。AI イラスト生成機能で作成されたサムネイル画像をノードに埋め込む `illustration` プロパティ（オプショナル）が追加されました。

Phase 18 では、Version 3 のまま（版は上げません）、詳細メモを保存する任意項目 `note`（文字列、10,000 文字以内）がノードに追加されました。メモが無いノードは項目ごと持ちません。古いアプリは `note` を知らないため、古いアプリで開いて保存し直すとメモは失われます。
同じく Phase 18 で、URL を保存する任意項目 `links`（http / https の URL の配列、最大 10 件、各 2,048 文字以内）がノードに追加されました。URL が無いノードは項目ごと持ちません。古いアプリで開いて保存し直すと URL は失われます。
同じく Phase 18 で、タグを保存する任意項目 `tags`（文字列の配列、最大 10 件、各 30 文字以内）がノードに追加されました。タグが無いノードは項目ごと持ちません。古いアプリで開いて保存し直すとタグは失われます。
同じく Phase 18 で、出典を保存する任意項目 `sources`（オブジェクトの配列、最大 10 件。各要素は `title` 必須・`page` / `url` 任意）がノードに追加されました。出典が無いノードは項目ごと持ちません。古いアプリで開いて保存し直すと出典は失われます。
Phase 19 では、Version 3 のまま（版は上げません）、別マップや特定ノードへの参照を保存する任意項目 `mapLinks`（オブジェクトの配列、最大 10 件。各要素は `targetMapId` 必須・`targetNodeId` 任意）がノードに追加されました。マップ間リンクが無いノードは項目ごと持ちません。古いアプリで開いて保存し直すとマップ間リンクは失われます。
Phase 25 では、Version 3 のまま、編集ロックの任意項目 `locked`（`true` のみ）がノードに追加されました。ロックが無いノードは項目ごと持ちません。
#53（ラベル文字サイズ・太字・下線）では、Version 3 のまま、任意項目 `labelFontSize`（`12 | 14 | 18 | 24`。欠落＝14、encode 時 14 はキー省略）・`labelBold`（`true` のみ）・`labelUnderline`（`true` のみ）がノードに追加されました。標準・通常・下線なしのノードは項目ごと持ちません。不正値は項目削除（文書全体は失敗させません）。
Phase 29 では、Version 3 のまま、文書級任意項目 `layoutStyle`（`"orthogonal" | "radial"`。欠落＝orthogonal、`orthogonal` はエンコード時キー省略）・`branchLayouts`（`{ nodeId, direction }[]`。欠落＝空、空配列はキー省略）と、ノード任意項目 `layoutPinned`（`true` のみ。欠落＝非固定）が追加されました。未知の `layoutStyle` はキー削除、不正な `branchLayouts` 要素はエントリ除去で文書成功です。
Phase 31 では、Version 3 のまま、文書級任意項目 `tour`（オブジェクト。`version: 1`・`title`・`steps[]`。各ステップは `id`・`snapshot`・任意 `caption`）が追加されました。不正な `tour` 全体は項目削除、不正ステップは除外、0 ステップならキー省略です（[features.md の 36 章](./features.md#36-プレゼンテーションと案内phase-31)）。

Phase 35 では、Version 3 のまま、文書級任意項目 `learn`（オブジェクト。`version: 1`・`revealedNodeIds`・任意 `cards[]`。各カードは `id`・`prompt`・`answer`・`sourceNodeIds`）が追加されました。不正な `learn` 全体は項目削除、不正カードは除外、進捗もカードも空ならキー省略です（[features.md の 37 章](./features.md#37-学習と復習phase-35)）。

#### JSON サンプル (Version 3)
```json
{
  "version": 3,
  "layoutMode": "manual",
  "nodes": [
    {
      "id": 1,
      "parentId": null,
      "x": 0,
      "y": 0,
      "width": 160,
      "height": 116,
      "label": "未来都市構想",
      "importance": "high",
      "illustration": "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAEAAQEBREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA="
    },
    {
      "id": 2,
      "parentId": 1,
      "x": 240,
      "y": 0,
      "width": 160,
      "height": 64,
      "label": "スマート交通網",
      "importance": "medium"
    }
  ]
}
```

#### プロパティ仕様 (Version 3 追加項目)
| プロパティ名 | 型 | 必須 | 制約・解説 |
| :--- | :--- | :---: | :--- |
| `version` | `3` (数値) | ○ | 必ず数値の `3` |
| `nodes[].height` | `number` | ○ | `illustration` を持つノードは最低 116px (`ILLUSTRATED_NODE_HEIGHT`) |
| `nodes[].illustration` | `string` | △ (任意) | 縮小 JPEG の Data URL。イラストが無い場合は **キー自体を含めない** |
| `nodes[].note` | `string` | △ (任意) | 詳細メモ（10,000 文字以内。空白だけのメモは項目ごと持たない）。無い場合はキー自体を含めない。V1/V2 では存在しても無視する |
| `nodes[].links` | `string[]` | △ (任意) | 添付した URL（http / https、最大 10 件、各 2,048 文字以内）。読み込みでは各要素を `URL.href` に正規化し、重複は後のものを捨て、空なら項目ごと持たない。無い場合はキー自体を含めない。V1/V2 では存在しても無視する |
| `nodes[].tags` | `string[]` | △ (任意) | タグ（最大 10 件、各 30 文字以内）。読み込みでは各要素の前後の空白を削って連続する空白を 1 個にまとめ、`nameComparisonKey`（`U+200D`・`U+FE0E`・`U+FE0F` の除去 → NFKC → 空白のまとめと trim → 小文字化 → NFKC）で同じになるものは後のものを捨て、空なら項目ごと持たない。無い場合はキー自体を含めない。V1/V2 では存在しても無視する |
| `nodes[].sources` | `object[]` | △ (任意) | 出典（最大 10 件。各要素は `title`（必須）と任意の `page`・`url`）。読み込みでは件数・未知キー・各文字列の長さを正規化より先に判定し、タイトル・ページ・URL を正規化し、`nodeSourceKey` が同じものは後のものを捨て、空なら項目ごと持たない。無い場合はキー自体を含めない。V1/V2 では存在しても無視する |
| `nodes[].mapLinks` | `object[]` | △ (任意) | マップ間リンク（最大 10 件。各要素は `targetMapId`（必須・`MAP_ID_PATTERN`）と任意の `targetNodeId`（1 以上の安全な整数））。読み込みでは件数・要素のプレーンオブジェクト型・未知キー・各フィールド型を正規化より先に判定し、`normalizeNodeMapLink` を通して `nodeMapLinkKey` が同じものは後のものを捨て、空なら項目ごと持たない。無い場合はキー自体を含めない。V1/V2 では存在しても無視する |
| `layoutStyle` | `string` | △ (任意) | `"orthogonal"` または `"radial"`（Phase 29）。欠落＝orthogonal。未知値はキー削除。`orthogonal` はエンコード時キー省略。V1/V2 では無視 |
| `branchLayouts` | `object[]` | △ (任意) | 枝ごとの配置方向（Phase 29。各要素は `nodeId`・`direction`=`"lr"\|"rl"\|"tb"\|"bt"`）。不正要素は除去。空ならキー省略。V1/V2 では無視 |
| `tour` | `object` | △ (任意) | プレゼンテーションツアー（Phase 31）。`version: 1`・`title`（1〜80 CP）・`steps`（1〜50。各要素は `id`・`snapshot`・任意 `caption` 500 CP）。0 ステップ・不正全体はキー省略／削除。V1/V2 では無視 |
| `learn` | `object` | △ (任意) | 学習・復習（Phase 35）。`version: 1`・`revealedNodeIds`（数値 ID 配列）・任意 `cards`（1〜100。各要素は `id`・`prompt`・`answer` 各 1〜500 CP・`sourceNodeIds` 1〜3）。空進捗かつカード無し・不正全体はキー省略／削除。V1/V2 では無視 |
| `nodes[].layoutPinned` | `true` | △ (任意) | 自動配置時の位置固定（Phase 29）。`true` のみ。不正・欠落はキー削除／省略。V1/V2 では無視 |
| `nodes[].icon` | `string` | △ (任意) | 絵文字アイコン（書記素ちょうど 1・CP 1〜16・Extended_Pictographic 必須）。不正・欠落はキー削除／省略。V1/V2 では存在しても無視する |
| `nodes[].kind` | `string` | △ (任意) | ノード種別（`question` / `conclusion` / `evidence` / `idea`）。許可外・欠落はキー削除／省略。V1/V2 では存在しても無視する |

---

### 3.4 バージョン間差分対照表

| 項目 | Version 1 | Version 2 | Version 3 (現行) |
| :--- | :--- | :--- | :--- |
| **策定フェーズ** | Phase 5 | Phase 6 | Phase 7 |
| **`version` 値** | `1` | `2` | `3` |
| **`nodes[].importance`** | 未対応（読込時 `"medium"` 補完） | **必須** (`"high" \| "medium" \| "low"`) | **必須** (`"high" \| "medium" \| "low"`) |
| **`nodes[].illustration`**| 未対応（存在しても破棄） | 未対応（存在しても破棄） | **対応** (JPEG Data URL、省略可能) |
| **`nodes[].note`** | 未対応（存在しても破棄） | 未対応（存在しても破棄） | **対応** (文字列、10,000 文字以内、省略可能) |
| **`nodes[].links`** | 未対応（存在しても破棄） | 未対応（存在しても破棄） | **対応** (http/https の URL の配列、最大 10 件、省略可能) |
| **`nodes[].tags`** | 未対応（存在しても破棄） | 未対応（存在しても破棄） | **対応** (タグ名の配列、最大 10 件、省略可能) |
| **`nodes[].sources`** | 未対応（存在しても破棄） | 未対応（存在しても破棄） | **対応** (出典オブジェクトの配列、最大 10 件、省略可能) |
| **`nodes[].mapLinks`** | 未対応（存在しても破棄） | 未対応（存在しても破棄） | **対応** (マップ間リンクオブジェクトの配列、最大 10 件、省略可能) |
| **最小ノード高制約** | 0 超の有限数値 | 0 超の有限数値 | イラスト有りの場合 最低 116px |
| **保存時出力形式** | — | — | **常に Version 3 形式で出力** |

---

## 4. デコード・マイグレーション・バリデーション仕様

ドキュメントの解析および検証ロジックは `client/src/domain/persistence/` 配下に隔離され、完全なテストカバレッジによって保護されています。

```text
[デコード・バリデーション パイプライン]

入力 JSON 文字列
      │
      ▼
 1. JSON.parse (構文解析) ─────────── 構文不正 ───► エラー: "JSONを解析できませんでした。"
      │ 正常
      ▼
 2. トップレベル構造検証 ──────────── 形式不正 ───► エラー: "マップデータの形式が不正です。"
    (version: 1|2|3, layoutMode)      未対応version ─► エラー: "未対応のマップ形式です。"
      │ 正常
      ▼
 3. ノード個別正規化 (ループ)
    ├─ 基本型検証 (id, parentId, x, y, width, height, label)
    ├─ importance マイグレーション & 検証
    ├─ illustration マイグレーション & 検証
    ├─ note 検証（V3 のみ。V1/V2 は無視）
    ├─ links 検証（V3 のみ。V1/V2 は無視）
    ├─ tags 検証（V3 のみ。V1/V2 は無視）
    ├─ sources 検証（V3 のみ。V1/V2 は無視）
    ├─ mapLinks 検証（V3 のみ。V1/V2 は無視）
    ├─ locked 検証（V3 のみ。V1/V2 は無視。`true` 以外は項目削除）
    └─ labelFontSize / labelBold / labelUnderline 検証（V3 のみ。V1/V2 は無視。不正・標準値は項目削除）
      │ 不正あり ──────────────────────────────► エラー: "node[i].xxxは..."
      ▼ 全ノード正常
 4. グラフ構造整合性検証 (validateMapDocumentGraph)
    ├─ ID 重複検出
    ├─ 親ノード存在検証
    └─ 循環参照 (サイクル) / 自己ループ検出
      │ 不正あり ──────────────────────────────► エラー: "親子関係が循環しています。" 等
      ▼ 正常
 5. 文書級 relations / groups 正規化（V3 のみ。`normalizeRelations` / `normalizeGroups`）
    ├─ 不正要素はエントリ除去（文書全体は失敗させない）
    ├─ 非配列ならキーごと無視
    └─ relation/group id をノード id と衝突しないよう reserved に積む
 6. 文書級 tour 正規化（V3 のみ。`normalizeTour`）
    ├─ 不正 tour 全体は項目削除
    ├─ 不正ステップは個別除外。0 件なら tour 削除
    └─ 51 件超は先頭 50 に切り詰め
 7. 文書級 learn 正規化（V3 のみ。`normalizeLearn`）
    ├─ 不正 learn 全体は項目削除
    ├─ 不正カードは個別除外。0 件なら cards キーなし
    └─ revealed も cards も空なら learn 削除
 Version 3 ドキュメント オブジェクト (ok: true)
```

### 4.1 デコード・パイプライン概要

`client/src/domain/persistence/mapDocumentDecoder.ts` の `parseMapDocumentJsonWithVersion` 関数がエントリポイントとなります。

```typescript
export function parseMapDocumentJsonWithVersion(
  json: string,
): MapDocumentResult<{ document: MapDocumentV3; sourceVersion: MapDocumentVersion }>
```

- 入力文字列を `JSON.parse` し、オブジェクトであること、`version` が `1`, `2`, `3` のいずれかであること、`layoutMode` が `"manual"` または `"auto"` であること、`nodes` が配列であることを検証します。
- 各ノードを `normalizeMapDocumentNode` に渡し、マイグレーションと正規化を適用します。
- 全ノードが正規化された後、`validateMapDocumentGraph` でグラフ全体の構造的整合性を検証します。
- V3 では続けて `normalizeMapDocumentOptionalFields`（`mapDocumentOptionalFields.ts`）で文書級の任意項目を正規化します。`relations` / `groups` は不正要素だけを除去します（`mapDocumentState.ts` が状態投影を担う）。
- 成功時は、入力が Version 1 や 2 であっても、**常に最新の `MapDocumentV3` 形式へ自動アップグレード** されて返却されます（元のバージョンは `sourceVersion` として返されます）。

### 4.2 バージョンマイグレーション規則

| 入力バージョン | `importance` の処理 | `illustration` の処理（`note`・`links`・`tags`・`sources`・`mapLinks`・`locked`・`labelFontSize`・`labelBold`・`labelUnderline`・`icon`・`kind` も同様に、V1 / V2 では無視し、V3 では検証して保持。`locked` / 書式 / `icon` / `kind` の不正値は項目削除） | 出力バージョン |
| :--- | :--- | :--- | :--- |
| **Version 1** | デフォルト値 `"medium"`（`DEFAULT_NODE_IMPORTANCE`）を自動補完。もし入力中に `importance` フィールドが存在しても無視・上書きされる。 | 存在しても完全に無視され、`undefined`（項目なし）へ正規化される。 | **Version 3** |
| **Version 2** | 入力値の検証を厳格に実施（`"high"`, `"medium"`, `"low"` 以外はエラー）。 | 存在しても完全に無視され、`undefined`（項目なし）へ正規化される。 | **Version 3** |
| **Version 3** | 入力値の検証を厳格に実施。 | Data URL 形式および画像サイズの厳格な検証を実施し、適合すれば保持。 | **Version 3** |

### 4.3 ノード入力値バリデーション仕様

`client/src/domain/persistence/mapDocumentNode.ts` において、各ノードのフィールドは以下の条件で検証されます。違反した場合は `node[${index}].${field}は...` の形式でエラーが返されます。

1. **オブジェクト型チェック**:
   - `typeof value !== "object" || value === null || Array.isArray(value)` の場合:
     `"node[${index}]はオブジェクトである必要があります。"`
2. **`id`**:
   - 条件: `Number.isSafeInteger(id) && id > 0`
   - エラー: `"node[${index}].idは1以上の安全な整数である必要があります。"`
3. **`parentId`**:
   - 条件: `parentId === null || (Number.isSafeInteger(parentId) && parentId > 0)`
   - エラー: `"node[${index}].parentIdはnullまたは1以上の安全な整数である必要があります。"`（`0` や負数、小数はエラー）
4. **`x`, `y`**:
   - 条件: `typeof val === "number" && Number.isFinite(val)`
   - エラー: `"node[${index}].xは有限の数値である必要があります。"` / `"node[${index}].yは有限の数値である必要があります。"`
5. **`width`**:
   - 条件: `typeof width === "number" && Number.isFinite(width) && width > 0`
   - エラー: `"node[${index}].widthは0より大きい有限の数値である必要があります。"`
6. **`height`**:
   - 条件: `typeof height === "number" && Number.isFinite(height) && height > 0`
   - エラー: `"node[${index}].heightは0より大きい有限の数値である必要があります。"`
   - **自動補正**: イラストが有効なノードの場合、`getIllustratedNodeMinHeight(height)` により、`Math.max(height, 116)` に引き上げられます。
7. **`label`**:
   - 条件: `typeof label === "string"`
   - エラー: `"node[${index}].labelは文字列である必要があります。"`
8. **`importance`**:
   - Version 2 および 3 で検証:
     `importance === "high" || importance === "medium" || importance === "low"`
   - エラー: `"node[${index}].importanceはhigh、medium、lowのいずれかである必要があります。"`
9. **`note`**（`mapDocumentNodeNote.ts`）:
   - Version 3 のみ検証。V1 / V2 では存在しても無視（`undefined`）。`undefined` は項目なし。
   - 条件: `typeof note === "string" && note.length <= 10000`（上限は正規化の前の値で判定し、切り詰めない）。
   - 10,000 文字は `string.length`（UTF-16 のコード単位）で数える（絵文字などは 2 文字分）。
   - 上限内では、末尾の対になっていない上位サロゲートを削り、空文字・空白だけなら `undefined`（項目ごと持たない）に正規化する。
   - エラー: `"node[${index}].noteは10000文字以内の文字列である必要があります。"`
10. **`links`**（`mapDocumentNodeLinks.ts`）:
   - Version 3 のみ検証。V1 / V2 では存在しても無視（`undefined`）。`undefined` は項目なし。
   - 条件: 配列で、件数が 10 以下、各要素が文字列で `length` が 2,048 以下（前後の空白を削る前の値。件数と長さは URL の解析より先に判定する）、各要素が `normalizeNodeLinkUrl`（前後の空白を削り、`new URL` で解釈でき、`protocol` が `http:` / `https:`、`username` / `password` が空、`href` の長さが 2,048 以下）を通る。
   - 通った要素は `URL.href` に正規化し、重複は後のものを捨てる。空になれば `undefined`（項目ごと持たない）。
   - エラー: `"node[${index}].linksは、http または https の URL（2048文字以内）の配列（最大10件）である必要があります。"`
11. **`tags`**（`mapDocumentNodeTags.ts`）:
   - Version 3 のみ検証。V1 / V2 では存在しても無視（`undefined`）。`undefined` は項目なし。
   - 条件: 配列で、件数が 10 以下、各要素が文字列で `length` が 256 以下（前後の空白を削る前の値。件数と長さは正規化より先に判定する）、各要素が `normalizeNodeTagName`（前後の空白を削って空でない、連続する空白を半角スペース 1 個にまとめた後に制御文字、見えない書式文字（`\p{Default_Ignorable_Code_Point}` と `U+FFF9`〜`U+FFFB`。ゼロ幅スペース `U+200B`・双方向制御・`U+2060` など。ゼロ幅結合子 `U+200D` と異体字セレクタ `U+FE0E`・`U+FE0F` は除く）を含まない、この 3 文字と空白だけの要素（例: `U+200D`・空白・`U+200D`。`nameComparisonKey` が空になる）でない（そのような要素は invalid で読み込みを失敗させる）、まとめた後の長さが 30 以下）を通る。
   - 通った要素はまとめた名前にし、`nameComparisonKey`（`U+200D`・`U+FE0E`・`U+FE0F` の除去 → NFKC → 空白のまとめと trim → 小文字化 → NFKC）が同じものは後のものを捨てる（保存する名前は変えない）。空になれば `undefined`（項目ごと持たない）。
   - エラー: `"node[${index}].tagsは、30文字以内のタグ名の配列（最大10件）である必要があります。"`
12. **`sources`**（`mapDocumentNodeSources.ts`）:
   - Version 3 のみ検証。V1 / V2 では存在しても無視（`undefined`）。`undefined` は項目なし。
   - 条件: 配列で、件数が 10 以下、各要素がオブジェクトで既知キー（`title`・`page`・`url`）のみ、`title` が必須の文字列、任意の `page` / `url` があるときは文字列。件数と各文字列の `length`（タイトル・ページは入力先行 256、URL はリンクと同じ）は正規化より先に判定する。各要素が `normalizeNodeSource`（タイトル必須・ページ任意・URL は `normalizeNodeLinkUrl`）を通る。
   - 通った要素は正規化し、`nodeSourceKey` が同じものは後のものを捨てる。空になれば `undefined`（項目ごと持たない）。
   - エラー: `"node[${index}].sourcesは、タイトル（200文字以内）・ページ（80文字以内）・http/https の URL からなる出典の配列（最大10件）である必要があります。"`
13. **`mapLinks`**（`mapDocumentNodeMapLinks.ts`）:
   - Version 3 のみ検証。V1 / V2 では存在しても無視（`undefined`）。`undefined` は項目なし。
   - 条件: 配列で、件数が 10 以下（`NODE_MAP_LINKS_MAX_COUNT`）、各要素がプレーンオブジェクトで既知キー（`targetMapId`・`targetNodeId`）のみ、必須の `targetMapId` が文字列かつ `isValidMapId`（`MAP_ID_PATTERN`）を満たし、任意の `targetNodeId` があるときは 1 以上の安全な整数（`isValidTargetNodeId`）。件数・プレーンオブジェクト型・未知キー・各フィールド型は正規化より先に判定する。
   - 通った要素は `normalizeNodeMapLink` で正規化し（`targetNodeId` 未指定時はキー省略）、`nodeMapLinkKey` が同じものは後のものを捨てる。空になれば `undefined`（項目ごと持たない）。
   - エラー: `"node[${index}].mapLinksは、有効なマップ ID と任意のノード ID（1以上の安全な整数）からなるマップ間リンクの配列（最大10件）である必要があります。"`
   - JSON 読み込み（置き換え）では、自分自身を指すリンク（`targetMapId` が読み込んだマップで `targetNodeId` が同じノード）を検査しません（割り切り。手で作った・ほかのマップから持ってきたファイルでしか起きず、害はリンクを押すと自分のノードへ移動するだけのため。リンクの追加では `self-node` で拒否し、統合では除きます）。

### 4.4 イラスト画像・Data URL バリデーション仕様

`client/src/domain/persistence/mapDocumentNodeIllustration.ts`、`client/src/domain/illustration/illustrationDataUrl.ts`、および `client/src/domain/illustration/jpegDimensions.ts` で実装されています。

不正なイラストが指定された場合のエラー:
`"node[${index}].illustrationは、画像のdata URLである必要があります。"`

#### 検証ルール:
1. **正規表現および文字長制限 (`isIllustrationDataUrl`)**:
   - パターン: `/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/`
   - **JPEG 形式のみ許可**: SVG（XSS スクリプト混入リスク）や PNG は拒否。
   - **文字長制限**: 文字列長が `100_000` 文字（`MAX_ILLUSTRATION_DATA_URL_LENGTH`）以下であること。localStorage 容量（約 5MB）の圧迫を防ぎます。
2. **JPEG バイナリ寸法制限 (`isAcceptableIllustrationSize`)**:
   - 巨大画像を仕込んでデコード時にブラウザがメモリ不足（OOM）でクラッシュする攻撃を防ぐため、**画像をデコードせずにバイナリ解析（SOF マーカー）** します。
   - `getJpegDimensions` により、SOF0〜SOF15（Start of Frame）マーカーからヘッダの幅・高さを読み取ります。
   - 条件: `1 <= width <= 512` かつ `1 <= height <= 512` (`MAX_ILLUSTRATION_IMAGE_DIMENSION = 512`)。

### 4.5 グラフ構造整合性バリデーション仕様

`client/src/domain/persistence/mapDocumentGraph.ts` の `validateMapDocumentGraph` 関数が担当します。

```mermaid
graph TD
    Start([ノードリスト配列]) --> CheckDuplicate[ノードID重複チェック]
    CheckDuplicate -- 重複あり --> ErrDup[エラー: ノードID X が重複しています。]
    CheckDuplicate -- 正常 --> CheckParent[親ノード存在チェック]
    CheckParent -- 親が存在しない --> ErrParent[エラー: 親ノード X が存在しません。]
    CheckParent -- 正常 --> DFS[深さ優先探索によるサイクル検出]
    DFS -- visiting 再訪あり --> ErrCycle[エラー: 親子関係が循環しています。]
    DFS -- 全ノード visited --> Success([検証成功: Node配列返却])
```

1. **ノード ID 重複チェック**:
   - `nodesById = new Map<number, Node>()` に登録しながら探索。
   - 既に登録済みの ID が現れた場合:
     `"ノードID ${current.id} が重複しています。"`
2. **親ノード（`parentId`）存在チェック**:
   - `current.parentId !== null` かつ `!nodesById.has(current.parentId)` の場合:
     `"親ノード ${current.parentId} が存在しません。"`
     （ツリーから切り離された不正な親参照を検出）
3. **循環参照（サイクル）検出アルゴリズム**:
   - 各ノードを起点として、親ノードをルート方向へ遡るトラバーサルを実行。
   - 訪問状態を `"visiting"`（現在探索中パス）と `"visited"`（探索完了済みパス）の 2 状態で管理。
   - トラバーサル中に現在 `"visiting"` 状態のノードに再度到達した場合、閉路（サイクル）が存在すると判定:
     `"親子関係が循環しています。"`
   - **検出可能な不正例**:
     - 自己ループ: `node.parentId === node.id`
     - 相互参照ループ: `nodeA.parentId = nodeB` かつ `nodeB.parentId = nodeA`
     - 長大な間接ループ: `A -> B -> C -> A`
     - ルートノードを持たない閉じたループ
   - **スケーラビリティ**: 再帰関数ではなく `while` ループによる非再帰探索を行っているため、10,000 ノード規模のチェーン構造でもコールスタック制限（RangeError: Maximum call stack size exceeded）に達することなく高速に検証可能です。

### 4.6 エラーメッセージ一覧

| 対象 | エラーメッセージ文字列 | 発生契機 |
| :--- | :--- | :--- |
| **JSON** | `JSONを解析できませんでした。` | `JSON.parse` 例外 |
| **ルート構造** | `マップデータの形式が不正です。` | ルートがオブジェクトでない、`null`、配列 |
| **ルート構造** | `未対応のマップ形式です。` | `version` が `1`, `2`, `3` 以外 |
| **ルート構造** | `レイアウトモードが不正です。` | `layoutMode` が `"manual"`, `"auto"` 以外 |
| **ルート構造** | `ノード一覧が不正です。` | `nodes` が配列でない |
| **ノード単体** | `node[${i}]はオブジェクトである必要があります。` | ノード要素がオブジェクトでない |
| **ノード単体** | `node[${i}].idは1以上の安全な整数である必要があります。` | `id` が 0 以下、小数、非数値、安全外整数 |
| **ノード単体** | `node[${i}].parentIdはnullまたは1以上の安全な整数である必要があります。` | `parentId` が 0、負数、小数、非数値 |
| **ノード単体** | `node[${i}].xは有限の数値である必要があります。` | `x` が NaN、無限大、非数値 |
| **ノード単体** | `node[${i}].yは有限の数値である必要があります。` | `y` が NaN、無限大、非数値 |
| **ノード単体** | `node[${i}].widthは0より大きい有限の数値である必要があります。` | `width` が 0 以下、NaN、無限大 |
| **ノード単体** | `node[${i}].heightは0より大きい有限の数値である必要があります。` | `height` が 0 以下、NaN、無限大 |
| **ノード単体** | `node[${i}].labelは文字列である必要があります。` | `label` が文字列でない |
| **ノード単体** | `node[${i}].importanceはhigh、medium、lowのいずれかである必要があります。` | V2/V3 で重要度値が不正 |
| **ノード単体** | `node[${i}].illustrationは、画像のdata URLである必要があります。` | V3 で Data URL 形式違反、10万文字超過、512px超過 |
| **ノード単体** | `node[${i}].noteは10000文字以内の文字列である必要があります。` | V3 で `note` が文字列でない、または 10,000 文字超過 |
| **ノード単体** | `node[${i}].linksは、http または https の URL（2048文字以内）の配列（最大10件）である必要があります。` | V3 で `links` が配列でない、11 件以上、文字列でない要素、2,048 文字超過の要素、http / https 以外・資格情報つき・URL として不正な要素 |
| **ノード単体** | `node[${i}].tagsは、30文字以内のタグ名の配列（最大10件）である必要があります。` | V3 で `tags` が配列でない、11 件以上、文字列でない要素、256 文字超過の要素、空・使えない文字を含む・まとめて 30 文字を超える要素 |
| **ノード単体** | `node[${i}].sourcesは、タイトル（200文字以内）・ページ（80文字以内）・http/https の URL からなる出典の配列（最大10件）である必要があります。` | V3 で `sources` が配列でない、11 件以上、要素がオブジェクトでない、未知キーあり、必須 `title` 欠落、各フィールドの型不正、入力長の先行超過、正規化失敗 |
| **ノード単体** | `node[${i}].mapLinksは、有効なマップ ID と任意のノード ID（1以上の安全な整数）からなるマップ間リンクの配列（最大10件）である必要があります。` | V3 で `mapLinks` が配列でない、11 件以上、要素がプレーンオブジェクトでない、未知キーあり、必須 `targetMapId` 欠落・形式不正、任意 `targetNodeId` が 1 以上の安全な整数でない |
| **グラフ整合性**| `ノードID ${id} が重複しています。` | 同一 ID を持つノードが複数存在 |
| **グラフ整合性**| `親ノード ${parentId} が存在しません。` | `parentId` がノードリスト内に存在しない |
| **グラフ整合性**| `親子関係が循環しています。` | 自己ループまたは循環参照が存在 |

---

## 5. ブラウザ localStorage 永続化仕様

Phase 12 から、名前を付けた複数のマップを保存します。マップの一覧（インデックス）と各マップの中身（本体）を別のキーに分け、本体の中身は今までどおり Version 3 の JSON です。`localStorage` を直接読み書きするのは `client/src/services/persistence/mapLibraryStorage.ts` だけで（旧キーの読み取り・削除・移行のやり直しが失敗したときの書き戻しは、ここから `mapStorage.ts` の関数を呼ぶ）、フックやコンポーネントは `getItem`・`setItem`・`removeItem` を直接呼びません。

### 5.1 ストレージキーと保存フォーマット

- **保存先**: ブラウザの標準 `window.localStorage`（取得は `getBrowserMapLibraryStorage()`。取得が例外を投げたときは `null`）

| 用途 | キー | 定数・関数 | 中身 |
| :--- | :--- | :--- | :--- |
| インデックス | `draw-my-map.maps.v1` | `MAP_INDEX_STORAGE_KEY` | `MapIndexV1` の JSON（`encodeMapIndex` = `JSON.stringify(index)`。整形しない） |
| マップ本体 | `draw-my-map.maps.v1.doc.<id>` | `mapBodyKey(id)`（接頭辞 `MAP_BODY_KEY_PREFIX`） | Version 3 の JSON（`serializeMapDocument` の出力） |
| 壊れたインデックスの退避 | `draw-my-map.maps.v1.corrupt-backup` | `MAP_INDEX_BACKUP_STORAGE_KEY` | 壊れていたインデックスの生の文字列 |
| 旧キー（移行元） | `draw-my-map.map.v1` | `MAP_STORAGE_KEY`（`mapStorage.ts`） | Phase 11 までの単一マップの JSON（Version 1〜3） |
| 枝の移動のジャーナル | `draw-my-map.branch-move.v1` | `BRANCH_MOVE_JOURNAL_KEY`（`branchMoveJournal.ts`） | 別マップへの移動の間だけ置く原本の JSON（5.11 節） |
| 一括追加復元のジャーナル | `draw-my-map.library-restore.v1` | `LIBRARY_RESTORE_JOURNAL_KEY`（`libraryRestoreJournal.ts`） | 追加復元の途中で一覧と新規本体を戻すための JSON（5.12 節） |
| ゴミ箱インデックス | `draw-my-map.trash.v1` | `MAP_TRASH_INDEX_KEY`（`mapTrashStorage.ts`） | `MapTrashIndexV1` の JSON（`encodeMapTrashIndex`。5.14 節） |
| ゴミ箱本体 | `draw-my-map.trash.v1.doc.<id>` | `mapTrashBodyKey(trashId)`（接頭辞 `MAP_TRASH_BODY_KEY_PREFIX`） | 削除時点のマップ本体 JSON（`hasBody: false` の空マップは作成しない。5.14 節） |
| マップライブラリメタデータ | `draw-my-map.library-meta.v1` | `MAP_LIBRARY_META_STORAGE_KEY`（`mapLibraryMetaStorage.ts`） | `MapLibraryMetaV1` の JSON（`encodeMapLibraryMeta`。お気に入り・最終閲覧日時・フォルダー。5.15 節） |

- 本体のキーは `mapBodyKey(id)` の1か所だけで作ります。id は `MAP_ID_PATTERN`（`/^[A-Za-z0-9_-]{1,64}$/`）に合う文字列で、区切りの `.` を含みません。
- 一覧と本体のキーはすべて `draw-my-map.maps.v1` で始まり、旧キー `draw-my-map.map.v1` やゴミ箱キー（`draw-my-map.trash.v1` / `draw-my-map.trash.v1.doc.*`）とは前方一致で重なりません。アクティブ本体を列挙するときは接頭辞 `draw-my-map.maps.v1.doc.` で探し、残りが id の形式に合うものだけを本体とみなすため、旧キー・退避キー・ゴミ箱キーをアクティブ本体や一括バックアップの孤立本体と取り違えません。また、ゴミ箱データは既存の `MapIndexV1`・`draw-my-map.maps.v1.doc.*`・一括バックアップ形式 v1（`LibraryBackupV1`）には含めません。
- インデックスに載っていない本体（孤立した本体）は、読み込み時に無視し、自動では消しません。インデックスにあって本体が無い項目は、空のマップ（まだ一度も保存していないマップ）として開きます。
- **本体の保存データ形式**:
  インデント 2 スペースで整形され、末尾に改行コード（`\n`）が付与された Version 3 の JSON 文字列。マップ名は本体に含めず、インデックスにだけ持ちます。

```typescript
// client/src/domain/persistence/mapDocumentEncoder.ts
export function serializeMapDocument(document: MapDocument): string {
  return `${JSON.stringify(
    createMapDocument(document.nodes, document.layoutMode, document),
    null,
    2,
  )}\n`;
}
```

- **id の生成** (`generateMapId` in `services/persistence/mapIdGenerator.ts`): `crypto.randomUUID()` が使えればそれを使い、使えなければ `Date.now().toString(36)` と `Math.random().toString(36).slice(2, 10)` を `-` でつないだ文字列にします。`pickUnusedMapId`（`domain/mapLibrary/mapIndex.ts`）が、形式に合わない id と、インデックスの既存の id・`localStorage` に本体が残っている id（孤立した本体。読み取りに失敗した id も使用済みとみなす）を避けて、最大10回まで作り直します。決まらなければ `null` を返し、呼び出し元は作成を中止します。
- **日時**: 作成日時と更新日時は `now().toISOString()`（UTC）で保存します。一覧の表示は `formatMapUpdatedAt` が数値から組み立てる「更新: YYYY/MM/DD HH:mm」（ローカル時刻）で、`toLocaleString` は使いません。

### 5.2 インデックスの型と読み込み・正規化

#### `MapIndexEntry` / `MapIndexV1` (`client/src/domain/mapLibrary/mapIndex.ts`)

```typescript
export type MapIndexEntry = {
  id: string;        // MAP_ID_PATTERN に合う文字列
  name: string;      // 正規化済み。1〜50 コードポイント
  createdAt: string; // ISO 8601（UTC、toISOString の形式）
  updatedAt: string; // 同上
};

export type MapIndexV1 = {
  version: 1;
  currentMapId: string;          // maps のいずれかの id
  maps: MapIndexEntry[];         // 作成順。1件以上
  legacyCleanupPending: boolean; // 旧キーを次の起動で消すか
};
```

- `maps` の配列順は作成順で、表示順には使いません。一覧の表示順（`sortMapEntriesForDisplay`）は「更新日時の新しい順 → 作成日時の新しい順 → id の昇順」です。開いているマップを削除したときに次に開くマップも、同じ規則で残りの先頭を選びます（`selectNextMapAfterRemoval`）。
- 更新日時を変えるのは、そのマップの本体の書き込みが成功したときだけです（自動保存、flush、JSON 読み込みの後の強制保存）。名前の変更と切り替えでは変えません。作成時は作成日時と同じ値にします。

#### 読み込みと正規化（`decodeMapIndex(raw: string): MapIndexDecodeResult`）

起動時のインデックスの判定は、すべてこの純関数の結果で行います。結果は `{ kind: "ok", index, repaired }` か `{ kind: "corrupt" }` です。インデックスのキーが無い（`getItem` が `null`）場合は、呼び出し側で「無い」として別に扱います。

| 入力 | 扱い |
| :--- | :--- |
| JSON として読めない、トップレベルがオブジェクトでない、`version !== 1`、`maps` が配列でない | `corrupt` |
| `maps` の項目で、`id` が `MAP_ID_PATTERN` に合わない、または `name` が文字列でない | その項目だけを除外（本体は孤立した本体として残る） |
| `name` | `normalizeStoredMapName` で正規化し直す（制御文字を半角空白に、前後の空白を除き、空なら「無題のマップ」、50 コードポイントを超えれば先頭 50 コードポイントに切り詰める） |
| `createdAt`・`updatedAt` が `toISOString` の形式でない | 項目を捨てずに `1970-01-01T00:00:00.000Z`（`UNKNOWN_MAP_TIMESTAMP`）として扱う（表示は「更新: 不明」）。`updatedAt` は本体を次に保存したときに上書きされ、`createdAt` は補正後の値のまま残る |
| 同じ id が2回以上出る | 最初の項目だけを残す |
| 有効な項目が1件も残らない | `corrupt` |
| `currentMapId` が文字列でない、または `maps` に無い | 表示順の先頭（最後に更新したマップ）を現在のマップにする |
| `legacyCleanupPending` が真偽値でない | `false` として扱う |

- 正規化で値を直した場合は `repaired: true` を返します。起動時に直した内容はすぐには書き込まず、次にインデックスを書くときに反映します（読み取りの経路で保存データを変えないため）。

### 5.3 起動の分岐と移行

起動は通常の一覧修復より先に専用復元・枝移動の両ジャーナルを判定します（5.11・5.12 節）。その後の起動の処理は、`localStorage` から読み取った値（`readMapLibrarySnapshot` が返す、インデックスの生の文字列・旧キーの生の文字列・本体の id の一覧）を入力に「書き込む内容・開く状態・通知」を決める純関数 `planMapLibraryStartup(snapshot, deps)`（`domain/mapLibrary/mapLibraryStartup.ts`）と、その計画を書き込みとともに実行する `runMapLibraryStartup(storage, deps)`（`services/persistence/mapLibraryStartupRunner.ts`）に分かれます。

- 起動の処理は書き込みを伴い、書き込んだ結果が次の判定の入力を変えるため、何度実行しても同じ結果にはなりません。`useMapLibrary` は `startupRef` に最初の結果を入れ、StrictMode の2回目の effect では `localStorage` を読み書きせず、ref の結果をそのまま state に設定します。この effect は購読やタイマーを持たないため cleanup がありません。状態がすでに確定している（`libraryRef` が null でない）ときの再実行（開発時の Fast Refresh）では、起動時の結果で設定し直すと起動後の操作が巻き戻るため、何もしません。StrictMode の擬似的な再マウントでは layout effect が `libraryRef` をレンダー時の null に戻してから2回目が実行されるため、2回目は従来どおり ref の結果を設定します。
- 移行と旧キーの後始末は、同じ起動の計画に入りません。移行した起動では旧キーを残し、次の起動で消します。例外は、本体かインデックスの書き込みが容量不足で失敗したときのやり直し（「旧キーからの移行」の 4）で、このときだけ移行した起動のうちに旧キーを消します。

#### 起動の分岐とインデックス・通知

判定の順は表の上から下です。「書くインデックス」の `M` は `maps`、`P` は `legacyCleanupPending` です。保護モードの行ではインデックスを書きません。通知はすべてシェルの通知（`MapLibraryNoticeRegion`）に1回だけ出します。

| 分岐（`MapLibraryStartupPlan` の `kind`） | 書くインデックス | 保護モード | 開く内容 | 通知（種類） |
| :--- | :--- | :--- | :--- | :--- |
| `localStorage` を使えない（取得・`getItem`・旧キーの読み取り・キーの列挙のいずれかが例外。`protected`） | なし | はい | 空 | ブラウザの保存領域を使えないため、このマップは保存されません。必要な場合はJSONで書き出してください。（warning） |
| インデックスが正常、`P: false`（`open`） | 書かない | いいえ | 現在のマップ | なし |
| インデックスが正常、`P: true`（`cleanupLegacy`） | 旧キーの `removeItem` に成功したら `P: false` にして書く。失敗したら書かない | いいえ | 現在のマップ | なし |
| 初回起動。インデックスも旧キーも無い（`initialize`） | `M: [無題のマップ]`、`P: false` | いいえ | 空 | なし |
| 初回起動で、インデックスの書き込みに失敗 | なし | はい | 空 | ブラウザに保存できないため、このマップは保存されません。必要な場合はJSONで書き出してください。（error） |
| 旧キーの移行に成功（`migrate`） | `M: [無題のマップ]`、`P: true` | いいえ | 旧キーの内容 | なし |
| 旧キーの移行で、本体かインデックスが容量不足で書けず、旧キーを消したやり直しで成功（`migrate`） | `M: [無題のマップ]`、`P: false` | いいえ | 旧キーの内容 | なし |
| 旧キーの移行で、本体またはインデックスの書き込みに失敗 | なし（書いた本体は戻す。やり直した場合は旧キーを書き戻す） | はい | 旧キーの内容 | 以前の保存データを新しい形式へ移行できませんでした。この画面での変更は保存されません。必要な場合はJSONで書き出してください。（error） |
| 旧キーの移行のやり直しで失敗し、旧キーの書き戻しにも失敗 | なし | はい | 旧キーの内容 | 以前の保存データを新しい形式へ移行できず、ブラウザにも残せませんでした。この画面での変更は保存されません。ページを閉じる前に、JSONで書き出してください。（error） |
| 旧キーが壊れている（`initialize`） | `M: [無題のマップ]`、`P: false` | いいえ | 空 | 以前の保存データを読み込めなかったため、空のマップで開始します。以前の保存データは消さずに残しています。（warning） |
| 旧キーが壊れていて、インデックスの書き込みに失敗 | なし | はい | 空 | 以前の保存データを読み込めず、ブラウザにも保存できないため、このマップは保存されません。以前の保存データは消さずに残しています。（error） |
| インデックスが壊れていて、本体が1件以上（`rebuild`） | `M: [復元したマップ 1…N]`、`P: false` | いいえ | 表示順の先頭 | マップの一覧を読み取れなかったため、保存済みのマップから一覧を作り直しました。マップ名は「復元したマップ」になっています。（warning） |
| インデックスが壊れていて、本体が0件（旧キーの有無・状態は問わず、旧キーには触れない。`rebuild`） | `M: [無題のマップ]`、`P: false` | いいえ | 空 | マップの一覧を読み取れなかったため、空のマップで開始します。（warning） |
| インデックスが壊れていて、退避キーかインデックスの書き込みに失敗 | なし（壊れたインデックスは残す） | はい | 空 | マップの一覧を読み取れませんでした。保存データを守るため、この画面での変更は保存されません。（error） |

- 「空」は、本体の無いマップとして開くことを表します。新しい「無題のマップ」の id を決められなかった場合も、その分岐の失敗と同じ保護モードと通知になります。
- 「現在のマップ」の本体の中身は、起動の判定では読みません。エディタの復元（5.6 節）が読みます。

#### 旧キーからの移行

1. 旧キーの文字列を `parseMapDocumentJsonWithVersion` でデコードします。
2. デコードに成功した場合は、新しい id を作り、本体キーへ `serializeMapDocument(document)`（Version 3。Version 1・2 も Version 3 へ正規化する）を書きます。ノードの id・座標・イラストなどの中身は、デコード結果をそのまま引き継ぎます。続けてインデックス `{ version: 1, currentMapId: id, maps: [{ id, name: "無題のマップ", createdAt: now, updatedAt: now }], legacyCleanupPending: true }` を書きます（`writeMigratedMap`）。
3. 本体の書き込みが容量不足以外で失敗したら、何も書かずに保護モードで旧キーの内容を開きます。インデックスの書き込みに失敗したら、書いた本体を `removeItem` で消して戻し、容量不足以外の失敗か、本体を戻せなかった場合は、同じく保護モードで開きます。戻す操作の成否は結果（`MigrationWriteResult` の `rollback: "removed" | "failed"`）に含め、戻せなかった本体は孤立した本体として残ります。どちらの場合も旧キーは変えないため、次の起動で再び移行を試します。
4. 本体の書き込みが容量不足（`DOMException` の `name` が `QuotaExceededError` か `NS_ERROR_DOM_QUOTA_REACHED`、または `code` が 22 か 1014）で失敗したとき、または本体は書けたがインデックスの書き込みが容量不足で失敗し、書いた本体を消せたときだけ、「旧キーを1回分残す」方針の例外として、メモリ上の旧キーの元の文字列を控えたまま、「旧キーを消す → 本体を書く → インデックス（`legacyCleanupPending: false`）を書く」の順でやり直します。旧キーが容量の約半分を超えていると、旧キーと本体（とインデックス）を同時に置けないためです。
   - やり直しで成功したら、通常のモードで開きます（`{ ok: true, legacy: "removed" }`）。旧キーはもう無いため、インデックスは `P: false` です。旧キーを残して成功した通常の移行は `{ ok: true, legacy: "kept" }` で、`P: true` です。
   - 旧キーを消せなかったら、何も書かずに保護モードで開きます（`legacy: "kept"`）。
   - 本体の書き込みに失敗したら、旧キーを元の文字列で書き戻します。インデックスの書き込みに失敗したら、書いた本体を `removeItem` で消してから（書き戻しに要る容量を空けるため）旧キーを書き戻します。どちらも保護モードで、通知は 3 と同じです（`legacy: "restored"`）。本体を消す操作の成否は `bodyRollback: "notNeeded" | "removed" | "failed"` で返します。
   - 書き戻しにも失敗したら（`legacy: "lost"`）、旧キーはブラウザに残りません。旧キーの元の文字列は保護モードのセッション（`initialJson`）で画面に開いたままなので、通知で JSON での書き出しを案内します。この状態で再読み込みすると、旧キーもインデックスも無い初回起動として空のマップで始まります（本体を消せなかった場合は孤立した本体として残ります）。
   - 書き戻しが成功した場合、次の起動でも同じ容量なら同じ結果になります。不要なデータを消して容量を空けるまでは保護モードが続きます。
5. デコードに失敗した場合は、旧キーを消さず、変更もしません。初回起動と同じく空の「無題のマップ」でインデックスを作ります（`legacyCleanupPending: false`）。
6. 移行に成功したときは通知を出しません。一覧には「無題のマップ」として表示されます。

#### 旧キーの後始末

- インデックスがあれば、旧キーの有無にかかわらず移行は行いません。
- `legacyCleanupPending: true` のときだけ、旧キーを `removeItem` します（`removeLegacyMap`）。成功したら `legacyCleanupPending: false` にしてインデックスを書きます。旧キーの削除に失敗したら、`true` のまま次の起動で再試行します。インデックスの書き込みに失敗しても、次の起動で旧キーの削除（既に無いキーの削除）を再試行するだけです。通知は出しません。
- 移行が成功した起動のうちに旧キーを消さないのは、移行の直後に問題が見つかったときに、開発者ツールで旧キーから戻せる余地を1回分残すためです。容量は2重になりますが、次の起動で解消します。ただし、2重にすると本体を書けない（旧キーが容量の約半分を超える）場合は、移行の 4 のやり直しで旧キーを先に消すため、この余地は残りません。

#### インデックスの破損

1. 壊れたインデックスの生の文字列を `draw-my-map.maps.v1.corrupt-backup` へ書きます（既にある場合は上書き）。
2. `key(i)` で列挙したキーのうち、`draw-my-map.maps.v1.doc.` で始まり、残りが id の形式に合うものを集めます。id の昇順に並べ、名前を「復元したマップ 1」「復元したマップ 2」…、日時を `now` にした項目を作ります。本体の中身はここでは読みません（開くときにデコードします）。
3. 本体が1件以上あれば、それらで新しいインデックス（`legacyCleanupPending: false`）を作ります。本体が無ければ、空の「無題のマップ」1件のインデックスを作ります。どちらの場合も、旧キーには触れず、移行もやり直しません。
4. 新しいインデックスを書きます。
5. 1 または 4 の書き込みに失敗したら、保護モードで開きます。1 が失敗した場合はインデックスを書かないため、壊れたインデックスは元の文字列のまま残ります。

#### 保護モード

- `localStorage` へ書き込めないとき、または書き込むと保存済みのデータを壊すおそれがあるときのモードです。`useMapLibrary` の状態 `storageMode: "persistent" | "protected"` で表します。
- 保護モードでは、`createProtectedStorageSession(mapId, initialJson)`（`services/persistence/protectedStorageSession.ts`）で作ったセッションをエディタへ渡します。通常の保存領域利用不能時の `mapId` は `generateMapId()` によるメモリ上だけの id です。枝移動で保護へ移る場合は現在または移動元の id を使います。一括復元の実行中に復旧不能となった場合は現在の id と書込直前の有効な document JSON を使い、一括復元ジャーナルによる保護起動では、有効な保存中一覧（無ければ有効な一括復元ジャーナルの操作前一覧）の現在 id とその本体の有効な V1/V2/V3 原文を使います。選んだ本体が不正・欠損・読取不能なら `initialJson` は `null` とし、別マップでは代用しません。枝移動ジャーナル単独の保護起動では、読める記録の `sourceBefore` を使い、記録が壊れている場合は `initialJson: null` と固定 id `branch-move-recovery` を使います（5.11 節）。`readBody` は `{ ok: true, value: initialJson }`、`writeBody` は常に `{ status: "inactive" }` です。`registerFlush` と `registerBackupSnapshot` は何もしない解除関数を返し、`readBackupSnapshot` は `null` です。
- 自動保存と flush は何も書かず、通知も出しません。ヘッダーの「マップ一覧」「新しいマップ」は無効です。JSON の読み込み・書き出しと画像の書き出しは使えます。
- 起動の分岐のほかに、枝の移動または一括追加復元のジャーナルが壊れている・原本を復元できないときも保護モードになります（5.11・5.12 節）。

### 5.4 書き込み順序と途中失敗の扱い

- 1つの操作で書き換えるキーは、できるだけインデックス1つにします。新規作成・名前変更・切り替えはインデックスだけを書きます。
- 本体とインデックスの両方に関わる操作は、読み込み時に無害な中間状態（孤立した本体、または本体の無い項目）を経由する順序にします。
- 書き込みはすべて `mapLibraryStorage.ts` の関数を通し、`StorageWriteResult`（`{ ok: true } | { ok: false; error: string }`）を返します。例外は外へ投げません。
- インデックスの書き込みが成功してから React の状態（インデックス、現在の id、セッション番号）を更新します。失敗したら状態を変えません。同じイベントの中の続けての更新は、最新のインデックスを持つ ref を基準に順に計算します。

| 操作 | 順序 | 途中で失敗したとき |
| :--- | :--- | :--- |
| 新規作成（`createMap`） | flush → インデックス（項目の追加・現在の id の変更） | flush の失敗: 中止（何も変わらない）。インデックスの失敗: 中止（本体は書いていないので戻す物は無い） |
| 切り替え（`switchMap`） | flush → インデックス（現在の id の変更） | flush の失敗: 中止。インデックスの失敗: 中止（flush で書いた本体は、そのマップの最新の内容なので戻さない） |
| 名前変更（`renameMap`） | インデックス（名前の変更） | 失敗: 名前は変わらない |
| 開いていない別のマップの削除（`deleteMap`） | 期限切れゴミ箱清掃 → ゴミ箱本体（`hasBody: true` のみ）→ ゴミ箱インデックス → アクティブインデックス（`writeMapIndexWithQuota`）→ 旧アクティブ本体の削除 → 現在のマップの flush（再試行） | ゴミ箱書込の失敗: ゴミ箱本体を戻して中止（容量不足時は `canPermanentDelete: true`）。アクティブインデックスの失敗: ゴミ箱本体を先に消して容量を確保し、ゴミ箱インデックスを元の文字列へ戻す逆順ロールバック（容量不足時は `canPermanentDelete: true`。ロールバックにも失敗したら `trashMoveRollbackFailedNotice`）。旧本体の削除の失敗: 孤立した本体として残し、warning。flush の失敗: 自動保存の失敗と同じ文言の error |
| 開いているマップの削除（ほかにマップがある） | 期限切れゴミ箱清掃 → ゴミ箱本体（編集済みスナップショット含む、`hasBody: false` 除く）→ ゴミ箱インデックス → アクティブインデックス（項目の削除・現在の id を次のマップへ）→ セッション番号を進める → 旧アクティブ本体の削除 → 再マウント | ゴミ箱／アクティブインデックスの失敗: 同上のロールバックまたは中止（開いたまま、保存待ちも残る）。旧本体の削除の失敗: 孤立した本体として残し、warning |
| 最後の1つの削除 | 先に新しい id を採番 → 期限切れゴミ箱清掃 → ゴミ箱本体・ゴミ箱インデックス → アクティブインデックス（項目を新しい「無題のマップ」に置き換え、現在の id も新しい id へ）→ セッション番号を進める → 旧アクティブ本体の削除 → 再マウント | 同上 |
| フォールバック完全削除（`permanentlyDeleteMap`） | ゴミ箱キーには触れず、アクティブインデックスを更新 → （開いているマップならセッション番号を進める）→ 旧アクティブ本体の削除 → （開いていないマップなら flush 再試行） | アクティブインデックスの失敗: 中止。旧本体の削除の失敗: 孤立した本体として残し、warning |
| 自動保存・flush（`writeBody`） | 本体 → インデックス（更新日時） | 本体の失敗: 保存の失敗として通知。インデックスの失敗: 保存は成功として扱い、通知しない（本体が正本。次の保存で更新日時を書き直す） |
| 移行（`writeMigratedMap`） | 本体 → インデックス。本体かインデックスが容量不足のときだけ、（書いた本体の削除 →）旧キーの削除 → 本体 → インデックス（`P: false`）でやり直す | インデックスの失敗: 本体を `removeItem` で戻す（戻す操作の失敗も結果に含める）。やり直しの本体・インデックスの失敗: 本体を `removeItem` で消してから旧キーを元の文字列で書き戻す（書き戻しの失敗は `legacy: "lost"` として結果に含める） |
| インデックスの作り直し | 退避キー → インデックス | 退避の失敗: インデックスを書かずに保護モード |

- 開いているマップを削除するときは、本体を消す前にセッション番号を進めます。まだアンマウントされていない旧エディタの保存（タイマーや flush）がセッションの照合で拒否され、消した本体が書き戻されません。

### 5.5 自動保存ライフサイクル（`useMapStorageAutoSave`）と flush

`client/src/hooks/useMapStorageAutoSave.ts` が React コンポーネント側で自動保存を担当します。保存先は `localStorage` を直接持たず、シェルから渡される `MapStorageSession` の `writeBody` を呼びます。

#### `MapStorageSession` (`client/src/types/mapStorageSession.ts`)

```typescript
export type MapBodyWriteResult =
  | { status: "saved" }
  | { status: "failed"; error: string }
  | { status: "inactive" }; // セッションが古い、または保護モード。書き込まない

export type MapFlushResult =
  | { status: "saved" }
  | { status: "unchanged" } // 保存待ちが無い、または復元前
  | { status: "failed"; error: string };

export type MapBackupSnapshot = {
  json: string; // 現在の editor の最新 V3 document JSON
  hydrated: boolean;
  restoreOrigin: MapRestoreOrigin | null;
  hasSavedBodyThisMount: boolean; // 同じ mount で writeBody が saved を返した実績
};

export type MapStorageSession = {
  mapId: string;
  readBody: () => MapDocumentResult<string | null>; // 本体の読み込み（復元に使う）
  writeBody: (json: string) => MapBodyWriteResult;  // 本体の書き込み＋更新日時の更新
  registerFlush: (flush: () => MapFlushResult) => () => void;
  registerBackupSnapshot: (snapshot: () => MapBackupSnapshot) => () => void;
  readBackupSnapshot: () => MapBackupSnapshot | null;
};
```

- `useMapLibrary` は、現在のマップが変わるたびにセッション番号を進め、新しいセッションを作ります。`writeBody` は作られたときの `mapId` とセッション番号を閉じ込め、呼ばれたときに、セッション番号がシェルの現在の番号と一致し、`mapId` がインデックスにあるときだけ書きます。そうでなければ `{ status: "inactive" }` を返し、何も書かず、通知もしません。照合はマップ id ではなくセッション番号で行うため、A → B → A と切り替えたときに、最初の A のエディタの書き込みは `inactive` になります。
- `registerFlush` も、古いセッションからの登録を受け付けません（現在の登録を上書きしない）。
- `registerBackupSnapshot` と `readBackupSnapshot` は必須です。`useMapPersistence` は layout effect で最新 document と保存実績の getter を登録します。古いセッションと保護セッションの `readBackupSnapshot()` は `null` です。初回復元が `failed` の場合は、同じ mount の `writeBody: saved` 実績が出るまで一括操作を拒否します。`saveStatus`、`flush: unchanged`、仮の baseline は証拠にしません。実績があれば、保存待ち・保存失敗の状態でも最新 snapshot を使います。

```mermaid
sequenceDiagram
    participant User as ユーザー / 操作
    participant State as React State (nodes / layout)
    participant Hook as useMapStorageAutoSave
    participant Session as MapStorageSession (useMapLibrary)
    participant Storage as localStorage

    User->>State: ノード追加 / 移動 / 編集
    State->>Hook: contentRevision 更新
    Note over Hook: ドラッグの preview では文書 JSON を作らない
    Hook->>Hook: 最後に保存した content revision と比較
    alt revision が同じで強制要求も無い
        Hook-->>Hook: スキップ
    else 変更あり
        Hook->>Hook: 300ms デバウンスタイマー起動
        Note over Hook: タイマー中に新たな操作があれば再スケジュール
        Hook->>Hook: 発火時に getDocumentSnapshot() で JSON を 1 回作る
        Hook->>Session: writeBody(json)
        alt セッションが古い・保護モード
            Session-->>Hook: { status: "inactive" }（通知しない）
        else 本体の書き込み成功
            Session->>Storage: setItem(mapBodyKey(id), snapshot)
            Session->>Storage: setItem("draw-my-map.maps.v1", 更新日時を変えたインデックス)
            Session-->>Hook: { status: "saved" }
            Hook->>Hook: 保存した content revision を更新
        else QuotaExceededError 発生
            Session-->>Hook: { status: "failed" }
            Hook->>User: publishNotice({ kind: "error", message: AUTO_SAVE_FAILURE_MESSAGE })
        end
    end
```

1. **300ms デバウンス**:
   ドラッグ移動やキー入力による頻繁な状態変更時、ブラウザの I/O 負荷を軽減するため 300 ミリ秒のデバウンスを適用します。
2. **content revision の比較**:
   直近に保存した content revision を保持し、いまの `contentRevision` が同じで強制保存の印も無いときは書き込みません。文書 JSON は編集のたびには作らず、書き込むとき（またはバックアップなど要求されたとき）に `getDocumentSnapshot()` で 1 回だけ作ります。`requestSnapshotSave` の文字列は、印が残っているときだけ書きます。要求世代を見ると印が付き、文字列は残ります。印が付いたあと別の世代を見ると印を捨てます。印が付く前に、要求世代を見ないまま世代が 1 だけ進んだときは、印をその世代へ付け替えて文字列を残します。それより大きい飛びでは印を捨てます。印を捨てたあとは `getDocumentSnapshot()` のライブだけを書き、確定するのはそのライブを書いた世代です。
3. **強制保存トリガー (`requestSnapshotSave`)**:
   重要な状態変更や明示的な保存要求時には、比較をバイパスして強制保存を実行するトリガーが用意されています。
4. **失敗時**: `AUTO_SAVE_FAILURE_MESSAGE`（`domain/mapLibrary/mapLibraryMessages.ts`）の「ブラウザへ自動保存できませんでした。不要なマップを削除するか、JSONで書き出してください。」を通知し、次の変更で再試行します。
5. **アンマウント**: 保存待ちのタイマーを破棄するだけで、書き込みません。再マウントを伴う操作（切り替え・新規作成）は、シェルが事前に flush します。

#### 保存状態の導出（Phase 16・候補006・候補008）

`MapSaveStatus` は `checking | saved | beforeSave | restoreFailed | pending | failed | protected | conflict | externallyDeleted` の9状態です。表示文言は順に「保存状態を確認中」「保存済み」「保存前」「復元できませんでした」「保存待ち」「保存失敗」「ブラウザへ保存できません」「競合が発生しました」「削除されました」です。`MapStorageSession` や V3 JSON に保存するフィールドではなく、現在のエディタのメモリ上で導出します。

複数タブの競合状態 `conflictState` が `"conflict"` のときは `"conflict"`、`"externallyDeleted"` のときは `"externallyDeleted"` を最優先で判定します。

`useMapStorageRestoration` は本体の初回読込結果を `restored`（有効な本体）、`empty`（本体なし）、`failed`（読み取り・解析失敗）で伝えます。保存状態と未保存は全文の文字列比較ではなく `contentRevision` で見ます。V2/V3 の復元では、置換後の `contentRevision` を確認済みに揃え、内容が同じなら再書き込みしません。V1 は正規化後の文字列がディスクと違うため、復元直後は確認済みに揃えず、自動保存の 1 回のシリアライズで V3 を書きます。毎編集の dirty 比較では書き戻しを駆動しません。`writeBody` の楽観ロック（書いた文字列と storage の照合）は書き込み時のまま残します。本体なしと復元失敗の仮の初期 content revision を、書き込み成功の証拠にはしません。

`conflictState` の優先判定の後、`storageMode="protected"` を最優先し、復元前は `checking`、明示的な強制保存要求がない確認済み基準への一致は `saved` と判定します。その後、直近の書き込み失敗を `failed` として優先し、仮の初期基準と同じなら `beforeSave` / `restoreFailed`、差分や強制要求があれば `pending` です。同じ snapshot を要求しても `saved` が返るまで `pending` です。書き込み失敗後は新しい編集や仮の基準への復帰では `failed` を維持し、確認済み基準への復帰または次の `saved` で解除します。確認済み基準へ内容変更で戻った際、別 snapshot 向けの古い強制要求は失効させます。仮の基準では失効させず、現在 snapshot 自体への強制要求は実際の `saved` まで維持します。古い強制要求は後続の成功でも消しますが、書き込み中に届いた新しい要求は残します。

`writeBody` の `saved` だけが確認済み基準を進めます。これはマップ本体の成功であり、一覧インデックスの更新が失敗しても成立します。通常タイマーと同期 flush の成功は同じ結果処理を通り、保存失敗通知だけを消します。`writeBody` が `conflict` を返した場合は基準を進めず、自動保存タイマーを停止して競合通知を発火します。`failed` は基準を進めず、失敗だけを理由にタイマーを張り直しません。`inactive` と flush の `unchanged` は成功の証拠ではありません。`inactive` は旧セッションと保護モードの双方で起こり得るため、表示上の保護モードはシェルの `storageMode` から判定します。A→B→A の再マウントでも旧エディタの結果を引き継ぎません。

#### flush（`flushPendingSave(): MapFlushResult`）

- 復元が終わる前は `unchanged` を返し、何も書きません（空のマップの内容で、まだ読み込んでいない本体を上書きしないため）。
- 競合検知中（`conflictState === "conflict"` または `"externallyDeleted"`）は書き込まず即座に `{ status: "conflict" }` を返します。
- 保存待ちのタイマーを取り消し、いまの `contentRevision` が最後に保存した世代と異なるか、強制保存の印が残っている場合だけ、`writeBody` を同期で呼びます。書く JSON は、印が残っているときはその要求文字列、捨てたあとや印が無いときは `getDocumentSnapshot()` のライブです。`saved` なら最後に保存した内容を更新し、`clearSaveFailureNotice()` を呼んで `saved` を返します。`writeBody` が `conflict` を返したときは `{ status: "conflict" }` を返します。`failed` なら、エディタの操作通知バーに自動保存の失敗と同じ通知（`autoSaveFailedNotice()`、`publishNotice` は ref から呼ぶ）を出して `failed` を返します。`inactive` なら `unchanged` を返します。操作ごとの失敗の通知（ダイアログ内）は、呼び出し元が出します。ダイアログ内の通知は閉じると消えるため、エディタにも出して、未保存であることを画面に残します（ダイアログを開いている間はエディタが `inert` なので、読み上げは重なりません）。
- `useMapPersistence` は `useLayoutEffect` で `storageSession.registerFlush(autoSave.flushPendingSave)` を呼び、cleanup で登録を外します。`useMapLibrary` は「登録したセッション番号」と組で持ち、現在のセッション番号の登録だけを呼びます。登録が無ければ `unchanged` として扱います。
- `clearSaveFailureNotice` は `useMapPersistence` が渡す関数で、関数形式の state 更新で「現在の通知が自動保存の失敗の通知（`kind: "error"` で文言が `AUTO_SAVE_FAILURE_MESSAGE`）なら `null` にする」だけを行います。JSON の読み込みの結果など、ほかの通知は消しません。

| 操作 | flush の扱い |
| :--- | :--- |
| 切り替え・新規作成 | 事前に flush し、`failed` なら操作を中止してダイアログ内に error を通知する。エディタの操作通知バーにも自動保存の失敗の通知が出る。ダイアログは開いたまま |
| 開いているマップの削除 | flush しない。保存待ちは削除するマップの内容なので捨てる |
| 開いていない別のマップの削除 | 削除の前には flush せず、削除の後に再試行する。`failed` ならダイアログ内に自動保存の失敗と同じ文言を出す（エディタの操作通知バーにも同じ通知が出る）。`saved` ならエディタの自動保存の失敗の通知を消す |
| 名前変更 | flush しない |

### 5.6 初期ロード・復元ライフサイクル（`useMapStorageRestoration`）

`client/src/hooks/useMapStorageRestoration.ts` が、エディタ（`MapEditor`）のマウント時の復元処理を制御します。マップを切り替えるとエディタが再マウントされるため、マップを開くたびに1回ずつ実行されます。

1. **マウント時実行**:
   `hydrated` が `false` の初回マウント時（`restoredRef.current === false`）に `storageSession.readBody()` を呼び出します（通常は `readMapBody` が本体キーを読み、保護モードではメモリ上の文字列を返します）。
2. **本体が無い場合**:
   `readBody` が `{ ok: true, value: null }` を返したときは、通知を出さずに空のマップのまま `hydrated` にします（新規作成の直後など）。
3. **データ存在時とバージョン別の確認済みの揃え方**:
   - `parseMapDocumentJsonWithVersion(stored.value)` を実行します。
   - パース成功時: `replaceMap({ layoutMode: document.layoutMode, nodes: document.nodes })` を呼び出して React 状態を復元します。
   - **初期の content revision (`initialPersistedContentRevision`) と確認済みへの揃え方**:
     - パース成功後の `replaceMap` のあとの `contentRevision` を `initialPersistedContentRevision` にします。復元のたびに全文 JSON は作りません。
     - **`sourceVersion === 1` の場合**: 正規化後の文字列がディスク上の V1 と違うため、**復元直後は確認済み（`confirmedContentRevision`）に揃えません**。`useMapStorageAutoSave` が **300ms 後に 1 回だけ** `getDocumentSnapshot()` で V3 を作り、本体へ書き戻します。毎編集の dirty 比較では書き戻しを駆動しません。
     - **`sourceVersion === 2` または `3` の場合**: 置換後の内容がディスクと同じなら、`contentRevision` を確認済みに揃えて **起動直後の再書き込みはしません**。ラベル高さの増高などでメモリ上の内容がディスクと違うときは確認済みに揃えず、自動保存の 1 回のシリアライズで書き戻します。
4. **データ破損・復元失敗時**:
   - 不正な JSON やスキーマ不整合、`readBody` の失敗が発生した場合、ユーザーに次の警告通知を表示し、その時点の `contentRevision` を仮の初期基準にしてデフォルトの空マップで安全に起動します。本体は、利用者が編集するまで上書きしません（flush も、変更が無ければ書きません）。確認済みには揃えません。
     - メッセージ: `"保存データを復元できませんでした。空のマップで開始します。"`（`RESTORE_WARNING`）
     - 種別: `warning`

### 5.7 ストレージ容量ハンドリングと防御機構

#### 1. 容量制約の課題
ブラウザの `localStorage` にはオリジンごとに **約 5MB** の容量制限（Quota）が存在し、Phase 12 からはこの容量をすべてのマップ（インデックスと各本体）で共有します。マップの数が増えるほど、またマップにイラスト（Base64 Data URL）が多いほど、どのマップの保存も失敗しやすくなります。旧キーから移行した起動の間は、旧キーと移行後の本体で容量が2重になります（次の起動で旧キーを消します）。旧キーが容量の約半分を超えていて2重にできない場合は、旧キーを先に消してから本体を書き直します（5.3 節「旧キーからの移行」の 4）。Phase 9 の枝の複製では、画像データはメモリ上で共有されますが、保存と JSON 書き出しではノードごとに書き出されるため、イラスト付きの枝を複製すると保存サイズが画像の数だけ増えます。クリップボードから貼り付けた画像も、ノードごとに新しく保存されるため同様に増え、別タブから何度も貼り付けると約 5MB に近づきます。

#### 2. 本システムの多層防御対策

| 対策レベル | 実装仕様 | 効果 |
| :--- | :--- | :--- |
| **サムネイル縮小** | 128x128 px, JPEG 品質 0.85 (`ILLUSTRATION_THUMBNAIL_SIZE`, `ILLUSTRATION_THUMBNAIL_QUALITY`) | 1枚あたり約 10〜30KB 程度に抑制（未加工画像の 1/50 以下）。 |
| **Data URL 文字長制限** | 100,000 文字以下 (`MAX_ILLUSTRATION_DATA_URL_LENGTH`) | 異常に大きな画像の混入をデコード・保存前にブロック。 |
| **画像寸法制限** | 512x512 px 以下 (`MAX_ILLUSTRATION_IMAGE_DIMENSION`) | 改ざんデータによるデコード時 OOM を防御。 |
| **エラー検知** | `setItem` の例外（`QuotaExceededError` 等）を `mapLibraryStorage.ts` で捕捉し、`StorageWriteResult` で返す | アプリケーションがクラッシュせず安全にフォールバック。 |
| **ユーザー警告** | 操作通知バーの通知 (`kind: "error"`) | `"ブラウザへ自動保存できませんでした。不要なマップを削除するか、JSONで書き出してください。"` を表示。 |
| **切り替えの中止** | 切り替え・新規作成の前の flush が失敗したら中止 | 保存できていないマップの変更を、切り替えで失わない。 |
| **容量の回復** | 開いていない別のマップを削除した後に flush を再試行 | 不要なマップを消して空いた容量へ、保存待ちの変更を書き込む。 |
| **回避策の提供** | JSON エクスポート機能 | 容量制限のないローカルストレージ（ファイル）への退避を推奨。 |

### 5.8 JSON ファイル エクスポート／インポート仕様

この節はヘッダーから開いている**1マップ**を扱う JSON です。マップ一覧の一括バックアップ・追加復元は 5.12 節の別形式です。個別 JSON の読み込みは現在のマップを置換しますが、追加復元は置換しません。

#### エクスポート（ダウンロード）仕様 (`mapJsonDownload.ts`, `useMapJsonExport.ts`)
- **トリガー**: アプリケーションヘッダーの「**JSON書き出し**」ボタン。書き出し対象が `全件` なら全ノード、`選択` なら部分木だけを書き出します（`表示中` では無効。[features.md の 6.2 節](./features.md#62-json-インポート--エクスポート)）。
- **ファイル名命名規則**（`createMapJsonFileName(mapName, now)` → `createMapFileName`。`domain/mapLibrary/mapFileName.ts`）:
  ```text
  <安全なマップ名>-YYYYMMDD-HHmmss.json
  ```
  *(例: マップ名「無題のマップ」で 2026年10月10日 01時30分15秒の場合 `無題のマップ-20261010-013015.json`)*
  - 安全なマップ名は `toSafeFileNameBase(name)` で作ります（`\ / : * ? " < > |` と制御文字を `_` に、連続する空白を1つに、前後の空白・先頭の `.` と空白・末尾の `.` と空白を除き、Windows の予約名には先頭に `_` を付け、空なら `draw-my-map`）。PNG・SVG のファイル名（`createMapImageFileName(extension, mapName, now?)`）も同じ関数を使います。
  - `useMapPersistence` → `useMapFilePersistence` → `useMapJsonExport` → `downloadJson(json, mapName)` と、エディタの props の `mapName` を渡します。書き出しの時点の名前を使います。
- **形式**: MIME タイプ `application/json` の UTF-8 テキスト（Version 3 形式）。マップ名は JSON に含めません。

#### インポート（ファイル読込）仕様 (`mapJsonFileReader.ts`, `useMapJsonImport.ts`)
- **トリガー**: アプリケーションヘッダーの「**JSON読み込み**」ボタン。
- **処理**:
  - `file.text()` によりファイル内容を取得（連続してファイルが選択された場合は `latestImportRevisionRef` により最新のリクエストのみを有効化）。
  - `parseMapDocumentJson` パイプラインにより、Version 1, 2, 3 の自動識別・マイグレーション・バリデーションを実行。
  - バリデーションエラー時は `${error}現在のマップは変更されていません。` をエラー通知として表示し、現在のマップ状態を維持。
  - 成功時は `requestSnapshotSave(importedSnapshot)` で強制保存を予約したうえで新しいマップデータでキャンバスを置き換え（`replaceMap`）、300ms デバウンス後に開いているマップの本体へ自動保存。新しいマップは作らず、インデックスのマップ名も変えません（更新日時だけが保存の成功で変わります）。
  - `useMapJsonImport` はアンマウントの印（`mountedRef`。effect で `true`、cleanup で `false`）を持ち、`await` の後で印を確かめます。ファイルの読み取り中にマップを切り替えた場合は、`replaceMap`・`requestSnapshotSave`・通知を呼びません。`useMapPngExport` も同じ印で、ラスタライズ中に切り替えた場合のダウンロードと通知を止めます。

#### 永続化・JSON 入出力の操作通知メッセージ (`OperationNotice`) 一覧

永続化および JSON ファイル入出力パイプラインで発行される `OperationNotice` の全定数文言一覧です。

| 操作・発生箇所 | 種別 (`kind`) | 通知メッセージ (`message`) | 発生条件・備考 |
| :--- | :---: | :--- | :--- |
| **初期復元失敗**<br/>(`useMapStorageRestoration.ts`) | `warning` | `保存データを復元できませんでした。空のマップで開始します。` | `readBody`（`readMapBody`）の失敗、または保存 JSON のデコード・検証エラー時 |
| **自動保存失敗**<br/>(`useMapStorageAutoSave.ts`, `mapLibraryMessages.ts`) | `error` | `ブラウザへ自動保存できませんでした。不要なマップを削除するか、JSONで書き出してください。` | `writeBody` が `failed` を返した時（本体の `setItem` の例外。`QuotaExceededError` 等）。文言は定数 `AUTO_SAVE_FAILURE_MESSAGE` |
| **JSON 書き出し成功**<br/>(`useMapJsonExport.ts`) | `status` | `JSONファイルを書き出しました。` | クリック時点の `getDocumentSnapshot()` を `downloadJson` した正常完了時 |
| **JSON 書き出し失敗**<br/>(`useMapJsonExport.ts`) | `error` | `JSONファイルを書き出せませんでした。` | `downloadJson` 実行中に例外が送出された場合 |
| **JSON 読み込み成功**<br/>(`useMapJsonImport.ts`) | `status` | `マップを読み込みました。` | JSON ファイルのパース・検証・マップ置換が正常完了した時 |
| **JSON ファイル読取失敗**<br/>(`useMapJsonImport.ts`, `mapJsonFileReader.ts`) | `error` | `JSONファイルを読み取れませんでした。現在のマップは変更されていません。` | `file.text()` の失敗または `readFile` が例外を送出した場合 |
| **JSON 検証エラー**<br/>(`useMapJsonImport.ts`) | `error` | `${parsed.error}現在のマップは変更されていません。` | 4.6節の各バリデーションエラー文言の末尾に `現在のマップは変更されていません。`（`IMPORT_PRESERVED_MESSAGE`）を連結して通知 |

*(※ なお、`readMapBody` 内部では `getItem` 例外時に `error: "ブラウザの保存データを読み取れませんでした。"` を返しますが、呼び出し元の `useMapStorageRestoration` では上記の `RESTORE_WARNING` に統一してユーザーへ通知します。)*

### 5.9 マップの一覧の操作通知メッセージ (`OperationNotice`) 一覧

マップの作成・切り替え・名前変更・削除の結果の文言は `client/src/domain/mapLibrary/mapLibraryMessages.ts`、名前の長さのエラーは `mapName.ts` の `validateMapNameInput`、起動時の通知は `mapLibraryStartup.ts` にあります（起動時の通知は 5.3 節の表）。通知を出す場所は次の2つに分かれます。

- **ダイアログ内の通知**: ダイアログを開いたまま終わる操作の結果（名前変更の成功、開いていないマップの削除の結果、各操作の失敗、削除の後の保存の再試行の失敗）。ダイアログの中に常設した `role="status"` と `role="alert"` の領域に出し、ダイアログを閉じると消します。`status` 以外は `role="alert"` に出し、本体の削除の失敗と保存の再試行の失敗が重なったときは、半角空白でつないで1つにします。
- **シェルの通知** (`MapLibraryNoticeRegion.tsx`): ダイアログを閉じて終わる操作の結果（作成・切り替え・開いているマップの削除）、枝の別マップへの移動の成功と保護モードへの移行（文言は features.md の 17.3・17.4 節）、起動時の通知。エディタ（`MapEditor`）の外にあり、再マウントでは消えず、次のシェルの通知で置き換わります。

| 場面 | 関数 | 種別 (`kind`) | 通知メッセージ (`message`) | 出す場所 |
| :--- | :--- | :---: | :--- | :--- |
| 新規作成の成功 | `mapCreatedNotice` | `status` | `マップ「<名前>」を作成しました。` | シェル |
| 切り替えの成功 | `mapSwitchedNotice` | `status` | `マップ「<名前>」を開きました。` | シェル |
| 名前変更の成功 | `mapRenamedNotice` | `status` | `マップの名前を「<名前>」に変更しました。` | ダイアログ |
| 開いていないマップの削除（ゴミ箱移動）の成功 | `mapDeletedNotice` | `status` | `マップ「<名前>」をゴミ箱に移動しました。` | ダイアログ |
| 開いているマップの削除（ゴミ箱移動）の成功 | `currentMapDeletedNotice` | `status` | `マップ「<名前>」をゴミ箱に移動し、「<次の名前>」を開きました。` | シェル |
| 最後のマップの削除（ゴミ箱移動）の成功 | `lastMapDeletedNotice` | `status` | `マップ「<名前>」をゴミ箱に移動し、新しい「無題のマップ」を作成しました。` | シェル |
| 切り替えの前の flush の失敗 | `switchFlushFailedNotice` | `error` | `現在のマップを保存できなかったため、マップを切り替えませんでした。不要なマップを削除するか、JSONで書き出してください。` | ダイアログ（エディタの操作通知バーにも自動保存の失敗の通知） |
| 新規作成の前の flush の失敗 | `createFlushFailedNotice` | `error` | `現在のマップを保存できなかったため、新しいマップを作成しませんでした。不要なマップを削除するか、JSONで書き出してください。` | ダイアログ（エディタの操作通知バーにも自動保存の失敗の通知） |
| インデックスの書き込みの失敗 | `indexWriteFailedNotice(operation)` | `error` | `マップの一覧を保存できなかったため、<操作>できませんでした。不要なマップを削除してください。`（`<操作>` は `マップを作成`・`マップを切り替え`・`名前を変更`・`マップを削除`） | ダイアログ |
| 本体の削除の失敗（開いていないマップ） | `bodyRemovalFailedNotice` | `warning` | `マップ「<名前>」を一覧から削除しましたが、保存データの一部を消せませんでした。` | ダイアログ |
| 本体の削除の失敗（開いているマップ） | `currentBodyRemovalFailedNotice` | `warning` | `マップ「<名前>」を一覧から削除し、「<次の名前>」を開きましたが、保存データの一部を消せませんでした。` | シェル |
| 本体の削除の失敗（最後のマップ） | `lastBodyRemovalFailedNotice` | `warning` | `マップ「<名前>」を一覧から削除し、新しい「無題のマップ」を作成しましたが、保存データの一部を消せませんでした。` | シェル |
| id を決められない | `mapIdUnavailableNotice` | `error` | `新しいマップを作成できませんでした。もう一度お試しください。` | ダイアログ |
| 削除の後の保存の再試行の失敗 | `AUTO_SAVE_FAILURE_MESSAGE` | `error` | `ブラウザへ自動保存できませんでした。不要なマップを削除するか、JSONで書き出してください。` | ダイアログ（エディタの操作通知バーにも同じ通知） |
| 名前が長すぎる | `validateMapNameInput` | — | `マップ名は50文字以内で入力してください。（現在 N 文字）` | 入力欄の下（`role="alert"`）。確定しない |

- 本体だけを消せなかった削除では、成功の `status` は出さず、上の `warning` だけを出します。
- 名前は通知の中でも正規化済みの名前をそのまま表示します。

### 5.10 枝のクリップボード形式

選択ノードと全子孫のコピー＆ペースト（`Ctrl`/`Cmd`+`C`・`V`）が、OS のクリップボードの `text/plain` で受け渡す専用形式です（`domain/clipboard/subtreeClipboardCodec.ts`）。マップの保存形式（`MapDocument` の Version 1, 2, 3）とは別で、V3 の保存形式、`localStorage`、JSON ファイルの書き出し・読み込みは変わりません。貼り付けたノードは、貼り付け後のマップの一部として通常の V3 形式で保存されます。

```json
{"type":"draw-my-map/subtree","version":1,"nodes":[{"id":1,"parentId":null,"x":0,"y":0,"width":100,"height":60,"label":"例","importance":"medium"}]}
```

| 項目 | 仕様 |
| :--- | :--- |
| `type` | 文字列 `"draw-my-map/subtree"` のみ受け付ける |
| `version` | 数値 `1` のみ受け付ける |
| `nodes` | 空でない配列。各要素は V3 のノード（`id`, `parentId`, `x`, `y`, `width`, `height`, `label`, `importance`, 任意の `illustration`・`note`・`links`・`tags`・`sources`・`mapLinks`・`locked`・`labelFontSize`・`labelBold`・`labelUnderline`・`icon`・`kind`）。配列の順序を保つ |
| 根 | `parentId: null` のノードがちょうど 1 つ。`rootId` は形式に含めず、読み取り時にこのノードから求める。コピー時は選択ノードの `parentId` を `null` にして書き出す |
| 保存しないもの | 元のマップの配置モード、枝の折りたたみ指定、生成中の画像、プレビュー、選択、viewport |
| 上限 | 文字数 5,000,000（UTF-16 コード単位。`string.length`）、ノード数 10,000。コピーと貼り付けに同じ上限を適用する。文字数は `JSON.parse` の前に、ノード数は各ノードの検証の前に判定する |

- **検証**: 貼り付けの入力は信用せず、`type` / `version`、非空の `nodes`、単一の根を確認します。各ノードは V3 の `normalizeMapDocumentNode(..., 3)` で検証し、既知の項目だけで作り直します（イラストは Data URL・寸法の検証と高さ補正を V3 と同じ規則で適用。詳細メモ `note`・URL `links`・タグ `tags`・出典 `sources`・マップ間リンク `mapLinks`・編集ロック `locked`・ラベル書式 `labelFontSize` / `labelBold` / `labelUnderline` も V3 と同じ規則で検証し、規則に合わない値は拒否または項目削除）。グラフは `validateMapDocumentGraph` で検証し、重複 ID・循環・存在しない親・複数の根を拒否します。普通のテキストや `MapDocument` の JSON は枝形式として受け付けません。
- **計算量**: デコードと単一の根の判定は、10,000 ノードに対して線形で終わります（逆順に並んだ深い鎖や、全件が衝突する ID でも、配列要素と `id` の読み取り回数がノード数の定数倍以内）。
- **貼り付け時の ID**: 形式の中の ID は貼り付け先の ID と対応付けるための仮のものです。貼り付けでは全ノードに未使用の新しい ID を一括で発行し（`nextAvailableEntityIds`）、根の `parentId` は `null`、子孫の `parentId` は新しい ID へ付け替えます。元の ID は引き継ぎません。コピーは折りたたみで隠れた子孫も含み、貼り付けた枝は折りたたみ指定を持たないため、展開した状態で追加されます。

#### 枝のコピー＆ペーストの操作通知メッセージ (`OperationNotice`) 一覧

`useMapClipboardEvents.ts` が発行し、`MapEditor.tsx` が `useRevisionScopedNotice` で `documentRevision` と組にして保持します。枝の複製の通知とは独立した枠で表示します。

| 操作・発生箇所 | 種別 (`kind`) | 通知メッセージ (`message`) | 発生条件・備考 |
| :--- | :---: | :--- | :--- |
| **コピー成功** | `status` | `枝をコピーしました。` | 専用形式の文字列を `clipboardData.setData` で書き込めた時 |
| **貼り付け成功** | `status` | `枝を貼り付けました。Fキーで選択ノードへ移動できます。見えない場合は表示を『すべて』に切り替えてください。` | 検証済みの枝を 1 回で挿入できた時 |
| **コピー失敗** | `error` | `枝をコピーできませんでした。` | スナップショット生成の失敗、`clipboardData` の欠落、`setData` の例外（`preventDefault` はしない） |
| **非対応・不正な貼り付け** | `error` | `貼り付ける枝データが無効です。` | 専用形式でない、または検証に失敗した時 |
| **上限超過**（コピー・貼り付け共通） | `error` | `枝データが大きすぎます（10,000ノード・5,000,000文字以内）。` | 文字数またはノード数が上限を超えた時。数値は `subtreeClipboardCodec.ts` の `MAX_SUBTREE_CLIPBOARD_NODES` / `MAX_SUBTREE_CLIPBOARD_LENGTH` から組み立てる |
| **取得・配置の失敗** | `error` | `枝を貼り付けできませんでした。` | `clipboardData` の欠落、`getData` の例外、手動配置で座標を表現できない／自動配置で並べられない時 |

入力欄・文字選択中・ラベル編集中・ジェスチャー中など、対象外のイベントでは通知を変更しません。

### 5.11 枝の移動のジャーナル

専用の一括追加復元ジャーナル `draw-my-map.library-restore.v1` と同時には処理しません。両方が残る起動では一方を勝手に復旧せず保護モードへ移ります（5.12 節）。

別マップへの枝の移動は、移動先の本体・移動元の本体・インデックスの3つのキーを書き換えます。`localStorage` は複数のキーを一度に書けないので、キー `draw-my-map.branch-move.v1` に原本を残してから書き、途中で失敗・中断しても原本へ戻せるようにします（`services/persistence/branchMoveJournal.ts`、`branchMoveTransaction.ts`）。

```typescript
// client/src/services/persistence/branchMoveJournal.ts
export type BranchMoveJournal = {
  version: 1;
  sourceId: string;
  targetId: string;
  sourceBefore: string | null; // null はキーが無かったことを表す
  targetBefore: string | null;
  indexBefore: string;
};
```

- ジャーナルは `JSON.stringify` した文字列で、書き込みの間だけ存在します。`decodeBranchMoveJournal` は項目がちょうど6個で、`version` が 1、`sourceId` と `targetId` が id の形式に合って異なり、`indexBefore` がインデックスとして読め、その `currentMapId` が `sourceId` で `maps` に `targetId` があるときだけ受け付けます。
- `indexBefore` は保存済みの原文そのものです。起動は補正を書き戻さないので、補正待ちのインデックスも移動できます。`mapBranchTransfer.ts` は補正後の値で計算し、成功すると補正済みのインデックスを書きます。失敗・中断では原文（補正前の文字列）へ戻します。
- 移動の間に要る空きは、ジャーナルの分と移す枝の分の合計です。ジャーナルは本体2つの全文を JSON の文字列として別のキーに持ち、再エスケープの分だけ増えるので、両方の本体の合計の約 1.2 倍になります（500 ノードの実測で 1.174 倍）。さらに、移動先の本体（枝の分だけ増える）を移動元の本体（枝の分だけ減る）より先に書くので、枝の大きさの分の空きも一時的に要ります。この順序は、元の枝を消す前に移動先を保存するという設計の決定で、必要な空きを減らすためには変えません。500 ノードの手動配置で実測した必要な空きは、両方の本体の合計に対して、移動先に既存の 500 ノードがあり葉を1つ移すときに 1.17 倍、移動先が未作成でルートごと移すときに 2.29 倍でした。このように幅があるので、通知には倍率を書きません。イラストの多いマップでは、切り替えは成功しても移動だけが容量不足で失敗することがあります。

#### 書き込みの順序

`writeBranchMove`（`mapBranchTransfer.ts` の `transferStoredBranch` から呼ぶ）は同期で次の順に行います。

1. 既にジャーナルがあれば書かずに失敗します（`recoveryRequired: true`）。3つのキーの現在の値が読み込んだ原本と違えば、書かずに失敗します。原本は同じ同期処理の中で直前に読んだ値なので、これは処理の内部の防御で、別のタブの保存を検出するものではありません。ここでの読み取りが例外のときも、何も書いていないので復旧を求めずに失敗します（`recoveryRequired: false`）。
2. ジャーナルを書きます。書けなければ本体を変えずに失敗します。容量不足（`isQuotaExceededError`）のときは、原因と、不要なマップやイラストを減らすことを案内する文言にします。
3. 移動先の本体を書きます。
4. 移動元の本体を書きます。
5. インデックスを書きます（`currentMapId` を移動先へ、両方のマップの `updatedAt` を更新）。
6. ジャーナルを消します。これが確定点で、成功の通知とセッションの切り替えはこの後です。

3〜6 のどこかで失敗したら、書き終えたキーを原本へ戻してからジャーナルを消します。`sourceBefore` などが `null` のキーは `removeItem` で戻します。ひとつ戻せなくても残りのキーは戻します。戻せて、失敗の原因が容量不足なら、手順 2 と同じ文言で失敗します。

#### 起動時の復旧

`runMapLibraryStartup` は、通常の起動の判定の前に `recoverBranchMove` を呼びます。

| 状態 | 結果 |
| :--- | :--- |
| ジャーナルが無い | 通常どおり起動する |
| ジャーナルが読めて、原本へ戻せた | ジャーナルを消して通常どおり起動する。繰り返しても同じ結果になる |
| ジャーナルが読めて、原本へ戻せない | ジャーナルを残して保護モード。`sourceBefore` を表示する |
| ジャーナルが壊れている | 消さず、無視もせず保護モード（`mapId` は `branch-move-recovery`、`kind: "error"`）。空の内容で開き、ジャーナルが壊れていることとキー名を通知する |
| ジャーナルの `getItem` が例外 | `recoverBranchMove` は `unavailable` を返し、`runMapLibraryStartup` は保存領域を使えない起動（`kind: "unavailable"` のスナップショット）として計画する。通知は `kind: "warning"`、`mapId` は `generateId` の値で、ほかのキーが読めても未復旧かもしれない本体は開かない |

- 移動の実行中に原本へ戻せなかったときも、ジャーナルを残して保護モードへ移ります。`useMapLibrary` はセッション番号を進めて旧セッションを無効にするので、遅れて届いた自動保存が移動前の枝を書き戻すことはありません。結果の `enteredProtectedMode` は 2.10 節を参照してください。
- 同期の `localStorage` の単一タブでの失敗と再読み込みを対象とします。複数のタブをまたぐ排他制御はしません。別のタブの保存は検出できません。
- **既知の制限**: ジャーナルが壊れていると、保護モードが再読み込みの後も続き、解除の手段は画面にありません。ジャーナルからは原本を取り出せないので、自動では消さず、消すかどうかを利用者が判断する手順も用意していません。データは `draw-my-map.branch-move.v1` と各本体のキーに残っています。

### 5.12 全マップの一括バックアップと追加復元（Phase 16・候補007）

`LibraryBackupV1` は個別 `MapDocument` と異なるローカル平文 JSON です。暗号化も自動クラウド送信もしません。`libraryBackupCodec.ts` が余分なキーを落として検証し、`libraryBackupExport.ts` が一覧順に集め、`libraryBackupFile.ts` がファイルを読み書きします。

```typescript
type LibraryBackupV1 = {
  format: "draw-my-map-library-backup";
  version: 1;
  exportedAt: string; // 有効な日時
  currentMapId: string; // maps 内にある元 ID
  maps: Array<{ id: string; name: string; createdAt: string; updatedAt: string; document: MapDocumentV3 }>;
  folders?: readonly MapFolder[]; // 任意（Phase 19 以降、0 件時はキー省略）
  mapMeta?: Readonly<Record<string, MapUserMeta>>; // 任意（Phase 19 以降、アクティブマップ分のみ。0 件時はキー省略）
};
```

マップは1〜1000件、ID は `[A-Za-z0-9_-]{1,64}` で重複不可、名前は最大50コードポイント、日時は有効値、document は V3 に限ります。トップレベルキーは許可リスト（`format`・`version`・`exportedAt`・`currentMapId`・`maps`・`folders`・`mapMeta`）のみ許可し、未知キーは拒否します。`folders` / `mapMeta` が省略された旧 V1 バックアップは後方互換でそのまま読み込めます。`folders` / `mapMeta` が存在する場合は厳格検証を行い（`mapMeta` は走査前に `Object.keys(mapMeta).length > maps.length` を先行拒否、`folders` は最大 50 件・正規化済み名前・重複禁止・厳密 ISO 日時、`mapMeta` のキーは `maps` 内の ID のみ、`folderId` は同バックアップ内の `folders` に存在する ID のみ許可）、違反があればバックアップ全体を拒否します。ファイルは UTF-8 で32 MiB以下です。書き出し時は生成後のバイト数、読込時は `File.text()` 前の `File.size` と解析後のバイト数を検査します。超過時は個別 JSON 書き出しを案内します。ファイル名は `draw-my-map-library-backup-YYYYMMDD-HHMMSS.json` で、マップ名を含みません。通知はダウンロード開始までで、保存完了を意味しません。

書き出しは、保存中の一覧が現在の一覧と一致し、ジャーナルがなく、現在の session の editor snapshot が復元済みである場合だけ用意します。現在のマップには最新 snapshot を採り、別マップには保存本体を読みます。別マップの本体が `null` なら名前と件数を確認画面で示して空の V3 として含めます。読取例外や不正本体では全体を中止し、V1/V2 の保存本体はデコードして V3 として出力しますが、保存本体自体は暗黙に書き換えません。孤立本体は含めず件数を示します。`libraryMetaStatus === "ready"` のときは `folders`（空フォルダー含む）とアクティブマップ分の `mapMeta` を含め、`corrupt` / `unavailable` のときは救出を優先して `folders` / `mapMeta` を省略しマップ本体のみ出力します。含めるメタデータは書き出しの時点でストレージから読んだ最新（別タブの更新を含む）で、最新が壊れている・読めないときもマップ本体のみ出力します（読むだけで画面の状態は変えません）。確認後にも session・一覧・snapshot・ジャーナルを再検査します。

追加復元は V3 の一括ファイルだけを受け付けます。個別 V1/V2 JSON の救出はヘッダーの「JSON読み込み」で行います。各マップへ未使用の**新しい** ID を与え（`mapIdMapping: Map<oldMapId, newMapId>`）、元のノード ID、名前、日時を維持して一覧の末尾に加えます。全マップの新 ID 採番後に各ドキュメントの `nodes` へ `remapNodeMapLinks(nodes, mapIdMapping)` を適用し、バックアップ内のマップ同士を指す `mapLinks.targetMapId` を新規採番された `mapId` へ自動リマップします（バックアップ外を指す ID はそのまま保持）。既存の ID・本体・現在のマップと、現在の editor/session は維持します。確認前のファイル読込中や確認後に session・一覧が変われば再試行を求めます。現在マップの保存待ちは `flush` し、失敗なら追加しません。

メイン一覧とマップ本体の書き込みが確定した**後**、`libraryMetaStatus === "ready"` かつバックアップに `folders` または `mapMeta` が含まれる場合、`mergeLibraryMetaForRestore` で既存メタデータと統合して `draw-my-map.library-meta.v1` を 1 回だけ保存します：

1. バックアップの各フォルダーについて、`nameComparisonKey` が同じ既存フォルダーがあればそこへ合流します（`folderIdMapping` に既存 ID を記録）。
2. 無ければ、合計フォルダー数が 50 件（`MAX_MAP_FOLDERS`）未満のときだけ追加します（ID が既存フォルダーと衝突する場合は新 ID を採番）。
3. 50 件上限に達していた場合は追加せず `droppedFolderCount` として数え、そのフォルダーに属していた復元マップは `folderId` を外して未分類化します（完了後に警告通知）。
4. 各 `mapMeta[oldMapId]` を `newMapId` へ付け替え、`folderId` は `folderIdMapping` で変換します。メタデータの保存失敗や上限超過があっても、確定済みのマップ本体復元は巻き戻さず警告通知に留めます。

`libraryMetaStatus` が `corrupt` / `unavailable` のときは、バックアップに `folders` / `mapMeta` があってもメタデータを上書きせず、warning の通知でバックアップのお気に入り・フォルダーを復元しなかったことを伝えます（`folders` / `mapMeta` の無いバックアップは通常の成功通知）。

`libraryRestoreJournal.ts` の専用ジャーナルは `format: "draw-my-map-library-restore"`, `version: 1`, 操作前後の一覧原文 `indexBefore` / `indexAfter`, 新規本体の `{ id, json }[]` を持ちます。`libraryRestoreTransaction.ts` は **ジャーナル → 新規本体全件 → 最終一覧1回 → ジャーナル削除** の順に同期書込し、最後の削除を確定点にします。途中失敗では一覧原文と書込済み新規本体を戻します。戻せなければ `recoveryRequired` として保護モードへ移し、書込直前に取得した有効な現在 document JSON を `initialJson` に渡します。再マウントで選択・履歴・viewport はリセットされますが、nodes・layoutMode・illustration は保持します。

起動では通常の一覧修復より先に復元・枝移動の両ジャーナルを調べます。復元ジャーナルが正常で他者変更がなければ操作前へ戻して削除します。両方残る、記録不正、他者変更、復旧失敗なら自動上書きせず保護モードです。救出元は非修復で有効な保存中一覧の現在マップを優先し、それが無効・欠損・読取不能のときだけ有効なジャーナルの操作前一覧を使います。選んだ現在本体が有効な V1/V2/V3 なら原文を `initialJson` に渡し、不正・欠損・読取不能なら別マップで代用せず `null` にします。ジャーナルが残る間は枝移動と追加復元を拒否します。複数タブの一般的な競合解決は 5.13 節に委ねます。

### 5.13 複数タブの編集競合検出（Phase 16・候補008）

同一ブラウザの複数タブで Draw My Map を開いているとき、別タブでのマップ更新・削除によるデータ破損や古いメモリ状態による誤上書きを防止するためのデータモデルと排他制御仕様です。

#### 1. 関連する型定義

```typescript
// メモリ上でのみ管理する競合状態（localStorage には保存しない）
export type ConflictState =
  | "none"
  | "conflict"          // 別タブ更新があり、自タブにも未保存編集がある
  | "externalUpdate"    // 別タブ更新があるが、自タブは未保存編集なし（クリーン）
  | "externallyDeleted"; // 別タブで現在マップの本体または一覧項目が削除された

// マップ本体の書き込み結果型
export type MapBodyWriteResult =
  | { status: "saved" }
  | { status: "conflict" } // 追記: 楽観ロック照合不一致
  | { status: "failed"; error: string }
  | { status: "inactive" };

// 同期 flush の結果型
export type MapFlushResult =
  | { status: "saved" }
  | { status: "unchanged" }
  | { status: "conflict" } // 追記: 楽観ロック照合不一致または競合検知中
  | { status: "failed"; error: string };

// セッション管理インターフェース
export interface MapStorageSession {
  readonly mapId: string;
  readonly sessionNumber: number; // セッション世代番号（ABA問題防止照合用）
  readonly storage: MapLibraryStorage; // 楽観ロック照合・最新読込用の注入ストレージ
  readBody(): MapDocumentResult<string | null>;
  writeBody(json: string): MapBodyWriteResult;
  registerFlush(flush: () => MapFlushResult): () => void;
  registerBackupSnapshot(snapshot: () => MapBackupSnapshot): () => void;
  readBackupSnapshot(): MapBackupSnapshot | null;
}
```

#### 2. ストレージ変化の分類ロジック（`classifyStorageChange`）

`domain/mapLibrary/mapConflict.ts` の純粋関数 `classifyStorageChange` は、受信した `StorageEvent` の情報から決定論的に `ConflictState` を導出します:

| 条件 | 導出される状態 |
| :--- | :--- |
| `key === mapBodyKey(currentMapId)` かつ `newValue !== null` かつ `hasPendingEdits === true` | `"conflict"` |
| `key === mapBodyKey(currentMapId)` かつ `newValue !== null` かつ `hasPendingEdits === false` | `"externalUpdate"` |
| `key === mapBodyKey(currentMapId)` かつ `newValue === null` | `"externallyDeleted"` |
| `key === MAP_INDEX_STORAGE_KEY` かつ `isCurrentMapInIndex === false` | `"externallyDeleted"` |
| その他（他マップの変更・無関係なキー） | `"none"` |

#### 3. 楽観ロック照合仕様（`writeBody` 直前の検証）

`createPersistentMapSession` の内部で `lastPersistedSnapshotRef`（最後に自タブで正常保存または初期復元されたスナップショット文字列）を保持します。
`session.writeBody(bodyJson)` が呼び出された際、以下の順序で同期検証を実行します:
1. `storage.readMapBody(mapId)` を同期実行する。
2. 読み取り結果が失敗（`read.ok === false`）の場合は書き込みを中止し、`{ status: "failed", error: read.error }` を返す。
3. 読み取り結果が成功（`read.ok === true`）であり、かつ `read.data !== lastPersistedSnapshotRef.current`（ストレージ上の最新値が自タブの保持する基準値と不一致）の場合は、書き込みを行わずに即座に `{ status: "conflict" }` を返す。
4. 一致している場合のみ安全にストレージ本体（およびインデックスの更新日時）を書き込み、成功時に `lastPersistedSnapshotRef.current = bodyJson` を更新して `{ status: "saved" }` を返す。

#### 4. 退避名生成仕様（`createConflictCopyName`）

「別名で保存」時に呼び出される純粋関数 `createConflictCopyName(baseName)` は、既存のマップ名末尾に `（退避）` を付与します。
- コードポイント数（`countMapNameLength`）を基準に計測し、合計が 50 コードポイントを超える場合は手前で切り詰めた上で `（退避）` を結合します（最大 50 文字の不変条件を厳格に保持）。

### 5.14 削除マップのゴミ箱（Phase 16・候補015）

削除したマップを 30 日間保持し、復元・個別完全削除・ゴミ箱を空にする操作・期限切れ自動削除・容量不足および破損時のフォールバック完全削除を実現する永続化仕様です。既存の `MapIndexV1`・`draw-my-map.maps.v1.doc.*`・一括バックアップ形式 v1（`LibraryBackupV1`）にはゴミ箱データを含めず、独立したキー空間で管理します。

#### 1. ストレージキーと型定義（`mapTrash.ts`, `mapTrashStorage.ts`, `mapLibraryState.ts`）

- **ストレージキー** (`client/src/services/persistence/mapTrashStorage.ts`):
  - `MAP_TRASH_INDEX_KEY = "draw-my-map.trash.v1"`
  - `MAP_TRASH_BODY_KEY_PREFIX = "draw-my-map.trash.v1.doc."`（`mapTrashBodyKey(trashId)` で生成）
- **保持期間定数** (`client/src/domain/mapLibrary/mapTrash.ts`):
  - `TRASH_RETENTION_DAYS = 30`
  - `TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000`

```typescript
export type MapTrashEntry = {
  id: string;            // ゴミ箱エントリ固有ID（MAP_ID_PATTERN）
  originalMapId: string; // 元のマップID（MAP_ID_PATTERN）
  name: string;          // 削除時の正規化済みマップ名（1〜50コードポイント）
  createdAt: string;     // 元の作成日時（ISO 8601）
  updatedAt: string;     // 元の更新日時（ISO 8601）
  deletedAt: string;     // ゴミ箱へ移動した日時（ISO 8601）
  expiresAt: string;     // 保持期限（deletedAt + 30日、ISO 8601）
  hasBody: boolean;      // ゴミ箱本体キーが存在するか（未編集・未保存の空マップは false）
};

export type MapTrashIndexV1 = {
  version: 1;
  items: MapTrashEntry[];
};

export type MapTrashState =
  | { status: "ok"; entries: readonly MapTrashEntry[] }
  | { status: "corrupt" };

export type MapTrashDecodeResult =
  | { kind: "ok"; index: MapTrashIndexV1; repaired: boolean }
  | { kind: "corrupt" };
```

- `MapLibraryView` の `status: "ready"` 状態には `trashEntries: readonly MapTrashEntry[]` と `trashStatus: "ok" | "corrupt"` を保持します（保護モード時は `trashEntries: [], trashStatus: "ok"`）。
- `MapLibraryOperationResult` の失敗型には `canPermanentDelete?: boolean` を持ち、ゴミ箱移動が容量不足・本体読取失敗・ゴミ箱破損で失敗したときに完全削除フォールバックを提示します。

#### 2. デコード・正規化・期限判定・ソート・ID 採番

- **デコード (`decodeMapTrashIndex`)**:
  - JSON 構文不正・`version !== 1`・`!Array.isArray(parsed.items)` の場合は `{ kind: "corrupt" }` を返します。
  - 各行は `isValidMapId(id)`、`isValidMapId(originalMapId)`、`typeof name === "string"`、`typeof hasBody === "boolean"` を要求し、不正行と重複 `id` はスキップして `repaired = true` とします。
  - `name` は `normalizeStoredMapName`、日時（`createdAt`・`updatedAt`・`deletedAt`・`expiresAt`）は `normalizeMapTimestamp` で正規化し、補正があれば `repaired = true` とします。`expiresAt` が欠落または不正（`repaired = true`）であっても `deletedAt` が有効（`UNKNOWN_MAP_TIMESTAMP` でない）場合は、`expiresAt = deletedAt + TRASH_RETENTION_MS`（30 日後）の ISO 8601 文字列を再計算して復元します。`expiresAt` が有効でも `deletedAt + TRASH_RETENTION_MS` を超える場合（期限が保持期間より先に延びている）は、`deletedAt` が有効なら同じく `deletedAt + 30日` に直して `repaired = true` とします。`deletedAt` も不正で期限を決められない場合は `expiresAt = UNKNOWN_MAP_TIMESTAMP` とし、自動削除の対象にしません（手動の完全削除や「ゴミ箱を空にする」で削除できます）。
- **期限切れ判定 (`isTrashEntryExpired`)**: `expiresAt` が `UNKNOWN_MAP_TIMESTAMP` または `Date.parse(entry.expiresAt)` が非有限のときは期限不明として `false`（期限切れ扱いにせず自動削除しない）を返し、有効な日時のときのみ `<= now.getTime()` で期限切れ（`true`）と判定します。
- **残り日数計算 (`calculateTrashRemainingDays` / `formatTrashRemainingDays`)**: `expiresAt` が `UNKNOWN_MAP_TIMESTAMP` または非有限なら `null`（表示 `"期限不明"`）、有効な日時で `diffMs = Date.parse(entry.expiresAt) - now.getTime()` が `<= 0` なら `0`（表示 `"期限切れ"`）、`> 0` なら `Math.min(Math.ceil(diffMs / 86_400_000), TRASH_RETENTION_DAYS)` 日（最大 30。時計が戻った端末で `deletedAt` が未来でも 30 を超えない。表示 `"あと N 日"`）。
- **表示順ソート (`sortMapTrashEntriesForDisplay`)**: `deletedAt` 降順 → `updatedAt` 降順 → `id` 昇順。
- **ゴミ箱 ID 採番 (`pickTrashId`)**: 元の `target.id` がゴミ箱インデックスにも `mapTrashBodyKey(target.id)` にも存在しない（読み取り成功かつ `null`）場合は再利用し、衝突・読取失敗時は `pickUnusedMapId` で新規採番します。

#### 3. 起動時および操作時の期限切れ自動削除（`purgeExpiredTrash`）

- `runMapLibraryStartup` において、`mode === "persistent"` の起動が確定した直後に `purgeExpiredTrash(storage, deps.now())` を実行します（保護モード結果では呼びません）。その後 `useMapLibrary` の起動 `useEffect` が `readMapTrashState(storage)` で初期 `trash` 状態を設定します。
- また、一覧画面を開くとき（`openList`）・ゴミ箱画面を開くとき（`openTrash`）の `refreshTrash()`（進行中ジャーナルがある場合は清掃せず `readMapTrashState` のみ）、および `deleteMap`・`restoreFromTrash`・`permanentlyDeleteFromTrash` の前にも `purgeExpiredTrash` を実行します。
- `MAP_TRASH_INDEX_KEY` が不在のとき、および期限切れ項目が 0 件かつ `!repaired` のときは、`setItem` / `removeItem` を呼ばずに終了します（起動時の書き込み数を増やしません）。
- `MAP_TRASH_INDEX_KEY` が `corrupt` または `unavailable` のときは上書き・削除せず `{ status: "corrupt" }` を返し、通常の一覧・編集画面を保護モードへ落としません。
- 期限切れまたは修復時は、期限切れ項目の `hasBody: true` に対して `removeTrashBody` を呼び、本体削除の成否にかかわらず期限切れ項目をインデックスから除外します。残った `active` が 0 件なら `removeMapTrashIndex` で `draw-my-map.trash.v1` を削除し、1 件以上なら `writeMapTrashIndex` で書き戻します。

#### 4. 操作フロー・ロールバック・破損回復

1. **ゴミ箱移動（`deleteMap`）**:
   - `restoreLockRef`・`!persistent`・進行中ジャーナル（`BRANCH_MOVE_JOURNAL_KEY` / `LIBRARY_RESTORE_JOURNAL_KEY`）を検査し、最後の 1 件削除時は先に `pickNewMapId` を確保します。
   - `purgeExpiredTrash` で空き容量を回収し、`resolveBodyJsonForTrashMove` で本体を取得します。開いているマップでは `readMapBody` と `readBackupSnapshot` を照合し、`readMapBody` が `null` かつ `restoreOrigin === "empty"` かつ `!hasSavedBodyThisMount` かつ空の手動配置ドキュメント（`nodes.length === 0 && layoutMode === "manual"`）なら未編集・未保存の空マップとして `bodyJson = null`（`hasBody: false`）、それ以外の適格スナップショットなら未保存編集を含む `snap.json` を採用します。`readMapBody` 失敗時は `canPermanentDelete: true` 付きで中止します。
   - ゴミ箱インデックスが `corrupt` / `unavailable` の場合は上書きせず `canPermanentDelete: true` 付きで中止します。
   - `writeTrashBody`（`hasBody: true` のみ）→ `writeMapTrashIndex` → `writeMapIndexWithQuota` の順に書き込みます。`writeMapIndexWithQuota` 失敗時は **先に `removeTrashBody` でゴミ箱本体を削除して容量を確保し、次に `MAP_TRASH_INDEX_KEY` を変更前の文字列（以前は不在なら `removeItem`）へ戻す逆順ロールバック** を行います。`QuotaExceededError` の場合は `canPermanentDelete: true` を返します。ロールバック（ゴミ箱本体の削除とゴミ箱インデックスの戻し）がすべて成功すれば通知は `indexWriteFailedNotice("マップを削除")`、どれかに失敗すれば `trashMoveRollbackFailedNotice` を返します。どちらの場合も `nextTrash` は `readMapTrashState` で実ストレージの状態に同期します。
   - アクティブ一覧更新後は、開いているマップなら先に `advanceSessionNumber()` してから `removeMapBody` を呼び、次のマップまたは新しい空マップへ切り替えます。開いていないマップなら `removeMapBody` 後に `flushCurrentSession()` を再試行します。
2. **フォールバック完全削除（`permanentlyDeleteMap`）**:
   - `deleteMap` が `canPermanentDelete: true` で失敗したとき、確認画面の「ゴミ箱に入れずに完全に削除」から呼び出されます。ゴミ箱キーには一切触れず、アクティブ一覧の更新・（現在マップ時）`advanceSessionNumber()`・`removeMapBody`・（非現在マップ時）`flushCurrentSession()` 再試行を行います。
3. **復元（`restoreFromTrash`）**:
   - `purgeExpiredTrash` 後にエントリを確認し、`hasBody: true` なら `readTrashBody` と `parseMapDocumentJsonWithVersion` で妥当性を検証します。
   - `readMatchingIndexRaw` でストレージ上の最新アクティブ一覧と現在の一覧が一致することを確認し、他タブ変更等で不一致なら安全に中止します。
   - 元の `originalMapId` が現在のアクティブ一覧にも `hasMapBody` にも無ければ再利用し、衝突時は `pickNewMapId` で新規採番します（元の `name`・`createdAt`・`updatedAt` を保持）。
   - `hasBody: true` なら `writeMapBody` → `writeMapIndex` の順に書き込み、一覧書込失敗時は書き込んだ `mapBodyKey(restoredId)` を `removeMapBody` でロールバックします（ロールバック失敗時は `trashRestoreRollbackFailedNotice`）。
   - `currentMapId` と現在の編集セッションは維持したまま `commitIndex` 相当の更新を行い、ゴミ箱インデックスから対象を除外（残 0 件時は `removeMapTrashIndex`）→ `removeTrashBody` で後始末します（ゴミ箱後始末のみ失敗時は復元済みを保ちつつ `warning` 通知）。
4. **個別完全削除（`permanentlyDeleteFromTrash`）・ゴミ箱を空にする（`emptyTrash`）**:
   - `permanentlyDeleteFromTrash` は先に `MAP_TRASH_INDEX_KEY` を更新（残 0 件時は `removeItem`）し、成功後に `hasBody: true` なら `removeTrashBody` を実行します。
   - `emptyTrash` は通常時、最新一覧の各本体（`hasBody: true`）および孤立した `draw-my-map.trash.v1.doc.*` キーを削除し、すべて除外できたら `removeMapTrashIndex`、一部失敗時は残存項目だけを書き戻して `warning` を返します。なお UI 上 `trashStatus === "ok"` だったのにストレージ上で `corrupt` に変わっていた場合は黙って全削除せず `trashState` を `"corrupt"` へ同期してエラーを返します。
   - UI 上 `trashStatus === "corrupt"` で `emptyTrash` を確定した場合のみ、`forceClearCorruptTrash` が `MAP_TRASH_BODY_KEY_PREFIX` で始まる全キーを削除し、すべて削除できた場合のみ `removeMapTrashIndex` を実行してゴミ箱を初期化します（デッドロック防止）。

#### 5. ゴミ箱関連の操作通知メッセージ (`client/src/domain/mapLibrary/mapTrashMessages.ts`)

| 場面 | 関数 | 種別 (`kind`) | 通知メッセージ (`message`) |
| :--- | :--- | :---: | :--- |
| ゴミ箱移動の失敗（一般） | `trashMoveFailedNotice` | `error` | `マップをゴミ箱へ移動できませんでした。` |
| 容量不足でゴミ箱移動不可 | `trashQuotaExceededNotice` | `error` | `保存容量が不足しているため、マップをゴミ箱へ移動できませんでした。ゴミ箱の容量を空けるか、ゴミ箱に入れずに完全に削除してください。` |
| 本体読取失敗でゴミ箱移動不可 | `trashBodyReadFailedForMoveNotice` | `error` | `マップの保存データを読み取れないため、ゴミ箱へ移動できませんでした。ゴミ箱に入れずに完全に削除してください。` |
| ゴミ箱破損でゴミ箱移動不可 | `trashCorruptForMoveNotice` | `error` | `ゴミ箱のデータが破損しているため、マップをゴミ箱へ移動できませんでした。ゴミ箱を空にするか、ゴミ箱に入れずに完全に削除してください。` |
| ゴミ箱移動の取り消し失敗（アクティブ一覧の書込失敗後のロールバック失敗） | `trashMoveRollbackFailedNotice` | `error` | `マップの削除に失敗し、ゴミ箱への移動の取り消しにも失敗しました。ページを再読み込みしてゴミ箱を確認してください。` |
| ゴミ箱読み込み失敗（破損） | `trashCorruptNotice` | `error` | `ゴミ箱の読み込みに失敗しました。ゴミ箱を空にして初期化してください。` |
| 復元成功 | `trashRestoredNotice` | `status` | `マップ「<名前>」をマップ一覧に復元しました。` |
| 復元成功（ゴミ箱後始末失敗） | `trashRestoredCleanupFailedNotice` | `warning` | `マップ「<名前>」をマップ一覧に復元しましたが、ゴミ箱の後始末に失敗しました。` |
| 対象不在（他タブ削除・期限切れ） | `trashEntryNotFoundNotice` | `error` | `対象のマップはゴミ箱に見つかりませんでした。` |
| 復元時の本体読取失敗 / 本体欠損 / 本体破損 | `trashRestoreBodyReadFailedNotice` / `trashRestoreBodyMissingNotice` / `trashRestoreBodyCorruptNotice` | `error` | `ゴミ箱のマップデータを読み取れなかったため、復元できませんでした。` 等（原因別文言） |
| 復元時の一覧不一致 | `trashRestoreIndexChangedNotice` | `error` | `マップ一覧が変更または更新されたため復元できませんでした。ページを再読み込みしてからやり直してください。` |
| 復元時の書込失敗 / ロールバック失敗 | `trashRestoreWriteFailedNotice` / `trashRestoreRollbackFailedNotice` | `error` | `マップを復元できませんでした。不要なマップやゴミ箱のデータを削除してからやり直してください。` 等 |
| ゴミ箱からの個別完全削除成功 / 本体残存警告 / 失敗 | `trashEntryPermanentlyDeletedNotice` / `trashEntryPermanentlyDeletedBodyWarningNotice` / `trashPermanentDeleteFailedNotice` | `status` / `warning` / `error` | `マップ「<名前>」を完全に削除しました。` 等 |
| ゴミ箱を空にする成功 / 一部失敗警告 / 失敗 | `trashEmptiedNotice` / `trashEmptyPartialWarningNotice` / `trashEmptyFailedNotice` | `status` / `warning` / `error` | `ゴミ箱を空にしました。` 等 |
| 破損ゴミ箱の初期化成功 / 失敗 | `trashCorruptClearedNotice` / `trashCorruptClearFailedNotice` | `status` / `error` | `壊れたゴミ箱のデータを初期化しました。` / `ゴミ箱のデータを初期化できませんでした。` |
| フォールバック完全削除（通常 / 現在 / 最後） | `mapPermanentlyDeletedNotice` / `currentMapPermanentlyDeletedNotice` / `lastMapPermanentlyDeletedNotice`（本体残存警告は `permanentBodyRemovalFailedNotice` 等） | `status`（`warning`） | `マップ「<名前>」を完全に削除しました。` 等 |

### 5.15 マップライブラリメタデータ（Phase 19・候補031・032）

お気に入り・最終閲覧日時・1 階層フォルダー情報を、`MapIndexV1`（`draw-my-map.maps.v1`）を変更せずに独立したストレージキーで管理する永続化仕様です。既存の `libraryRestoreJournal.ts` の厳格キー検査および複数タブ競合検出（`MAP_INDEX_STORAGE_KEY` 監視）への影響を分離します。マップ編集の Undo / Redo 履歴には含めません。

#### 1. ストレージキー・定数・型定義（`mapLibraryMeta.ts`, `mapLibraryMetaStorage.ts`）

- **ストレージキー** (`client/src/services/persistence/mapLibraryMetaStorage.ts`):
  - `MAP_LIBRARY_META_STORAGE_KEY = "draw-my-map.library-meta.v1"`
- **上限・パターン定数** (`client/src/domain/mapLibrary/mapLibraryMeta.ts`):
  - `MAX_MAP_FOLDERS = 50`（フォルダー最大件数）
  - `MAX_MAP_FOLDER_NAME_LENGTH = 50`（正規化後のコードポイント数上限）
  - `MAX_MAP_FOLDER_NAME_INPUT_LENGTH = 256`（正規化前の入力先行上限）
  - `MAX_RECENT_MAPS = 20`（最近使用タブの表示上限）
  - `MAP_FOLDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/`

```typescript
export type MapFolder = {
  readonly id: string;
  readonly name: string;      // 正規化済み、1〜50 コードポイント
  readonly createdAt: string; // 厳密 ISO 8601（UTC）
  readonly updatedAt: string; // 厳密 ISO 8601（UTC）
};

export type MapUserMeta = {
  readonly favorite?: boolean;     // true のみ保持（false はキー省略）
  readonly lastOpenedAt?: string;  // 厳密 ISO 8601（UTC）
  readonly folderId?: string;      // 所属フォルダー ID（未分類はキー省略）
  readonly archivedAt?: string;    // 厳密 ISO 8601（UTC）。キーあり＝アーカイブ（Phase 27・060）
};

export type MapLibraryMetaV1 = {
  readonly version: 1;
  readonly folders: readonly MapFolder[];
  readonly mapMeta: Readonly<Record<string, MapUserMeta>>;
};

export type MapLibraryMetaStatus = "ready" | "corrupt" | "unavailable";
```

- 空既定値は呼び出しごとに新しいオブジェクトを返す `createEmptyMapLibraryMeta()` を使います。
- `MapLibraryView`（`status: "ready"` 時）は `libraryMeta: MapLibraryMetaV1` と `libraryMetaStatus: MapLibraryMetaStatus` を公開します（保護モード時は `libraryMeta: createEmptyMapLibraryMeta()`, `libraryMetaStatus: "unavailable"`）。

#### 2. フォルダー名正規化・デコード・修復規則

- **フォルダー名正規化（`normalizeMapFolderName` / `nameComparisonKey`）**:
  1. 前後の空白を削り、空なら `empty`、256 文字超過なら `too-long`。
  2. 連続する空白（`\s+`）を半角スペース 1 個へまとめる。
  3. 制御文字および不可視書式文字（`\p{Default_Ignorable_Code_Point}` と `U+FFF9`〜`U+FFFB`。絵文字結合子 `U+200D`・異体字セレクタ `U+FE0E`・`U+FE0F` のみ例外許可）を含む場合は `invalid`。
  4. 重複判定鍵 `nameComparisonKey`: `U+200D` / `U+FE0E` / `U+FE0F` を除去 → `NFKC` → 連続空白まとめ・`trim` → `toLowerCase` → `NFKC`。鍵が空文字列なら `invalid`。
  5. 正規化後のコードポイント数（`Array.from(collapsed).length`）が 50 を超える場合は `too-long`。
- **デコード（`decodeMapLibraryMeta(raw)`）**:
  - `raw === null`（初回未作成）: `{ ok: true, meta: createEmptyMapLibraryMeta(), repaired: false }`。
  - JSON 構文不正、トップレベルがプレーンオブジェクトでない・未知キーあり・`version !== 1`、`folders` が配列でないまたは 50 件超過、`folders` 要素の未知キー・`id` 不正・重複 `id`・未正規化または不正な `name`・`nameComparisonKey` の重複・厳密 ISO 8601 でない日時、`mapMeta` がプレーンオブジェクトでない・キーが `isValidMapId` 違反・要素の未知キー・型不正（`favorite` が boolean でない、`lastOpenedAt` が厳密 ISO 8601 でない、`folderId` が `MAP_FOLDER_ID_PATTERN` 違反、`archivedAt` が厳密 ISO 8601 でない）のいずれかに該当すると `{ ok: false, reason: "corrupt" }` を返します。
  - 孤立フォルダー参照（`mapMeta[mapId].folderId` が `folders` に存在しない ID）と `favorite: false` だけは安全に取り除いて `repaired: true` とし、全フィールドが空になった `mapMeta` エントリも除外します。
- **一覧の絞り込み・並び順（`filterAndSortMapsForList`）**:
  - ①先に `folderFilter`（`all` / `unclassified` / `folder`）で絞り込み、②次に `tab`（`MapListTab`）を適用します。
  - `all`・`favorites`・`recent` は **`archivedAt` があるマップを除外**します。`all` と `favorites` は `sortMapEntriesForDisplay` 順、`recent` は `lastOpenedAt` が記録済みのマップのみを `lastOpenedAt` 降順 → `id` 昇順で最大 20 件抽出します（未閲覧マップは混ぜません）。
  - `archived` タブは `archivedAt` があるマップのみを `archivedAt` 降順 → `id` 昇順で並べます（Phase 27・060）。

#### 3. 破損・読込不可・保護モード時の挙動

| 状態（`libraryMetaStatus`） | 原因 | マップ本体への影響 | UI・操作の扱い |
| :--- | :--- | :--- | :--- |
| `"ready"` | 通常読込成功（未作成含む） | 通常モード | お気に入り・最近使用記録・フォルダー操作・一括バックアップ出力がすべて有効 |
| `"corrupt"` | `decodeMapLibraryMeta` が `corrupt` | **保護モードへ落とさず**通常モードで編集継続 | 自動上書きしない。マップ一覧に `role="alert"` と「メタデータを初期化」ボタンを表示し、明示操作（`resetMapLibraryMeta`）でのみ空状態へ回復。回復まではメタ書込操作を `disabled`／フック側拒否 |
| `"unavailable"` | `getItem` 例外（`read-error`）、または保護モード | 保護モード以外は通常モードで編集継続 | 初期化ボタンは出さない（データ保護のため）。非保護モード時は再読み込みを案内し、メタ書込操作を `disabled`／フック側拒否 |

- マップ切替・作成・別名保存・枝移動の成功時は `lastOpenedAt` を保存し、マップ削除（ゴミ箱移動・完全削除）時は削除マップの `pruneMapMetaForRemovedMap` と次に開くマップの `recordMapOpened` をメモリ上で 1 つの `nextMeta` に合成して 1 回だけ書き込みます。メタデータ書込失敗でも主処理の成功は巻き戻さず警告通知に留めます。
- **複数タブでの書き込み**: メタデータを書き込む操作（お気に入り・フォルダー・アーカイブ／解除の操作、マップの切り替え・作成・別名保存・枝の移動による最終閲覧日時の記録、マップの削除による掃除、一括バックアップの追加復元によるメタデータの統合、破損時の「メタデータを初期化」）は、書き込みの直前にストレージ上の最新の `draw-my-map.library-meta.v1` を読み（1 操作につき 1 回）、その操作の変更だけを当てて書き戻します。起動時に読んだメモリ上の値を基に全体を書き直さないので、別タブで付けたお気に入りや作ったフォルダー・所属を、こちらのタブの次の操作で消しません（同じ項目を同時に変えたときは後から書いた方が残る後勝ち）。書き込んだ後は、画面のメタデータも書いた結果（別タブの更新を含む）に更新します。書き込みの直前の読み取りが失敗した・壊れていたときは書き込みません。お気に入り・フォルダーの操作は「破損」「読み込めない」の扱いで拒否してその状態を画面へ反映し、マップの切り替えなどの主処理は成功させたうえで warning で記録を保存できなかったことを伝えます（追加復元はお気に入り・フォルダーを復元しなかったことを warning で伝えます）。フォルダーの上限（50 件）や重複名の判定も、この最新の値で行います。一括バックアップの書き出しも、他マップの本体と同じくストレージ上の最新のメタデータを 1 回読んで使うので、別タブで付けたお気に入り・フォルダーも含まれます（読むだけで書き込まず、画面の状態も変えません。最新が壊れている・読めないときはメタデータ抜きで書き出します）。「メタデータを初期化」は、最新がまだ壊れているときだけ空のメタデータで初期化します。別タブですでに初期化・更新されて読める状態なら上書きせず、画面をその最新（正常な状態）に更新して、warning「別のタブでお気に入り・フォルダー情報がすでに回復していたため、初期化せずに最新の情報を読み込みました。」で伝えます（直前の読み取りに失敗したときは書き込まず、「読み込めない」の扱いで拒否します）。
- メタデータはアクティブなマップだけを対象にし、ゴミ箱の項目（`MapTrashEntry`）はお気に入り・最終閲覧日時・フォルダーの所属を持ちません。このため、ゴミ箱へ移したマップをゴミ箱から戻しても、お気に入り・最終閲覧日時・フォルダーの所属は戻りません（「未分類」・お気に入りなしで戻る。フォルダー自体は残る）。

## 6. Markdown・箇条書き書き出しと保存形式（Phase 15）

`.md` / `.txt` は保存スキーマではなく、正本 `nodes` を書き出し対象（Markdown は全件・表示中・選択、箇条書きは全件のみ）で絞ったノードから作る UTF-8 テキストです。各行は深さと正規化したラベルだけを含み、ID、`parentId`、座標、サイズ、重要度、イラスト、履歴、マップ名を保持しません。前後空白と制御文字は失われ、空ラベルは `（空のノード）` になります。`Node`・`NodeMapState`・`MapDocument` Version 3、`localStorage` と JSON の形式は変更しません。完全バックアップには JSON を使います。
