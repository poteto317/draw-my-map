# #162 層の依存方向を守る
docs/architecture/overview.md §2.2 の8層の本体コードを ESLint のエラーで検査。行が参照元。テストとテスト専用基盤を除く。同層と表の○を許可し、App→Server は Route Handler のみ、App→Services と App→Domain は脚注の app/page.tsx の対象に限定する。△は明記された3組の型参照のみ（MapSvgDocument、NodeSearchMatch、ShellNotice）。×は禁止。@/ と相対パスの静的 import・再エクスポート・文字列リテラルの動的 import・require・型参照を扱う。実際の設定を読み込んで許可・違反例と本体 lint を検証する。
D1・R2・外部通信タイムアウトを Server に移す。学習とツアーの処理は Domain に移し、共用型は Types に置く。STTの既定通信処理は呼び出し側から注入。Hooks が参照する表示範囲などの純粋な計算は Domain、DOM依存処理・ショートカット等は Hooks に置き、UIとの共有型を分離。Appの共有・共同編集画面の実装はUI等の適切な層に移し、ルートを保持する。動作・外部API・保存形式は変更しない。既存のテスト・モック・参照文書を追従させ、client の npm run verify を通す。
Hooks は src/hooks に加え components/map/use*.ts と components/map/pixi/usePixiApplication.ts を含む。描画・ジェスチャーなど Hooks の必要とする Pixi 実装は Services 等の適切な層に置き、UI の画面コンポーネントとの逆依存を残さない。
