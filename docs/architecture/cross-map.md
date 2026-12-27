# 複数マップの検索とリンク（Phase 19・候補013・024・031・032・056・057）

[設計概要と依存関係に戻る](overview.md)

複数マップの横断検索・マップ間リンク・被リンク・リンク切れ検出・お気に入り／最近使用・フォルダー管理は、既存のレイヤー境界と保護モード・複数タブ競合検出の安全性を崩さずに以下 3 系統のフローで連携します。

```mermaid
flowchart LR
    Storage[("localStorage<br/>maps.v1.doc.* / library-meta.v1")]
    Reader["mapLibraryCorpusReader<br/>(readOtherMapsCorpus)"]
    CorpusHook["useCrossMapCorpus<br/>(composeCrossMapCorpus)"]
    Search["crossMapSearch<br/>(CrossMapSearchDialog)"]
    Graph["mapLinkGraph<br/>(NodeMapLinksSection /<br/>NodeBacklinksSection /<br/>BrokenMapLinksDialog)"]
    MetaStorage["mapLibraryMetaStorage<br/>(draw-my-map.library-meta.v1)"]
    MetaActions["mapLibraryMetaActions /<br/>mapLibraryMetaPersistence<br/>(useMapLibrary)"]
    ListUI["MapLibraryListScreen /<br/>MapFolderManagerScreen"]
    Shell["Home (page.tsx)<br/>pendingNavigation"]
    Editor["MapEditor<br/>navigateToLocalNode"]

    Storage --> Reader --> CorpusHook
    CorpusHook --> Search
    CorpusHook --> Graph
    Search -->|他マップ遷移| Shell
    Graph -->|他マップ遷移| Shell
    Shell -->|hydrated 後消費| Editor
    Storage --> MetaStorage --> MetaActions --> ListUI
```

1. **共通横断コーパス（`crossMapCorpus.ts` → `mapLibraryCorpusReader.ts` → `useCrossMapCorpus.ts`）**:
   - `readOtherMapsCorpus` が現在マップ以外のアクティブマップを表示順で読み込み、`readableMaps`（未保存本体 `null` は空マップ扱い）と `unreadableMaps`（`read-error` / `corrupt`）に分類します。保護モード時はストレージを読まず空の他マップコーパスを返します。
   - `useCrossMapCorpus` は他マップの読込結果を `otherMapsCorpusKey`（現在マップ以外の `id`・`name`・`updatedAt` の表示順の並び）をキーにメモ化し（自動保存で現在マップの `updatedAt` だけが変わっても読み直さない）、現在マップの編集時は `composeCrossMapCorpus` で現在マップの最新 `nodes` を先頭に合成するだけにとどめます。`CrossMapSearchDialog` や `BrokenMapLinksDialog` を開くたびに `refreshCorpus()` で再読込します。
   - 構築された `CrossMapCorpus` を `searchCrossMapCorpus`（全マップ横断検索）、`resolveNodeMapLink`（マップ間リンク解決）、`collectBacklinks`（被リンク収集）、`collectBrokenMapLinks`（リンク切れ一括検出）の 4 機能が共有します。
2. **他マップ・特定ノードへのジャンプ（`pendingMapNavigation.ts`・`page.tsx`・`MapEditor.tsx`）**:
   - 同一マップ内への移動は `MapEditor` の `navigateToLocalNode` が即座に実行します（アウトライン表示中も `returnToCanvas()` を通さず直接マップ表示と初期ズーム基準の解像度判定へ切り替え、必要な祖先展開と中央フォーカスを行う）。
   - 他マップへの移動は `Home` の `onSwitchToMapTarget` が保護モード拒否 → `library.switchMap(targetMapId)`（`flushCurrentSession()` による保存確定・競合拒否）を行い、成功かつノード指定ありのときのみ `PendingMapNodeNavigation`（`mapId`, `sessionNumber`, `nodeId`, `token`）を発行します。切替先 `MapEditor` は `useMapPersistence.hydrated` 完了後に 1 回限り消費して `navigateToLocalNode` を実行し、別の遷移・削除・保護モード移行が起きれば未消費要求を破棄します。
3. **独立メタデータ永続化（`mapLibraryMeta.ts`・`mapLibraryMetaStorage.ts`・`mapLibraryMetaActions.ts`・`mapLibraryMetaPersistence.ts`）**:
   - お気に入り・最終閲覧日時・フォルダー情報は `draw-my-map.library-meta.v1` に独立保存し、`useMapLibrary` の `PersistentLibraryState` に統合して `commitLibrary` 経由で `revisionRef` と同期します。
   - 破損時（`corrupt`）はマップ本体を保護モードへ落とさず明示操作「メタデータを初期化」で回復させ、読込不能時（`unavailable`）は初期化ボタンを出さずデータを保護します。
   - 一括バックアップ（`libraryBackupCodec.ts` / `libraryBackupExport.ts`）は `libraryMetaStatus === "ready"` 時に任意項目 `folders` / `mapMeta` を同梱し、追加復元（`libraryRestoreTransaction.ts`）は全マップ新 ID 採番後に `remapNodeMapLinks` でバックアップ内マップ同士の `mapLinks.targetMapId` を自動リマップし、本体確定後に `mergeLibraryMetaForRestore` でフォルダーを合流・上限超過分を未分類化してメタデータを保存します。
