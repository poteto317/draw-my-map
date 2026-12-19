# 認証基盤の移行判断の実装計画

**Goal:** #126 の結論と再評価の条件を残す。
**Architecture:** 既存の技術文書と同じディレクトリに判断記録を独立させ、ロードマップから参照する。
**Tech Stack:** Markdown、npm
**Spec:** docs/superpowers/specs/2026-12-19-auth-decision.md

## Global Constraints
サブエージェント駆動。変更は日本語の文書のみ。L-1599 に沿い監査範囲と実行環境を明記する。認証の設定・依存・利用者データは変更しない。レビュー後に親が設計、判断記録、進捗を分けてコミットする。

## Review Focus
Google sub とアプリ内部 ID の混同、将来の保守の断定、移行に伴う再ログイン、監査範囲、調査日の明記を確認する。

### Task 1: 判断記録
- [x] client/src と client/jest.setup.ts の参照数、client/src/auth.ts、server の依存生成、SECURITY.md と D1 の識別子を照合する。
- [x] docs/architecture/auth-decision.md を作成し、設計の全要件、上流の根拠リンク、現状維持のリスクと移行コスト、再評価条件を記載する。
- [x] package-lock.json の版、参照数、監査コマンド、一次資料と照合する。コード変更なしのため動作テスト追加はない。
**Interfaces:** docs/architecture/auth-decision.md

### Task 2: 進捗記録
- [x] ROADMAP.md 現在地に #126 の判断と上記ファイルへのリンクを追記し、日付を確認する。Phase の状態は保つ。
- [x] リンク先の存在と git diff --check を確認する。
