# 音声・タブレット・狭幅（Phase 36・候補090・091・092）

[設計概要と依存関係に戻る](overview.md)

音声の聞き取り状態は `useMapEditorVoice`／`useVoiceInput` のメモリ `listening` のみで、JSON には載りません。開始可否と構造編集の拒否は `domain/map/mapVoiceGuards.ts` が学習・プレゼン・選択形（`MapCanvasSelection`）と併せて先頭一本化します。確定テキストの取込は既存 `insertForest` に委譲し、コマンド可否は `resolveCommandAvailability` と `buildCommandAvailabilityContext` に `voiceListening` 等を載せます。タッチは `MapStage` 側でヒット拡大と長押しコンテキストを `pointerType === "touch"` に限定し、ピンチ／ダイアログ閉鎖窓は既存 coordinator と `dialogMouseClickedAtRef` を共有します。狭幅は `domain/view/narrowViewport.ts` の `NARROW_VIEWPORT_MAX_PX` と `useNarrowViewport` が `matchMedia` を購読し、`MapEditor` の `viewMode` 既定（アウトライン優先）と `userChoseMapOnNarrow` を `mapId` 再マウントでリセットします。
