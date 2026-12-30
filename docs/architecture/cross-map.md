# 複数マップの検索とリンク（Phase 19・候補013・024・031・032・056・057）

[設計概要と依存関係に戻る](overview.md)

複数マップの横断検索・マップ間リンク・被リンク・リンク切れ検出・お気に入り／最近使用・フォルダー管理は、既存のレイヤー境界と保護モード・複数タブ競合検出の安全性を崩さずに以下 3 系統のフローで連携します。

```mermaid
flowchart LR
    Storage[("localStorage<br/>maps.v1.doc.* / library-meta.v1")]
    Reader["mapLibraryCorpusReader<br/>(readOtherMapsCorpus)"]
    CorpusHook["useCrossMapCorpus"]
    Search["crossMapSearch<br/>(CrossMapSearchDialog)"]
    Graph["mapLinkGraph<br/>(NodeMapLinksSection /<br/>NodeBacklinksSection /<br/>BrokenMapLinksDialog)"]
    MetaStorage["mapLibraryMetaStorage<br/>(draw-my-map.library-meta.v1)"]
    MetaActions["mapLibraryMetaActions /<br/>mapLibraryMetaPersistence<br/>(useMapLibrary)"]
    ListUI["MapLibraryListScreen /<br/>MapFolderManagerScreen"]
    Shell["Home (page.tsx)<br/>pendingNavigation"]
    Editor["MapEditor<br/>navigateToLocalNode"]

    Storage --> Reader -->|通常モードで有効なとき| CorpusHook
    Editor -->|開閉状態・現在マップ・再取得要求| CorpusHook
    CorpusHook --> Search
    CorpusHook --> Graph
    Search -->|他マップ遷移| Shell
    Graph -->|他マップ遷移| Shell
    Shell -->|hydrated 後消費| Editor
    Storage --> MetaStorage --> MetaActions --> ListUI
```

1. **検索とリンクが共有するデータ（`CrossMapCorpus`）**
   - `searchCrossMapCorpus`（全マップ検索）、`resolveNodeMapLink`（マップ間リンク解決）、`collectBacklinks`（被リンク収集）、`collectBrokenMapLinks`（リンク切れ検出）が同じデータを使います。
   - `MapEditor` は全マップ検索かリンク切れ確認のダイアログを開いている間、または詳細パネルの「マップ間リンク」か「被リンク」を展開している間、`useCrossMapCorpus` に `enabled = true` を渡します。
   - すべて閉じているときは、保存モードにかかわらず `readableMaps` と `unreadableMaps` が両方とも空になります。メタデータも参照しません。
   - 保護モードで有効なときは、現在のマップだけを `readableMaps` に入れます。現在のマップ内でノードを検索し、被リンクを確認できます。他マップへのリンクは `protected-unavailable` として扱い、リンク切れ確認は開きません。無効時と保護モードでは、一覧の並べ替え、一覧とアーカイブ状態の文字列化、他マップの読み込みと合成を省きます。
   - 通常モードで有効になると、`readOtherMapsCorpus` が他マップを表示順に読み込みます。本文が未保存（`null`）なら空マップとして扱い、読めないマップは `unreadableMaps` に理由（`read-error` / `corrupt`）を残します。`composeCrossMapCorpus` は現在のマップを `readableMaps` の先頭に置き、各マップのアーカイブ状態を反映します。
   - 通常モードでは現在の ID と、表示順に並べた他マップの `id`・`name`・`updatedAt` を一覧キー（`otherMapsCorpusKey`）にします。キーとストレージが同じなら、現在のマップの編集や自動保存、お気に入りやアーカイブの変更だけで他マップの本文を読み直しません。
   - 通常モードですべて閉じてからいずれかを開くと、他マップの本文を読み直します。全マップ検索とリンク切れ確認では、別の機能を開いたままでもダイアログを開くたびに本文を読み直します。これにより、一覧の更新日時に表れない本文の変更を反映できます。
2. **他マップ・特定ノードへのジャンプ（`pendingMapNavigation.ts`・`page.tsx`・`MapEditor.tsx`）**:
   - 同一マップ内への移動は `MapEditor` の `navigateToLocalNode` が即座に実行します（アウトライン表示中も `returnToCanvas()` を通さず直接マップ表示と初期ズーム基準の解像度判定へ切り替え、必要な祖先展開と中央フォーカスを行う）。
   - 他マップへの移動は `Home` の `onSwitchToMapTarget` が保護モード拒否 → `library.switchMap(targetMapId)`（`flushCurrentSession()` による保存確定・競合拒否）を行い、成功かつノード指定ありのときのみ `PendingMapNodeNavigation`（`mapId`, `sessionNumber`, `nodeId`, `token`）を発行します。切替先 `MapEditor` は `useMapPersistence.hydrated` 完了後に 1 回限り消費して `navigateToLocalNode` を実行し、別の遷移・削除・保護モード移行が起きれば未消費要求を破棄します。
3. **独立メタデータ永続化（`mapLibraryMeta.ts`・`mapLibraryMetaStorage.ts`・`mapLibraryMetaActions.ts`・`mapLibraryMetaPersistence.ts`）**:
   - お気に入り・最終閲覧日時・フォルダー情報は `draw-my-map.library-meta.v1` に独立保存し、`useMapLibrary` の `PersistentLibraryState` に統合して `commitLibrary` 経由で `revisionRef` と同期します。
   - 破損時（`corrupt`）はマップ本体を保護モードへ落とさず明示操作「メタデータを初期化」で回復させ、読込不能時（`unavailable`）は初期化ボタンを出さずデータを保護します。
   - 一括バックアップ（`libraryBackupCodec.ts` / `libraryBackupExport.ts`）は `libraryMetaStatus === "ready"` 時に任意項目 `folders` / `mapMeta` を同梱し、追加復元（`libraryRestoreTransaction.ts`）は全マップ新 ID 採番後に `remapNodeMapLinks` でバックアップ内マップ同士の `mapLinks.targetMapId` を自動リマップし、本体確定後に `mergeLibraryMetaForRestore` でフォルダーを合流・上限超過分を未分類化してメタデータを保存します。
