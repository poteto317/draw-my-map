# OPML・CSV/TSV 交換（Phase 30・候補068・069）

[設計概要と依存関係に戻る](overview.md)

書き出しでは、`useMapEditorExport` が `resolveExchangeExportNodes` で対象を決め、マップ名とともに `useExchangeExport` へ渡します。表示中・選択の場合は `closeExportSubtree` で祖先を追加して親子関係を保ちます。ボタンを押すと、タグを含む対象ノードの値を控え、`encodeExchangeExport` を `import()` します。OPML は `opmlCodec`、CSV・TSV は書き出し専用の `csvTsvEncoder` が生成します。

取り込みでは、`MapEditor` が `useExchangeImport` に `selectedNodeId`・`documentRevision`・`insertForest`・`expandNodes` を渡します。`useExchangeImport` が追加先と成功通知を管理します。区切り文字の推定には `csvTsvCodec` の `defaultDelimiterFromFileName` を静的に参照し、プレビュー時に `parseExchangeContent` を読み込みます。CSV・TSV の列順は `csvTsvColumns` で読み書きともに共有します。

`MapEditorDockSlots.tsx` では、編集ドックの取り込み（`ExchangeImportControl`）、書き出し（`ExchangeExportControls`）、対象の選択（`ExportScopeControl`）を別々のスロットに割り当てます。取り込みを開くと `MapEditorImportDialogs` が `ExchangeImportDialog` を表示します。ダイアログを開いている間は `MapEditor` が編集ショートカットを停止します。取り込み成功と書き出し結果は別々の操作通知枠に表示します。Undo に記録するのは取り込み成功時の 1 回だけです。
