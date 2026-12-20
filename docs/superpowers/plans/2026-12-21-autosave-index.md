# #148 自動保存の一覧更新
## Global Constraints
同名設計書に従う。本体の競合検知、保存形式、公開セッションAPIと明示的な一覧操作は維持。将来のIndexedDB案は文書のみ。client でテスト先行、RED後に実装し関連 Jest と npm run typecheck で検証。
## Task 1 自動保存
- client/src/hooks/__tests__/mapLibrarySession.test.ts で単調時計を制御。初回・4999ms・5000msで本体読み書きと一覧書き込み・状態反映の回数を区別。抑制中の外部変更検出、一覧書き込み失敗後の再試行、新セッションも検証する。
- client/src/hooks/mapLibrarySession.ts のセッション内で一覧保存の成功時刻を持つ。本体保存後だけ経過判定し、5秒未満なら一覧生成前に saved を返す。タイマーなし。
- Interfaces: writeBody の結果と本体保存は従来どおり。更新日時だけセッション内で間引く。実装と対応テストを一緒にコミットする。
## Task 2 記録
Task 1 の結果を ROADMAP.md の現在地、該当項目、最終更新日に反映し、進行中のPhaseと次の未完了項目を確認。読み戻し廃止は未実装と区別する。親が client で npm run verify を実行する。
