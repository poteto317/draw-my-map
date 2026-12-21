# 確認して適用するAI支援（Phase 32・候補075・076・077）

[設計概要と依存関係に戻る](overview.md)

AI（Claude API・OpenAI API）に枝の要約と重要度を提案させ、利用者が変更ごとに採否を選んだものだけを 1 回の Undo で適用します。AI を呼ぶのはサーバーの API ルートだけで、提案・採否は保存しません（保存形式は V3 のまま）。

- `domain/aiAssist/`（React・SDK・`fetch` に依存しない純粋関数。ブラウザとサーバーの両方が使う）
  - `aiBranchInput.ts`: 送る入力の組み立て（`buildAiBranchInput`。先行順・隠れたノードも含む・抜粋 `excerptText`・上限）、指紋（`aiBranchInputFingerprint`）、サーバー側の本文の検証（`validateAiBranchInput`）、重要度の対象 ID（`importanceTargetIds`）。
  - `aiAssistOutput.ts`: AI の出力の検証と正規化（`validateBranchSummaryOutput`・`validateImportanceOutput`）。サーバーは返す前、クライアントは受け取った後に同じ関数を使う。
  - `aiProposal.ts`: 075 の共通の基盤。提案の型と作り方、メモの計画（`planNoteFromSummary`）、古さの判定（`findStaleAiProposals`）、適用（`applyAiProposals`。1 件でも古ければ何も返さない）。
  - `aiAssistEntryAvailability.ts`: 入口の可否と理由（`resolveAiAssistEntryAvailability`・`AI_ASSIST_ENTRY_MESSAGES`）。右パネル・コマンドパレット・確認画面の作り直しが同じ判定を使う。
- `server/requestOrigin.ts`: イラスト生成・AI 支援・音声認識の送信元を確認する。追加の許可先は API ごとに設定する。
- `server/aiAssist/`: 共通インターフェース `AiTextGenerator` と誤りの型 `AiAssistError`、提供元をまたいで同じ HTTP ステータスから誤りの種類への写像 `aiAssistErrorKindFromStatus`（`aiTextGenerator.ts`。SDK の誤りのクラスの判定は各アダプタに残す）、環境変数の読み取りと提供元の選択（`aiAssistConfig.ts`）、2 つのアダプタ（`anthropicTextGenerator.ts`・`openaiTextGenerator.ts`）、設定からアダプタを選ぶ配線（`createAiTextGenerator.ts`）、プロンプトと区切りタグの無害化・JSON スキーマ（`aiAssistPrompt.ts`）、課題の定義（`aiAssistTasks.ts`）、共通のハンドラと状態のハンドラ（`handleAiAssistRequest.ts`）。SDK（`@anthropic-ai/sdk`・`openai`）を import するのは 2 つのアダプタだけで、`server/aiAssist` の外から import しないことを `sdkImportBoundary.test.ts` で検査する。
- `app/api/ai-assist/{status,branch-summary,importance}/route.ts`: `env: process.env` と（POST の 2 ルートは）`createAiTextGenerator` をハンドラへ渡すだけ。
- `services/aiAssist/aiAssistClient.ts`: ブラウザ側の通信（`fetchAiAssistStatus`・`requestBranchSummary`・`requestImportanceSuggestions`）、誤りの種類と文言（`describeAiAssistError`）、150 秒の打ち切り。応答はドメインの関数で検証し直す。
- `hooks/`: `aiAssistDialogState.ts`（ダイアログの状態遷移の純関数）、`aiAssistSendPlan.ts`（送信の計画＝最新の状態からの入力の作り直しと確認画面の値、提案の組み立て）、`aiAssistDialogView.ts`（画面に渡す表示用の値の純関数）、`useAiAssistDialog.ts`（状態（useState と aiAssistDialogState の遷移関数）・`AbortController`・ref による多重送信の防止・マップ ID と `documentRevision` の監視・適用と成功時だけの通知）、`useAiAssistFocusReturn.ts`（閉じた後のフォーカスの戻し。右パネルの 2 つのボタンの ref を作って返し、右パネルから開いたときはそのボタン（無効ならキャンバス）、パレットから開いたときはキャンバス（アウトライン表示では選択行など）へ `useLayoutEffect` で当てる）。`useNodes.applyAiProposals` が最新の状態で再照合し、`applyNonStructuralChange` を 1 回だけ呼ぶ（1 回の Undo）。
- `components/layout/`: `AiAssistSection`（右パネル「AI支援」の節。`NodeDetailPanel` の必須 props `aiAssist`）、`AiAssistDialog`（確認・生成中・誤り・提案の各画面）、`AiProposalReviewList`（075 の共通の差分プレビューと採否。種類ごとの「現在の値」「提案」の表示だけを差し替える）。コマンドパレットの 2 件は `domain/commands/*` と `commandPaletteCoreDispatch.ts`。

依存の向きは components → hooks → services / domain、server → domain です。domain は server・services・React を import しません。`MapEditor` は `editorShortcutsEnabled` の積に `aiAssist.screen === "closed"` を加え、ダイアログの表示中は根を `inert` にして編集のショートカット（Undo / Redo を含む）を止めます。閉じたときは `useAiAssistFocusReturn` が入口のボタン（パレットから開いたときはキャンバス）へフォーカスを戻します。コマンドパレットの可否と理由は `aiAssist.summaryEntry`・`importanceEntry` から直接作ります。
