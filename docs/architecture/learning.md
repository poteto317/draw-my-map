# 学習と復習（Phase 35・候補088・089）

[設計概要と依存関係に戻る](overview.md)

文書級 `learn`（`types/mapLearn.ts` の `MapLearnState`）は開示済みノード ID と復習カードを V3 JSON・`localStorage` に載せます。学習モードのオン／オフは `useMapLearnMode` のメモリ `learningActive` のみで、永続化しません。`mapDocumentDecoder` / `mapDocumentEncoder` と `mapDocumentState` の投影は `tour` と同型で往復し、`mapHistory` / `mapConflict` の equal に接続します。開示・進捗リセット・カード全置換は `domain/map/mapLearnMode.ts` と `useMapLearnActions` が `useNodes` の `applyStateChange` で 1 Undo に載せます。ラベル表示は `resolveLearnLabelDisplay` が学習中かつ未開示のときだけプレースホルダにし、幅は実ラベルを `renderMapNodes` と `OutlineEditor` が使います。復習カード生成は `domain/map/mapReviewCards.ts` の `generateReviewCards`（決定的・最大 50）。`LearnReviewCardsPanel` と `useMapLearnMode` がパネル開閉・表裏・前後（非 Undo）を担当します。`MapEditor` は `LearnModeControl` と `editorShortcutsEnabled` に `!learningActive` を積み、プレゼン再生（`usePresentationPlayback`）と相互排他します。新規マップ・別名保存・テンプレ新規・枝切り出し先では `mapDocumentOptionsForNewMap` / `omitLearnFromMapDocument` が `learn` を落とします。
