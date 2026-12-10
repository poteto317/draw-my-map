# Pixi シーンの差分更新の実装計画

> 実装は superpowers:subagent-driven-development を使い、AGENTS.md に従ってタスクごとに進める。

**目標** 位置、選択、矩形選択の変化で Pixi のシーン全体の表示オブジェクトが再生成されないようにする。

**設計** [Pixi シーンの差分更新](../specs/2026-12-10-pixi-scene-incremental-design.md)

## Global Constraints

- 既存の MapStage 入口、描画順、座標、ヒット判定、可視性・フェード、カリング、テクスチャ所有を保持する。新しい依存は増やさない。
- リポジトリ既存の描画関数を再利用する。演算が異なる層は独立して更新し、ステージ全体を clear しない。
- Jest で RED を確認してから実装する。生成数の差だけでなく、更新内容と変えない対象の同一性も確認する（L-1076）。
- 破棄済み runtime へ描画せず、後始末の所有を明示する（L-108）。必須データの省略を許さず（L-060）、テスト名・コメントと設計を合わせる（L-203）。
- 実装は順に進め、各タスクの仕様と品質を別担当がレビューする。コミットは dev-flow の後続ステップで行う。

### Task 1: ノードと親子線をキーで再利用する

- [x] 既存の renderMapNodes/renderMapEdges の描画計算を活用し、保持用の更新 API を用意する。初回描画の出力と既存の単体テストを維持する。
- [x] ノードの見た目に影響する入力（サイズ、ラベル表示・スタイル、イラスト有無・対象 Texture、アイコン・印、編集、接続先、選択、リサイズ、非表示時のバッジ、強調・ドラッグ時の内容 alpha）を ID ごとに比較する。位置は Container に持たせ、既存の描画・ヒットをローカル原点に変換する。差のあるノードのみ差し替え、カリング・削除を破棄する。順序変更は既存オブジェクトを並べ替える。ノード・リサイズ callback は最新を参照する。
- [x] 親子線は子 ID をキーにして、端点・幾何の更新では既存 Graphics を clear して再描画する。描画対象から外れた線を破棄する。可視性フェードと基礎 alpha の独立を保つ。
- [x] テストで純粋な位置変化、対象ノードだけの変更、選択・ハンドルヒット、描画順、既存の線の再描画、削除、フェード合成を確認する。

**Interfaces:** 更新器は `createRetainedMapNodes(layer, constructors)` の `update(options: RenderMapNodesOptions): Map<string, MapVisibilityTarget>`、`createRetainedMapEdges(layer, constructors)` の `update(nodes, visibleKeys, highlightNodeIds): Map<string, MapVisibilityTarget>` を持つ。マップのキー・ターゲット参照が変わらない場合は前のマップをそのまま返す。レイヤーを丸ごと破棄するときは親シーンが解放する。対象を破棄し React が新シーンを公開するまで、アニメーターが古いターゲットを保持しうる。pixiVisibilityTarget の各 setter は対象が破棄済みなら何もしない。旧ターゲットを保持したままの置換・削除、および先に破棄された runtime の回帰テストを追加する。

### Task 2: シーンのライフサイクルと補助レイヤーを配線する

- [x] `createMapSceneRenderer(app, constructors)` を使って runtime あたり専用 world とレイヤーを1回だけ作成する。グループ、関連線、親子線、presence 線、ノード、presence 点、並べ替えインジケーター、矩形の順を維持する。外部スナップグリッドの背面挿入を保ち、専用レイヤーだけ更新する。
- [x] 折りたたみ・カリング済み文書と presence の座標を混ぜない。グループ、関連線、presence、並べ替えは必要入力が同じなら再描画しない。補助レイヤー固有の幾何が変わる場合だけそのレイヤーを再生成してよい。presence の半径と線幅は zoom に追従させる。
- [x] 矩形ランタイムの開始・移動・終了に専用 Graphics を使い、矩形変更だけで本体の各層を更新しない。正しく消去し、非有限の座標は描かない。
- [x] `useRenderedMapScene` の runtime ライフサイクル、シーン入力、矩形、viewport の更新を分ける。ターゲットマップの差がないときは同じシーンを返し、データ更新で null を挟まない。runtime 解放・交換時の順序を検証し、旧シーンの公開を避ける。アプリ破棄済みの world を二重破棄しない。
- [x] 更新器を使うテストで登録順と破棄を検証する。通常 hook を renderer 無モック（Pixi constructors は計数可能な fake）で通すテストを別ファイルに追加し、drag と marquee の constructor 数・参照の再利用を検証する。選択確定時は従来の選択・ヒット状態も確認する。viewport だけの zoom では presence の点径・線幅が更新され、本体ノードと親子線および可視性ターゲットを保つテストを追加する。

**Interfaces:** `createMapSceneRenderer` は `update(options: RenderMapSceneOptions)`、`updateMarquee(rect)`、`updateViewport(viewport)`、`destroy()` を持つ。viewport 更新は transform と補助レイヤーの倍率依存分を更新する。従来の `renderMapScene` 直呼びとテストは、新しい通常経路への移行後に残存利用者を確認して扱う（確認結果: 本番の呼び出し元は無い。既存の描画テストが本番と同じ経路を通るよう、保持実装の薄いラッパーとして残す）。シーン公開型 `RenderedMapScene` は維持する。

### Task 3: ROADMAP と全体検証

- [x] ROADMAP に #110 の完了した範囲、現在地と日付、実ブラウザのフレーム時間は未計測である旨を反映する。
- [x] `cd client && npm run verify` を実行する。関連する描画・カリング・選択・アニメーションの回帰を確認し、実際に完了したチェック欄を更新する。
