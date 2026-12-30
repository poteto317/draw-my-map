# 3. Pixi.js (2D WebGL/Canvas) と React 19 (DOM) の協調レンダリングモデル

[設計概要と依存関係に戻る](overview.md)

Draw My Map のキャンバス描画とユーザーインタラクションは、**Pixi.js v8（WebGL/WebGPU レンダラー）**と **React 19（DOM レンダラー）**が緊密かつ整然と役割を分担するハイブリッドアーキテクチャによって実現されています。

## 3.1 ハイブリッド設計の役割分担

| 関心事 | 担当エンジン | 採用理由・技術的メリット |
| :--- | :--- | :--- |
| **マップ要素描画** (ノード、ベジェ曲線、イラスト) | **Pixi.js 8** (WebGL) | 数十〜数百個のノードや曲線を一括バッチ描画。GPU アクセラレーションによる 60fps の高速パン・ズーム・Tween アニメーション。 |
| **ビューポート変換** (パン・ズーム・ピンチ) | **Pixi.js** (Container Transform) | シーン全体の親コンテナ（`worldContainer`）の `position` と `scale` を書き換えるだけで瞬間的に追従（DOM リフローゼロ）。 |
| **テキストインライン編集** | **React DOM** (`<input>`) | 日本語 IME（変換候補ウィンドウ、未確定文字列入力）のネイティブ挙動の完全保証。アクセシビリティとモバイルキーボード対応。 |
| **コンテキストメニュー** | **React DOM** (`<div role="menu">`) | OS・ブラウザ標準のアクセシビリティツリーへの露出、キーボードフォーカス管理、Tailwind CSS スタイリング。 |
| **操作パネル / ツールバー** | **React DOM** (HTML/Tailwind) | レスポンシブ配置、ボタンの hover/active 状態、ARIA 属性、モーダル・トースト通知の表示。 |

---

## 3.2 Pixi Application のライフサイクル管理

Pixi.js の初期化と破棄は、`src/components/map/pixi/usePixiApplication.ts` カスタムフックによって React 19 のライフサイクルと完全に同期して管理されます。

エディターの初期チャンク（route `/`）からは、共同編集セッション（`createCollabDocumentSession`）、詳細メモの Markdown プレビュー（`NodeNoteMarkdown`）、交換形式の取り込みパーサ（`parseExchangeContent`）、AI・共有・コメント・取り込みの Dialog、印刷の `printMapSvg` を `import()` または `next/dynamic` で外します。書き出しのボタンとフック、対象範囲の計算、競合確認・公開確認・競合通知は静的に読み込みます。[書き出しのフック](hooks.md)はボタンを押したときに、画像と単体 HTML の生成、交換形式のエンコード、アウトラインの整形に必要な処理を `import()` します。

`pixi.js` は `preloadPixi` を `useLayoutEffect` で初期化より前に始め、初期化の `useEffect` は同じ Promise を待つ（レンダー中には呼ばない）。`preloadPixi` は `pixi.js/unsafe-eval` の読み込みも待つ（Pixi の eval を使う処理をポリフィルに置き換え、CSP で `'unsafe-eval'` を許さずに済むようにする。#119）。

1. **非同期初期化**:
   - 初期化の `useEffect` は `preloadPixi()` を待ち、SSR 時に `window` へ触れない。
   - `new Application()` を生成し、`app.init()` で親コンテナのサイズに自動リサイズ追従（`resizeTo: container`）、Retina ディスプレイ対応（`resolution: window.devicePixelRatio || 1`, `autoDensity: true`）、背景透過（`backgroundAlpha: 0`）を設定。
2. **DOM マウント**:
   - 生成された `createdApp.canvas` をコンテナ要素へ追加。
   - CSS スタイルとして `position: absolute`, `inset: 0px`, `touch-action: none` を適用し、ブラウザ既定のスクロールジェスチャーを遮断。
3. **確実なクリーンアップ**:
   - コンポーネントのアンマウント時、または React StrictMode による再マウント時に、進行中の初期化をキャンセル（`cancelled = true`）。
   - すでに初期化済みの場合は `app.destroy(true, { children: true, context: true })` を呼び出し、GPU メモリ、テクスチャ、WebGL コンテキストを完全に解放してメモリリークを防ぎます。

---

## 3.3 シーンツリー描画モデル

Pixi シーンの構築と React 状態の同期は `useRenderedMapScene.ts` および `renderMapScene.ts` で行われます。

```mermaid
graph TD
    subgraph PixiStage ["Pixi.js Application Stage"]
        Stage["app.stage"]
        WorldContainer["worldContainer (Container)<br/>position: (offsetX, offsetY), scale: (scale)"]
        EdgeContainer["Edge Graphics<br/>(Bezier Curves)"]
        NodeContainer1["Node Container #1<br/>- Rect Graphic<br/>- Text Label<br/>- Sprite (Illustration)"]
        NodeContainer2["Node Container #2<br/>..."]
        ReorderIndicator["Sibling Reorder Indicator<br/>(並べ替えのドラッグ中だけ。最前面)"]

        Stage --> WorldContainer
        WorldContainer --> EdgeContainer
        WorldContainer --> NodeContainer1
        WorldContainer --> NodeContainer2
        WorldContainer --> ReorderIndicator
    end
```

- **差分レンダリングの最適化**:
  - ノードの追加・削除・接続変更・ラベル変更などの変更があっても、シーン全体は作り直しません。`createMapSceneRenderer` が専用レイヤー（グループ・関連線・エッジ・ノード・在席マーカー・並べ替えの印・マーキー）を一度だけ作って保持し、変更のたびに差分だけを反映します。
  - ノードとエッジは `retainedLayer` 経由の保持レイヤー（`createRetainedMapNodes` / `createRetainedMapEdges`）が扱います。キーごとに描画の入力値を比べ、変わらない表示物はそのまま残し（ノードの座標だけの変更は `position` の更新のみ）、変わったものだけを作り直し、消えたものは destroy します。可視性ターゲットは構成が変わらない間は同じ Map を返します。
  - 関連線・グループ・在席マーカーなどの補助レイヤーは、それぞれの入力が変わったときだけ描き直します。マーキーは専用の `Graphics` を 1 つ再利用し、矩形が変わったときだけ `clear` して描き直します。
  - 単なる**パンやズーム（ビューポート変化）**の際は、ノードの再構築は行わず、既存の `worldContainer` の `position` と `scale` のみを `applyViewportTransform` で更新します。これにより、ズームやパンの操作中に不要なオブジェクト再生成が一切発生しません。
  - イラストの `Texture` を持つノードの描画入力には、自身のテクスチャ（`textures.get(node.illustration)` の値）が入ります。テクスチャの Map の同一性が変わるとシーンの effect が再実行され、ノードごとの描画入力が比較されます。作り直されるのは、自身のテクスチャが新しく届いて値が変わったノードだけで、ほかのノードの Container は再利用されます。Map の同一性が変わるのは、完了を束ねたフレーム（`useIllustrationTextures` の `requestAnimationFrame` 1 回）ごとで、完了した画像 1 枚ごとではありません。

---

## 3.4 ビューポート変換と座標系

Draw My Map では、2 つの独立した座標系を厳密に区別して運用します。

1. **スクリーン座標系（Screen Coordinates）**:
   - ブラウザの表示領域（ピクセル単位）。マウスイベントの `clientX, clientY` や DOM 要素の配置基準。
2. **ワールド座標系（World Coordinates）**:
   - マインドマップの無限キャンバス空間。ノードの保持する座標 `(node.x, node.y)` の基準。

変換ロジックは `src/domain/map/mapViewport.ts` に純粋関数として実装されています：

$$
\begin{aligned}
\text{Screen}_X &= \text{World}_X \times \text{scale} + \text{offsetX} \\
\text{Screen}_Y &= \text{World}_Y \times \text{scale} + \text{offsetY}
\end{aligned}
$$

$$
\begin{aligned}
\text{World}_X &= \frac{\text{Screen}_X - \text{offsetX}}{\text{scale}} \\
\text{World}_Y &= \frac{\text{Screen}_Y - \text{offsetY}}{\text{scale}}
\end{aligned}
$$

### ズームアンカリング（Anchor Zooming）
マウスホイールやピンチ操作によるズームでは、マウスカーソル（またはピンチ中心点）のワールド座標がズーム前後でズレないように `zoomViewportAt` 関数によってオフセットが再計算されます：

$$
\begin{aligned}
r &= \frac{\text{newScale}}{\text{oldScale}} \\
\text{newOffsetX} &= \text{anchor}_X \times (1 - r) + \text{oldOffsetX} \times r \\
\text{newOffsetY} &= \text{anchor}_Y \times (1 - r) + \text{oldOffsetY} \times r
\end{aligned}
$$

ズーム倍率は `MIN_VIEWPORT_SCALE = 0.25`（25%）から `MAX_VIEWPORT_SCALE = 4.0`（400%）の範囲にクランプされます。

---

## 3.5 可視性トランジション (Tween アニメーション)

解像度フィルタリング（ズーム連動または手動フィルタ）や枝の折りたたみ・展開によるノードの表示/非表示の切り替え時、瞬時にノードが消失・出現すると視覚的な認知負荷が高まります。そのため、`src/services/pixi/mapVisibilityAnimator.ts` および `src/services/pixi/mapVisibilityTween.ts` によるスムーズなフェードイン/フェードアウトアニメーション（標準 `DEFAULT_DURATION_MS = 160`、160ms）が適用されます。

- **Tween 状態機械**:
  - 各ノードおよび接続線に対して `MapVisibilityTarget` インターフェース（`setOpacity`, `setInteractive`, `setRendered`）を生成。
  - `requestAnimationFrame` ループ（`sampleVisibilityTween`）により、不透明度を 0.0 ⇔ 1.0 へ**3次イージング関数（`1 - (1 - progress) ** 3`、cubic ease-out）による補間**で更新します。
- **イベント遮断の即時性**:
  - フェードアウトが開始された瞬間、即座に `setInteractive(false)` を呼び出します。これにより、薄くフェードアウトしつつある非表示対象ノードを誤ってクリック・ドラッグしてしまう事故を完全に防ぎます。
- **アクセシビリティ配慮（Reduced Motion）**:
  - ユーザーの OS 設定で `prefers-reduced-motion: reduce` が有効化されている場合、アニメーション時間は 0ms となり、不透明度は即座に 0 または 1 に切り替わります（`subscribeReducedMotion` で動的な変更もリアルタイム検知）。

---

## 3.6 ジェスチャーハンドリングと競合調停

キャンバス上のポインター操作は、`src/services/pixi/stageInteractions.ts`、`src/services/pixi/pointerGestureSession.ts`、`src/services/pixi/touchGestureCoordinator.ts` によって一元管理されます。ノードの上で始めるジェスチャーは、`src/services/pixi/nodeGestureFactory.ts` が修飾キー・ポインターの種類・配置モードから選びます。

```mermaid
stateDiagram-v2
    [*] --> Idle

    Idle --> PanPending: キャンバスポインター押下 (Primary)
    PanPending --> Panning: 移動量 4px 超
    PanPending --> SelectionCleared: ポインター解放 (移動量 4px 以下)
    Panning --> Idle: ポインター解放

    Idle --> NodeDragPending: ノード上で pointerdown (Primary, Shiftなし)
    NodeDragPending --> NodeMoving: 手動配置で移動量 4px 超
    NodeDragPending --> Reordering: 自動配置で移動量 4px 以上
    NodeDragPending --> NodeSelected: ポインター解放 (移動量 4px 以下)
    NodeMoving --> Idle: ポインター解放 (ノード位置更新)
    Reordering --> Idle: ポインター解放 (並べ替え) / Escape・外で離す (中止)

    Idle --> Connecting: ノード上で pointerdown (Primary, Shiftあり)
    Connecting --> Idle: ポインター解放 (親子の接続成立/不成立)

    Idle --> PinchZooming: 2本指タッチ検知
    PinchZooming --> Idle: 指が離れる
```

1. **ドラッグしきい値制御 (`dragThreshold = 4px`)**:
   - キャンバスパンおよび通常のノード移動（`Shift` キーなし）では、クリックとドラッグの誤認を防ぐため、移動量が 4px を超えるまでは移動を開始せず、4px 以下でポインターが離れた場合は単一クリック（選択または選択解除）として扱われます。
2. **Pinch-to-Zoom と Pan の排他制御**:
   - タッチデバイスで 2 本のポインターが検出された場合、`touchGestureCoordinator` が進行中の単一ポインタジェスチャー（パンやノード移動）を強制キャンセルし、2 本指ピンチズームに遷移します（すべての指が離れるまで `suppressUntilAllReleased` により単一ポインタ操作の再開を抑止）。
3. **Shift キーによるモード分岐**:
   - ノード上で主ボタン押下（`pointerdown`）した際、`Shift` キーが押下されていれば 4px の移動しきい値を待たずに直ちに**接続ジェスチャー**（`src/services/pixi/nodeConnectionGesture.ts`）へ遷移し、ポインタ下の接続可能な候補ノードがハイライトされます。`Shift` キーがなければ配置モードで分岐します。手動配置では**ノード移動ジェスチャー**（`src/services/pixi/nodeMoveGesture.ts`）となり、4px 超の移動開始後に子孫ノードを連動して移動させます。自動配置では**並べ替えジェスチャー**（`src/services/pixi/siblingReorderGesture.ts`）となり、4px 以上の移動開始後、ポインタの y から同じ親の見えている兄弟の間の挿入位置を `resolveSiblingReorderDrop` で求め、挿入先か線の座標が前回と違うときだけプレビュー（挿入位置の線とドラッグ中のノードの半透明）を更新します（ドラッグ中に自動配置で兄弟がずれたときも、次の移動で線が合う）。離したときは、その座標と最新の ref で挿入位置を求め直し、元の位置でなければ `onReorderSibling(nodeId, { kind: "drop", target })` を1回呼びます。履歴のグループ（`onBeginNodeMove`）は開きません。配置モードは `layoutModeRef` から読み、ドラッグ中に手動配置へ変わったら次の移動・解放で中止します。
4. **並べ替えのドラッグの中止**:
   - Escape（`useSiblingReorderDragEscape`）、`pointercancel`、ステージの外での解放（`pointerupoutside`）、ピンチ・ホイールでの拡大縮小、`documentRevision` の変化、対象のノードが見えなくなったときに中止し、プレビューを消して並べ替えません。

---

## 3.7 DOM オーバーレイ UI との連携・イベント遮断

キャンバス上に重なって表示される React DOM 要素（`NodeLabelEditor`、`NodeContextMenu`、`IllustrationPanel`）と、背面にある Pixi.js キャンバスのイベント競合は以下のメカニズムで徹底的に防止されています。

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Input as NodeLabelEditor (DOM)
    participant Menu as NodeContextMenu (DOM)
    participant Canvas as Pixi.js Canvas
    participant AppState as useNodes / useNodeEditing

    Note over User, Canvas: ケース 1: テキスト入力中のキー入力とダブルクリック
    User->>Input: ダブルクリック
    Input-->>Input: event.stopPropagation() (キャンバスへの伝播を遮断)
    User->>Input: "Enter" キー押下
    Input->>AppState: commitEditing() (ラベル保存)
    Input->>User: blur() してエディタを閉じる

    Note over User, Canvas: ケース 2: コンテキストメニューのクリック
    User->>Canvas: ノード上を右クリック
    Canvas->>AppState: contextMenu.open(nodeId, position)
    AppState->>Menu: マウント表示
    User->>Menu: "イラストを生成" をクリック
    Menu-->>Menu: onMouseDown: preventDefault()<br/>onContextMenu: preventDefault()
    Menu->>AppState: generateIllustration(nodeId)
    AppState->>Menu: contextMenu.close()
```

- **インラインエディタ (`NodeLabelEditor.tsx`, `nodeLabelEditorLayout.ts`)**:
  - `getNodeLabelEditorLayout(node, viewport)` により、ビューポートの `scale` およびパン位置に追従し、イラスト付きノード（高さ 116px）では上部 `56px`（`topInset = 56px`）のイラスト領域を避けた下部 60px のラベル領域のみに `<input>` を重畳配置します。
  - エディタのダブルクリックイベントで `event.stopPropagation()` を実行し、親要素（キャンバス）のダブルクリックハンドラによる「新規ノードの作成」が誤発火するのを防止。
  - グローバルキーボードショートカット（`useNodeKeyboardShortcuts.ts`）は、内部関数 `isInteractiveTarget(event.target)`（ボタンや input、textarea、select、リンク、contenteditable 等の包括的判定: `target.closest("button, input, textarea, select, a[href], [contenteditable]")`）を用いており、入力要素フォーカス中やテキスト編集中（`isEditing: editing.editingNodeId !== null`）、あるいはノード未選択時には、全てのショートカット（Tab, Enter, Delete, Backspace 等）の処理をバイパスします。
- **コンテキストメニュー (`NodeContextMenu.tsx`, `nodeContextMenuLayout.ts`, `menuActivationDoubleClick.ts`)**:
  - `clampNodeContextMenuPosition`（`nodeContextMenuLayout.ts`）により、メニューがステージ境界内 `[0, container.width - NODE_CONTEXT_MENU_SIZE.width] × [0, container.height - NODE_CONTEXT_MENU_SIZE.height]` に収まるようクランプ配置されます。`NODE_CONTEXT_MENU_SIZE` の幅は `NODE_CONTEXT_MENU_WIDTH` で固定し、高さは項目の最大の数（`nodeContextMenuItems.ts`）から求めます。
  - `onMouseDown={(e) => e.preventDefault()}`、`onContextMenu={(e) => e.preventDefault()}`、`onDoubleClick={(e) => e.stopPropagation()}` を設定。メニューアイテムのクリック時にキャンバスの選択解除（`onSelectNode(null)`）や新規ノード生成が誤ってトリガーされるのを完全に防止。
  - メニュー項目をクリックしてメニューが閉じた直後、素早い 2 回目のクリックが背面キャンバスに到達して `dblclick`（新規ノード生成や編集開始）が誤発火するのを防ぐため、`menuActivationDoubleClick.ts` によりメニュー実行後 **500ms 以内**（`MENU_ACTIVATION_DOUBLE_CLICK_WINDOW_MS = 500`）のダブルクリックを無視します。同じ判定（`isDoubleClickFromOverlayActivation`）はマップ管理ダイアログのボタンのダブルクリックにも使います。ダイアログ内のマウスのクリック（`MapLibraryDialog` の `onClickCapture` で `detail > 0` のとき `onMouseClick` を呼ぶ。`detail > 1` のクリックは、画面が切り替わった後の要素に届かないよう、同じ `onClickCapture` で止める）の時刻を、シェル（`Home`）が ref（`dialogMouseClickedAtRef`）に控え、`MapEditor` を通して `MapStage` へ渡し、`MapStage` が 500ms 以内の `dblclick` と押下（`shouldIgnorePointerDown`）を無視し、`mousedown` の既定の動作も止めます。編集画面を `key={マップの id}:{storageMode}` で作り直しても時刻を引き継ぐため、ref はシェルが持ちます（詳細は features.md 12.7）。
- **非表示化時のインタラクション即時リセット (`useHiddenNodeInteractionReset.ts`)**:
  - 解像度フィルタの切り替え、ズームアウト、枝の折りたたみ、接続の付け替えなどの構造変更によって、現在選択中（`selectedNodeId`）またはインライン編集中（`editingNodeId`）のノードが `visibleNodeIds`（折りたたみと解像度フィルターの積集合）から外れて非表示になった場合、`useHiddenNodeInteractionReset` が `useLayoutEffect` で即座に選択解除（`onSelectNode(null)`）、インライン編集のキャンセル（`cancelEditing()`）、および進行中ジェスチャーの強制解除（`cancelActiveGesture()`）を実行し、非表示ノードに対するゴースト操作を防ぎます。
