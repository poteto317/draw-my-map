# 1. App / Routing Layer (`src/app/`)

[設計概要と依存関係に戻る](overview.md)

- **責務**: Next.js App Router のエントリポイント、グローバルレイアウト、グローバルスタイル、および API Route Handler。
- **構成ファイル**:
  - `src/app/layout.tsx`: HTML シェル、Geist フォント設定、メタデータ定義。
  - `src/app/page.tsx`: シェル（`Home`）。アンマウントされない最上位で、`useMapLibrary`（マップの一覧・起動の判定・作成・切り替え・名前変更・削除・枝の別マップへの移動・お気に入り／最近使用／フォルダーメタデータ管理）、`useMapLibraryDialogState`（ダイアログの画面・一覧タブとフォルダー絞り込み状態・フォーカスの戻し先）、および `usePendingMapNavigation`（他マップ特定ノードへの遷移要求 `pendingNavigation`・`switchToMapTarget`・`consumePendingNavigation`・`clearPendingNavigation`。他遷移や保護モード移行で自動破棄）を持ち、`MapLibraryNoticeRegion`、`MapEditor`（`key={現在のマップの id}:{storageMode}`。同じ id のまま保護モードへ移るときも原本を読み直す）、`MapLibraryDialog` を描画する。マップ一覧から `BrokenMapLinksDialog` を起動する `brokenLinksDialogRequest` / `onBrokenLinksDialogClosed` もここで調停する。ダイアログ内のマウスのクリックの時刻を ref（`dialogMouseClickedAtRef`）に控え、`MapEditor` を通して `MapStage` へ渡す（再マウントをまたいで引き継ぐため、シェルが持つ）。`useMapLibrary` へ渡す既定の依存（`getBrowserMapLibraryStorage`、`generateMapId`、`now`）をここで組み立てる。再マウントの後は、新しいヘッダーのボタンの `ref` がつながった後の `useLayoutEffect` で、ダイアログの戻し先へフォーカスする。
  - `src/app/globals.css`: Tailwind CSS v4 インポートおよびカラースキーム（ライト/ダーク）変数定義。
  - `src/app/favicon.ico`: アプリケーションアイコン。
  - `src/app/api/illustrations/route.ts`: イラスト生成 API エンドポイント（`POST /api/illustrations`, `dynamic = "force-dynamic"`）。処理は持たず、`process.env` と本物の Cloudflare の実装（`createCloudflareTranslator`・`createCloudflareImageGenerator`）を `handleIllustrationRequest` へ渡す配線だけを行う。
- **依存可能レイヤー**: UI (Components), Hooks, Services（`page.tsx` が `useMapLibrary` の既定の依存として `getBrowserMapLibraryStorage` と `generateMapId` を渡すためだけ）, Server (Route Handler のみ), Config, Types。Domain は `import type` と空メタデータ既定値（`createEmptyMapLibraryMeta`）だけ
