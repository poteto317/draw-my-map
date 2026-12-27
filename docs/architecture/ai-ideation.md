# AIによる発想・整理支援（Phase 33・候補078・079・080・081）

[設計概要と依存関係に戻る](overview.md)

Phase 32 のダイアログと差分プレビューを **6 種の `AiAssistKind`** で再利用し、078–081 の構造提案を同じ確認・採否フローで適用します。082–084 は実装しません。

- `domain/aiAssist/aiStructureProposalApply.ts`: 構造提案の適用 `applyAiStructureProposals`（stale の再照合・merge → reparent → reorder → add の順）。
- `aiStructureProposal.ts`: 構造提案と適用結果の型（`AiStructureApplyOutcome` など）と、種類ごとの適用の順の表。順の表は適用と検証で共有。
- `aiAssistOutput.ts`: 出力検証（`validateChildCandidatesOutput` など）。サーバーとクライアントで共有。分類・並べ替えの検証だけは、提案を仮に適用しながら確かめるので `aiClassifyReorderValidation.ts` に置く。
- `aiProposal.ts` / `AiProposalReviewList`: 提案 kind の拡張（`add-child`・`add-sibling`・`reparent`・`reorder-siblings`・`merge-pair`）と表示差し替え。
- `server/aiAssist/aiAssistTasks.ts`: `CHILD_CANDIDATES_TASK` など 4 タスクと `aiAssistPrompt.ts` の課題別メッセージ・JSON スキーマ。
- `app/api/ai-assist/{child-candidates,classify-reorder,duplicates,missing-perspectives}/route.ts`
- `services/aiAssist/aiAssistClient.ts`: `requestChildCandidates` など 4 関数を追加。
- `hooks/useAiAssistDialog.ts`: kind に応じた POST 分岐。構造 kind は `applyAiStructureProposals`、属性 kind は既存の `applyAiProposals`。
- `hooks/useNodes.ts`: `applyAiStructureProposals` を公開（実装は `useAiProposalActions.ts`。`applyStateChange` 1 回・ブロック時 `rejected`）。
- `MapEditor` / `AiAssistSection`: 右パネル 4 ボタンと `childEntry`・`classifyEntry`・`duplicatesEntry`・`perspectivesEntry`。コマンドパレット 4 件（`COMMAND_CATALOG`）。関連線／グループ選択中は `nodeOpsBlockedByCanvasSelection` と入口可否で AI 節を抑止。
