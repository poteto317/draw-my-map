# OPML・CSV/TSV 交換（Phase 30・候補068・069）

[設計概要と依存関係に戻る](overview.md)

`domain/exchange/` に `opmlCodec`・`csvTsvCodec`・`parseExchangeContent`・`exchangePreview`・`exchangeMessages` を置き、書き出しは `domain/exportScope/closeExportSubtree.ts` と `resolveExchangeExportNodes.ts` が JSON／Markdown 経路と分離して祖先閉包した `Node[]` を codec へ渡します。`useExchangeExport`（祖先を足したノード・マップ名）は `useMapEditorExport` が、`useExchangeImport`（`insertForest`・追加先・成功通知）は `MapEditor` が配線します。`MapEditor` は `ExchangeExportControls` と `ExchangeImportControl` / `ExchangeImportDialog` をヘッダーへ載せます。`editorShortcutsEnabled` は `exchangeImport.screen === "closed"` を OutlineImport と同積に含めます。取り込み成功・書き出し結果はそれぞれ専用の操作通知枠に出し、Undo は取り込み成功の 1 回のみです。
