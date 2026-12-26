# Windows テストとアウトライン表示の修正計画

[設計](../specs/2026-12-26-windows-tests-outline.md) に従い、Node.js 24、Jest、Next.js の本番ビルドで検証する。

## Global Constraints

サブエージェントが順番に担当する。各タスクで仕様・品質を別々にレビューする。テストを先に書き RED を確認する。手順書、API、保存形式、コンパイラ設定を変更しない。コミットはフローの検証後に責務ごとに分ける。

## Task 1　Windows の共有テスト

- [ ] client/src/server/share/testing/sqliteShareD1.ts を使うテストに LF と CRLF の SQL フェンスを読み取れるケースを追加する。client/src/app/api/share/__tests__/mutationRoutes.test.ts では両方の区切りを含む例をテストする。Windows で失敗を確認する。
- [ ] 前者ではフェンス直後の改行に CR を許容する（L-013）。後者では相対パスの区切りを / に統一して抽出・除外・URL に使い、読み込みは join する。26件と全拒否条件を保持する（L-8062）。
- [ ] client で npm test -- --runInBand shareNotificationStore sqliteShareD1 mutationRoutes を実行し成功を確認する。DDL と経路検証は別々にコミットする。

Interfaces　createSqliteShareD1(tables) の契約は不変。後続の UI への依存なし。

## Task 2　アウトライン行

- [ ] docs/testing/browser-test-cases.md の V に本番で空とノード1件の初回表示、選択、ダブルクリック編集、確定、マップ復帰の回帰手順を追加する。修正前の本番で1件のとき actions 参照エラーを確認する。client/src/components/outline/__tests__/OutlineEditor.test.tsx に再描画後の最新操作を検査するテストを追加する。
- [ ] client/src/components/outline/OutlineEditor.tsx で行に安定したイベント取得関数を渡し、操作時に最新のコミット済みイベントを参照する。useLayoutEffect 同期を保ち、描画中の ref 更新を避ける（L-521）。行の仮想化と操作制限を維持する。
- [ ] client で npm test -- --runInBand OutlineEditor を通し、npm run verify 後の本番ビルドで回帰手順を再実行する。UI と検証をまとめてコミットする。

Interfaces　OutlineEditorProps は変更しない。タスク1とは独立。

## Task 3　進捗の記録

- [ ] ROADMAP.md の現在地と最終更新を実態に合わせ、docs/roadmap-history.md に過去の現在地の未記録分を重複なく移す。進行中の Phase、次の項目、履歴リンクは残す。未実装項目にチェックしない。
- [ ] git diff --check と client の npm run verify が成功し、タスク1・2の実装と記載が一致することを確認する。文書は独立してコミットする。

Interfaces　タスク1・2の修正内容を参照する。
