# システムアーキテクチャ設計書

Draw My Map のシステム全体アーキテクチャ、レイヤード設計、2D WebGL/Canvas（Pixi.js）と React 19（DOM）の協調レンダリングモデル、状態管理、およびテスト設計に関する仕様書です。

---

## 1. アーキテクチャ概要

### 1.1 システム方針

Draw My Map は、思考の整理・アイデア発想を直感的に支援する**ブラウザ完結型シングルページ・マインドマップアプリケーション**（SPA）です。

- **ローカルファースト & クライアント完結**: マップデータ（ノードツリー、配置座標、重要度、レイアウトモード）はすべてブラウザ上の React 状態および `localStorage` で安全に保持・管理され（Phase 12 から、名前を付けた複数のマップを一覧のインデックスとマップごとの本体に分けて保存）、外部データベースへの認証や接続なしにオフラインでも動作します。JSON ファイルとしてのエクスポート/インポート、SVG/PNG 形式の画像書き出し、OPML/CSV/TSV による他ツールとのデータ交換もすべてクライアントサイドで処理されます。共有（Phase 37）でも編集の正本はローカルのままです。共同編集（Phase 39）は**セッション中だけ** Durable Object 上の Yjs を正本にし、終了後は再び localStorage へ戻します。
- **軽量サーバーサイド連携（BFF / Route Handler）**: Next.js App Router の Route Handler 経由で、(1) AI イラスト生成（`POST /api/illustrations` → Cloudflare Workers AI）、(2) AI 支援（`/api/ai-assist/*`）、(3) 共有（Auth.js Google・`/api/share/*` → Cloudflare D1／R2）、(4) 共同編集（`/api/collab/*` → 短命チケット発行・セッション管理、Yjs 同期は Durable Object）を扱います。API キー・OAuth 秘密・共有／共同編集用資格情報はサーバーサイドでのみ保持されます。

```mermaid
graph TD
    subgraph Browser ["Web ブラウザ (クライアント)"]
        direction TB
        subgraph ReactApp ["React 19 / Next.js SPA"]
            UI["UI Layer (DOM / Layout Controls)"]
            State["State & Coordination Layer (Hooks)"]
            Services["Services Layer (Storage / Export / API Client)"]
            Domain["Domain Layer (Layout / Tree / Search / Math / Codec)"]
            PixiApp["Pixi.js 8 (2D WebGL / Canvas Stage)"]
            ShareViewer["Share Viewer (/share/token)"]
            CollabEditor["Collab Editor (/collab/token)"]
        end
        LocalStorage[("localStorage<br/>(maps / library-meta /<br/>share-local-meta.v1)")]
        FileIO["File System<br/>(JSON / PNG / SVG / OPML / CSV / TSV)"]
        YjsClient["Yjs doc + awareness"]
    end

    subgraph Server ["Next.js Server (Route Handler)"]
        Illustrations["POST /api/illustrations"]
        ShareAPI["/api/share/* + Auth.js"]
        CollabAPI["/api/collab/* + Auth.js"]
        ServerDomain["Server Logic"]
    end

    subgraph Cloudflare ["Cloudflare"]
        TranslationModel["Workers AI 翻訳・画像"]
        D1[("D1 共有・セッション メタ")]
        R2[("R2 スナップショット")]
        CollabDO["Durable Object Collab Room"]
    end

    UI --> State
    State --> Domain
    State --> Services
    State --> PixiApp
    Services --> LocalStorage
    Services --> FileIO
    Services -->|HTTP| Illustrations
    Services -->|HTTP| ShareAPI
    Services -->|HTTP| CollabAPI
    ShareViewer -->|token| ShareAPI
    CollabEditor --> YjsClient
    UI --> YjsClient
    YjsClient -->|WebSocket + ticket| CollabDO

    Illustrations --> ServerDomain
    ShareAPI --> ServerDomain
    CollabAPI --> ServerDomain
    ServerDomain -->|REST| TranslationModel
    ServerDomain -->|HTTP| D1
    ServerDomain -->|S3 互換| R2
    ServerDomain -->|seed / export| CollabDO
```

### 1.2 レイヤードアーキテクチャの採用理由と単一責任原則（SRP）

マインドマップアプリケーションは、以下のような多岐にわたる関心事が混在しやすい特性を持ちます：
1. **複雑なグラフ構造・ツリー演算**: 循環参照の防止、部分木のトラバース、ノード階層に応じた自動レイアウト計算。
2. **高速・大量のグラフィックス描画**: 数百ノードや曲線の 60fps スムーズなパン・ズーム、Tween アニメーション。
3. **リッチなユーザー操作**: キーボードショートカット、ドラッグ移動、Shift+ドラッグ接続、ピンチズーム、インラインテキスト入力。
4. **外部システム連携**: ブラウザ API、ファイル入出力、AI API 通信。

これらが単一のコンポーネントやフックに混在すると、描画パフォーマンスの低下やテスト困難性、保守性の破綻を招きます。  
Draw My Map では**単一責任原則（Single Responsibility Principle: SRP）**を徹底し、関心事ごとに厳密に分離された**レイヤードアーキテクチャ**を採用しています。

- **ドメイン知識の純粋化**: 配置幾何計算やツリー操作、JSON スキーマ検証などは一切の UI・フレームワーク・ブラウザ API に依存しない純粋関数として記述され、100% 独立してユニットテスト可能です。
- **副作用の隔離**: Canvas のピクセル操作や `localStorage`、ネットワーク通信などの副作用は Services 層にカプセル化されます。
- **宣言的調停**: React フックは状態の保持とドメイン関数・サービス関数の呼び出しの調停のみを担い、複雑なビジネス計算自体は持ちません。

### 1.3 技術スタックとコンパイラ・ビルド設定

| カテゴリ | 採用技術・バージョン | 設定・構成の特徴 |
| :--- | :--- | :--- |
| **アプリケーション基盤** | **Next.js 16.5.3** (App Router) | クライアント SPA + Route Handler（イラスト・AI 支援・共有・共同編集） |
| **所有者認証** | **Auth.js / next-auth**（Google。exact pin。版は `client/package.json`、方針は `SECURITY.md`） | 共有・共同編集の所有者／参加者識別。未ログインでもローカル編集可 |
| **共同編集同期** | **Yjs** + **Cloudflare Durable Objects**（`collab-worker/`） | セッション中のみ DO 上の Yjs 正本。WS は短命チケット検証後 |
| **UI ランタイム** | **React 19.2.3** (`react`, `react-dom`) | 宣言的 DOM レンダリング、カスタムフックによる状態管理 |
| **Markdown 表示** | **`react-markdown` ^10.1.0** + **`remark-gfm` ^4.0.1** | 詳細メモの安全な Markdown（CommonMark + GFM）プレビュー描画（`rehype-raw` 不使用） |
| **React Compiler** | **`babel-plugin-react-compiler` 1.0.0** | `client/next.config.ts` にて **`reactCompiler: true`** を有効化。ビルド時の自動メモ化により不要な再レンダリングを最適化 |
| **2D グラフィックス** | **Pixi.js ^8.16.0** (`pixi.js`) | WebGL / Canvas による高速シーンツリー描画、ビューポート変換、Tween 制御 |
| **スタイリング** | **Tailwind CSS v4** (`@tailwindcss/postcss`, `@tailwindcss/cli`) | `src/app/globals.css` ベース、ライト / ダークモード対応 |
| **型システム** | **TypeScript ^5** | `client/tsconfig.json`: `target: "ES2017"`, `strict: true`, `module: "esnext"`, `moduleResolution: "bundler"`, `isolatedModules: true`, `jsx: "react-jsx"`, パスエイリアス `"@/*": ["./src/*"]` |
| **テスト・品質保証** | **Jest ^30.2.0** + **Testing Library** (`@testing-library/react` ^16.3.2, `@testing-library/jest-dom` ^6.9.1) + **ESLint ^9** | `client/jest.config.ts` (`jest-environment-jsdom`)、`client/jest.setup.ts` |

---

## 2. レイヤードアーキテクチャ詳細

システムのディレクトリ構造は、責務に応じて以下の 8 レイヤー（および横断テスト基盤 `src/testing/`）に階層化されています。依存関係は**上位レイヤーから下位レイヤーへの単方向**に限定され、逆方向の依存や循環依存は厳格に禁止されています。

```text
client/src/
├── app/             # 1. App / Routing Layer (Next.js App Router ページ & Route Handler)
├── components/      # 2. UI Layer (Layout DOM & Map Canvas Wrapper / Pixi Renderer / Outline Editor)
│   ├── layout/      #    ヘッダー、セレクター、通知、右サイドパネル等の HTML/DOM コンポーネント
│   ├── map/         #    Pixi.js ステージ、ジェスチャー制御、DOM オーバーレイ、ステージ用テストハーネス
│   │   ├── pixi/    #    usePixiApplication（Hooks）
│   │   └── testing/ #    MapStage 統合テスト用ランタイム & 自動レイアウト統合ハーネス & 兄弟の順序・階層のショートカットの target の要素の補助
│   ├── outline/     #    アウトラインエディタ・ツールバー等のアウトライン UI コンポーネント
│   ├── share/       #    閲覧専用シェル（ShareViewer / ShareMapView / ShareOutlineView）
│   ├── collab/      #    共同編集参加画面
│   └── auth/        #    AuthSessionProvider 等
├── hooks/           # 3. Application State & Coordination Layer (カスタムフック)
├── services/        # 4. Application Services Layer (ブラウザ API・副作用の抽象化)
│   ├── illustration/  # イラスト生成通信・サムネイル生成
│   ├── imageExport/   # PNG/SVG 画像エクスポート
│   ├── outlineExport/ # Markdown/テキスト等のアウトライン書き出し
│   ├── exchange/      # OPML・CSV/TSV のテキストダウンロード
│   ├── download/      # Blob のファイルダウンロード（書き出しとバックアップで共用）
│   ├── persistence/   # ストレージ・ファイル永続化・バックアップ復元・共有ローカルメタ
│   ├── share/         # 共有 API クライアント
│   ├── pixi/          # シーン描画・ジェスチャー・Tween・テストハーネス
│   └── collab/        # Yjs 接続・ドキュメントセッション・presence 橋渡し
├── domain/          # 5. Domain Layer (純粋ビジネスロジック・幾何演算・スキーマ検証)
│   └── collab/        # MapDocument ↔ Yjs codec・共同編集ガード・文言
├── server/          # 6. Server Layer (イラスト / AI 支援 / 共有 / 共同編集 API、CSP 違反の受信)
│   ├── common/        # D1・R2 HTTP クライアント、外部通信のタイムアウト、共有設定、固定窓レート制限、本文読み取り、セッションの取り出し、ストアの例外の扱い
│   └── share/         # 共有 API 処理、共有用の制限とキー、通知メール設定、公開 origin
├── config/          # 7. Config & Constants Layer (アプリケーション共通定数)
├── types/           # 8. Shared Types & Interfaces (TypeScript 型定義)
├── proxy.ts         # 画面の応答に Content-Security-Policy-Report-Only を付ける Proxy (Next.js)
└── testing/         # 共通テストヘルパー・フィクスチャ (createTestNode, createTestMapHistoryLease, jpegFixture, createTestStorageSession, mapLibraryTestStorage)
```

### 2.1 各レイヤーの責務と構成

- [ルーティング](app.md)（[実装](../../client/src/app/)）
- [UI](components.md)（[実装](../../client/src/components/)）
- [フック](hooks.md)（[実装](../../client/src/hooks/)）
- [サービス](services.md)（[実装](../../client/src/services/)）
- [ドメイン](domain.md)（[実装](../../client/src/domain/)）
- [サーバー](server.md)（[実装](../../client/src/server/)）
- [設定と定数](config.md)（[実装](../../client/src/config/)）
- [型定義](types.md)（[実装](../../client/src/types/)）

---

### 2.2 レイヤー間依存関係図・マトリックス

`client` の `npm run lint` は、本体コードの静的 import、再エクスポート、文字列リテラルの動的 import と require、型参照を下表に照らして検査します（#162）。相対パスと `@/` の両方が対象です。`src/hooks/` に加えて `components/map/use*.ts` と `components/map/pixi/usePixiApplication.ts` を Hooks として扱います。テストとテスト基盤は対象外です。

共有・共同編集のルートからは `components/share/ShareViewerPage.tsx` と `components/collab/CollabEditorPage.tsx` を利用します。学習とツアーの型は `types/`、処理は `domain/map/` に置きます。`domain/voice/serverSttSession.ts` が使う音声認識の通信処理は Hooks から注入します。

```mermaid
flowchart TD
    App["App / Routing Layer<br/>(src/app/)"]
    UI["UI Layer (Components)<br/>(src/components/)"]
    Hooks["State & Coordination Layer (Hooks)<br/>(src/hooks/, src/components/map/use*.ts)"]
    Services["Application Services Layer<br/>(src/services/)"]
    Domain["Domain Layer<br/>(src/domain/)"]
    Server["Server Layer<br/>(src/server/)"]
    Config["Config & Constants<br/>(src/config/)"]
    Types["Types Layer<br/>(src/types/)"]

    App --> UI
    App --> Hooks
    App --> Services
    App --> Domain
    App --> Server
    App --> Config
    App --> Types

    UI --> Hooks
    UI --> Services
    UI --> Domain
    UI --> Config
    UI --> Types

    Hooks --> Services
    Hooks --> Domain
    Hooks --> Config
    Hooks --> Types

    Services --> Domain
    Services --> Config
    Services --> Types

    Server --> Domain
    Server --> Config
    Server --> Types

    Domain --> Config
    Domain --> Types

    Config --> Types
```

#### 依存関係マトリックス

| 参照元 \ 参照先 | App | UI | Hooks | Services | Domain | Server | Config | Types |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **App** | - | ○ | ○ | ○ | ○ | ○ | ○ | ○ |
| **UI** | × | - | ○ | ○ | ○ | × | ○ | ○ |
| **Hooks** | × | △ | - | ○ | ○ | × | ○ | ○ |
| **Services** | × | × | × | - | ○ | × | ○ | ○ |
| **Server** | × | × | × | × | ○ | - | ○ | ○ |
| **Domain** | × | × | × | × | - | × | ○ | ○ |
| **Config** | × | × | × | × | × | × | - | ○ |
| **Types** | × | × | × | × | △ | × | × | - |

*(○: 依存許可, △: `import type`（コンパイル時型参照）のみ許可［`types/mapImageExport.ts` → `domain/imageExport/mapSvgDocument.ts`、`types/nodeSearch.ts` → `domain/search/nodeLabelSearch.ts`、`hooks/useMapLibraryDialogState.ts` → `components/layout/MapLibraryNoticeRegion.tsx`（`ShellNotice`）］, ×: 依存禁止, -: 同一レイヤー。App → Services は、`page.tsx` が `useMapLibrary` の既定の依存（`getBrowserMapLibraryStorage`、`generateMapId`）を渡すためだけに使い、App → Domain は `page.tsx` の型参照（`MapIndexEntry`・`MapLibraryMetaV1`・`MapTrashEntry`）および空メタデータ既定値（`createEmptyMapLibraryMeta`）の取得にだけ使う)*

---

## 横断的な設計

- [協調レンダリングとジェスチャー](rendering.md)
- [状態管理とデータフロー](state.md)
- [テスト設計と品質保証](testing.md)

## 機能別の設計

- [アウトライン編集と書き出し](outline.md)
- [OPML・CSV/TSV交換](exchange.md)
- [プレゼンテーションと案内](presentation.md)
- [AI提案の確認と適用](ai-review.md)
- [音声・タブレット・狭幅](voice-mobile.md)
- [共有と閲覧公開](sharing.md)
- [コメントと変更通知](comments.md)
- [リアルタイム共同編集](collaboration.md)
- [CSPと違反の受信](csp.md)
- [学習と復習](learning.md)
- [AIによる発想・整理支援](ai-ideation.md)
- [複数マップの検索とリンク](cross-map.md)
