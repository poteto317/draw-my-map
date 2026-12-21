# プレゼンテーションと案内（Phase 31・候補072・073）

[設計概要と依存関係に戻る](overview.md)

文書級 `tour`（`types/mapTour.ts` の `MapTour`）は `MapViewSnapshot` のステップ列と任意キャプションを V3 JSON・`localStorage` に載せます。`mapDocumentDecoder` / `mapDocumentEncoder` と `mapDocumentState` の投影が `relations` / `groups` と同型で往復し、`mapHistory` / `mapConflict` の equal に接続します。編集は `domain/map/mapTourMutation.ts` と `useMapTourActions` が `useNodes` の文書変更として 1 Undo に載せ、`useMapTourEditor` がダイアログ状態（`tourEditor.screen`）を持ちます。再生はメモリ専用の `usePresentationPlayback`（`presentation.screen`）が開始直前の表示を保持し、`useMapViewNavigation.applyView` で各ステップを適用します（第2引数なし＝閲覧履歴に載せない）。`MapEditor` は `TourEditorControl` / `PresentationStartControl` / `PresentationPlaybackBar` をヘッダーとマップ上に配線し、`editorShortcutsEnabled` に `tourEditor.screen` / `presentation.screen` を積みます。再生中は根 `inert` を付けず編集ショートカットのみ停止し、パン・ズームと再生バー操作を可能にします。新規マップ・別名保存・テンプレ新規・枝切り出し先では `mapDocumentOptionsForNewMap` が `tour` を落とします。
