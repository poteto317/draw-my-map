# #153 共同編集の制限判定
## Global Constraints
同名設計書に従い既存の判定と文言を維持。clientでテスト先行、RED確認後に実装し、関連Jest・型検査・対象lintを実行。
## Task 1 一括導出と利用側
- src/domain/collab の単体テストで全種別と全セッション状態の組合せ、共有・公開・アウトライン出力の個別条件を固定する。
- collabGuards.ts に型で網羅を保証する resolveCollabEntryBlocks を追加し単一判定を再利用する。src/components/map/MapEditor.tsx の14か所を一括導出結果の参照に変更。公開コールバックと既存のref更新も確認し、単一判定の直接呼び出しが残らないことを確認する。
- Interfaces: Record<CollabBlockedEntry, string | null> を返す。単一判定APIを維持。ドメインとテスト、利用側を分けてコミットする。
## Task 2 記録
ROADMAP.md の現在地・該当項目に一括導出を記録。最終更新日・進行中Phase・次項目を確認。親がclientで npm run verify を実行する。
