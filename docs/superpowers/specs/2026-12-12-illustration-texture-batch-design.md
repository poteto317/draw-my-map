# イラストのテクスチャ読み込み完了の束ね（設計）

- かんばん: #117「パフォーマンス[小] イラストのテクスチャ読み込み完了を束ね、マップを開いた直後のシーン作り直しを減らす」
- 作成日: 2026-12-12

## 背景と現状

- 以下に引用する行番号（`:13-18`、`:34-49`、`:66` など）は変更前（origin/main 時点）のコードのもの。実装後の `useIllustrationTextures.ts` とは一致しない。
- カードは 2026-12-05 の main に対して書かれている。2026-12-12 時点のコードで確かめ直した結果を、次に書く。
- **読み込み**（`client/src/components/map/pixi/illustrationTextureLoader.ts`）: `new Image()` に data URL を入れ、`await image.decode()` してから `Texture.from(image)` を返す。デコードは画像ごとに別のタスクで完了するので、複数枚の完了は同じタスクには揃わない（マイクロタスクでは束ねられない）。
- **フック**（`client/src/components/map/useIllustrationTextures.ts`）:
  - `runtime` ごとの `TextureSession`（`requested` / `textures` / `disposed`）を持つ（型は :13-18、作成は :34-49 の effect）。runtime が変わる・アンマウントすると、そのクリーンアップ（:43-48）で `disposed = true` にして全テクスチャを `destroy(true)` する（:44-46）。
  - nodes が変わるたびに、未要求の `illustration` URL だけを読み込む（:51-72）。URL ごとに完了のたびに `setLoaded({ runtime, textures: new Map(session.textures) })` を呼ぶ（:66）。つまり **1 枚の完了 = 1 回の state 更新 + 全件の Map コピー**で、N 枚なら N 回の更新と O(N²) のコピーになる。
  - 完了が破棄後に届いたら、そのテクスチャを `destroy(true)` して捨てる（:61-64）。失敗した読み込みは握りつぶし、再試行しない（`requested` に残る。:58 の追加と :68-69 の空のハンドラ）。
  - URL が nodes から消えても、session のテクスチャは runtime が変わるまで残す（`runtime` ごとのセッションの作成・破棄の effect に付いたコメントの方針）。つまり「URL 集合が変わったら古いエントリを落とす」処理は無く、落ちるのは runtime の変更・アンマウントのときだけ。
- **利用側**: `MapStage.tsx:291` が `useIllustrationTextures(runtime, nodes)` を呼び、`:431` で `useRenderedMapScene` に渡す。`useRenderedMapScene.ts:190` の依存配列に `illustrationTextures` があるので、Map の同一性が変わるたびに、その effect（`:137-171`）が `renderer.update` を呼び、`setPublished` を試す（シーンの同一性が変わらなければ state は変わらない。:171）。このフックの利用者は `MapStage` だけ。
- **現在の本当のコスト（カードの記述は古い）**: #110・#111 で Pixi シーンは保持レイヤー（`pixi/retainedLayer.ts`、`renderMapScene.ts:70-71`、`renderMapNodes.ts:501-` の `createRetainedMapNodes`）に差分更新されるようになった。したがって Map の同一性が変わってもシーン全体は作り直されない。1 回の更新で起きるのは次のとおり。
  1. `MapStage` 側の再レンダリングと、`useRenderedMapScene` の effect の再実行。
  2. `renderer.update`（`renderMapScene.ts:109-158` の `update`）での、グループ・関係線の投影、全ノードの描画入力（`renderMapNodes.ts:484-499` の `nodeDrawingInputs`）の組み立てと比較（O(表示ノード数)）。
  3. **描画入力にテクスチャ自身が入っている**（`nodeDrawingInputs` の中、:491）ので、そのテクスチャを使うノードの Container だけが作り直される。ほかのノードは再利用される。
  - つまり 50 回の更新は「50 回のシーン全体の作り直し」ではなく「50 回の、全ノード分の差分判定 + 該当ノードの Container の作り直し」。重さは 200 ノードで 50 回分の判定と、50 回の React の再レンダリング。実ブラウザでの計測値は無い（未計測）。
  - 束ねる効果は、更新回数を N 回から（同じフレームに完了した枚数ぶん）減らし、差分判定と再レンダリングと Map コピーを減らすこと。Container の作り直しの総数（枚数ぶん）は変わらない。
- **関連カード**（シーンの差分更新）は #110 で完了済み（`ROADMAP.md` の #110 の行）。この設計の前提として使うが、変更はしない。

## 決めたこと

1. **束ねる仕組みは `requestAnimationFrame`（1 フレーム）にする**。完了のたびに `session.textures` へ書き込み、フレームの要求が出ていなければ 1 つだけ要求する。フレームの中で `setLoaded` を 1 回だけ呼ぶ。理由:
   - デコード完了は別々のタスクで届く（上記）ので、マイクロタスクでは束ねられない（1 枚ごとに 1 回の更新のまま）。
   - 同じフレームの間に届いた完了は、すべて 1 回にまとまる。待ち時間の上限は 1 フレーム（約 16 ms）で、Pixi の描画のタイミングとも揃う（描画されないフレームの間に何度も更新しても無駄）。
   - リポジトリに既存の慣行がある。`components/map/browserMapVisibilityEnvironment.ts` の `createBrowserFrameScheduler` は、`requestAnimationFrame` / `cancelAnimationFrame` があればそれを使い、無ければ `setTimeout(16)` に倒す（`requestFrame` / `cancelFrame`）。これを再利用し、新しい自前のスケジューラは足さない。
2. **バックグラウンドのタブ**: `requestAnimationFrame` は止まるので、非表示の間はフラッシュされず、タブが表示された最初のフレームで反映される。Pixi の ticker も止まるので、非表示の間にテクスチャが state に入らなくても、見える結果は変わらない。この場合のためだけのタイムアウトは足さない。`session.textures` へは完了時に書き込むので、データは失われない。
3. **フラッシュ時に最新の `session.textures` を丸ごとコピーして渡す**。フレームを待つ間に追加で完了した分も、その 1 回に入る。
4. **破棄**: runtime の変更・アンマウントのクリーンアップ（既存の `useEffect` の戻り値）で、保留中のフレームを `cancelFrame` し、`disposed` を立てる。フレームのコールバックの先頭でも `session.disposed` を確認する（キャンセルが間に合わなかった場合の保険。アンマウントの後に `setState` しない）。
   - **内部状態の置き場所**: 保留中のフレームの id は `TextureSession` に `pendingFrame: number | null`（初期値 `null`）として持つ。クリーンアップが session から取り出して `cancelFrame` できるようにするため（ref や effect のクロージャには置かない）。
   - **コールバックの順序**: フレームのコールバックは、(1) まず `session.pendingFrame = null` に戻し、(2) 次に `session.disposed` を確認して、真なら何もせず戻り、(3) 偽なら `setLoaded({ runtime, textures: new Map(session.textures) })` を 1 回だけ呼ぶ。先に `null` に戻すので、コールバックの実行の後に届いた完了は、新しいフレームを要求できる。
   - **スケジューラの生成**: `createBrowserFrameScheduler(window, performance)`（実際の署名は `(browser: FrameSchedulerBrowser, clock: { now(): number })`。`useMapVisibilityTransition.ts:44` と同じ呼び方）は、`TextureSession` を作る effect の中（セッションの作成時）で呼び、`session` に持たせる。モジュールの評価時には作らない（テストが `beforeEach` で `requestAnimationFrame` を差し替えるため）。
   - **「同じフレーム」の定義**: スケジューラの 2 回のフラッシュ（フレームのコールバックの実行）の間に届いた完了を、「同じフレームの完了」と呼ぶ。
5. **失敗した読み込みは束ねに影響しない**: 失敗はフレームの要求も `session.textures` への書き込みも起こさない。ほかの完了は、そのまま束ねられる。
6. **1 枚だけの場合**も同じ経路（フレーム 1 回で反映）にする。特別扱いはしない。
7. **URL 集合の変化**: 既存の方針（URL が消えてもテクスチャを残す）を変えない。nodes の変化で保留中のフラッシュを取り消さない（読み込み済みのテクスチャを捨てると、再び要求できない `requested` と食い違う）。古いエントリを落とすのは、runtime の変更で session ごと破棄するときだけ。
8. 却下した案:
   - **`queueMicrotask` / `Promise.resolve().then`**: 別のタスクで届く完了を束ねられない。
   - **`setTimeout` の固定の窓（50 ms など）**: 待ち時間の上限が大きく、フレームとも揃わない。既存のスケジューラの慣行から外れる。
   - **`requestAnimationFrame` + タイムアウトの併用**: 非表示タブで画面が描かれないので利点が無く、分岐とテストが増える。
   - **完了ごとの `setLoaded` を残し、Map のコピーだけ減らす**: 更新回数が減らず、カードの完了条件を満たさない。
   - **ref に保持し、Sprite のテクスチャを差し替える差分更新**: 下記の対象外。

## 要件

1. `useIllustrationTextures` は、テクスチャの読み込み完了ごとには `setLoaded` を呼ばず、`createBrowserFrameScheduler` 経由の 1 フレームの要求にまとめる。`session.pendingFrame` が `null` でない間の完了は、追加の要求を出さない。
2. フレームのコールバックは、そのときの `session.textures` を丸ごとコピーして `setLoaded` を 1 回だけ呼ぶ。N 枚が同じフレームの前に完了したら、`setLoaded` は 1 回、戻り値の Map は N 件を含む。
3. 完了がフレームをまたぐ（フレームのコールバックが走った後に別の完了が届く）場合は、次のフレームでもう 1 回だけ `setLoaded` を呼ぶ（2 回）。
4. 1 枚だけの完了でも、フレームのコールバックの後に反映される（`setLoaded` は 1 回）。
5. 保留中のフレームがあるときに、runtime が変わる・アンマウントすると、そのフレームを `cancelFrame` し、`setLoaded` を呼ばない。キャンセルを逃れたコールバックが走っても、`disposed` なら `setLoaded` を呼ばない。保留中（読み込みは終わったが、まだフレームで反映していない）のテクスチャも、クリーンアップで `destroy(true)` する（反映前だからといって漏らさない）。
6. 破棄の後に届いた完了は、これまでどおりテクスチャを `destroy(true)` し、フレームを要求しない。
7. 失敗した読み込みは、フレームを要求せず、`session.textures` を変えない。ほかの読み込みの束ねは妨げない。失敗した URL は再読み込みしない（既存どおり）。
8. nodes の変化（URL の追加・削除）では、保留中のフレームを取り消さない。読み込み済みのテクスチャは runtime の変更まで残る（既存どおり）。
9. フックの戻り値の型・runtime が違うときに空の Map を返す挙動・同じ URL を 1 回だけ読み込む挙動・アンマウント時の `destroy` は変えない（既存のテストが緑のまま）。
10. 保留中のフレームの id・スケジューラは `TextureSession` に持たせ、スケジューラはセッションの作成時（effect の中）に生成する（決めたこと 4）。
11. `useRenderedMapScene`・`renderMapNodes`・保持レイヤーは変更しない。

## 対象外

- **シーンの差分更新による Sprite のテクスチャ差し替え**: カードの完了条件は束ねだけ。差分更新の本体は #110 で済んでおり、残るのは「テクスチャ入りのノードの Container を作り直さず、Sprite のテクスチャだけ差し替える」最適化になる。これは `renderMapNodes.ts` の描画入力と保持の単位（Container ごと）の設計変更で、サイズが「小」を超える。実ブラウザで計測し、必要なら新カードにする。
- **読み込みの並列数の制限・優先順位（見えているノードを先に読む）・テクスチャの破棄の見直し**: 別の論点。
- **背景タブ用のタイムアウトの追加**: 決めたこと 2 のとおり。
- **実ブラウザでのフレーム時間の計測**: 計測の手段が無く、未計測のまま記録する。

## テスト方針

- 既存の `client/src/components/map/__tests__/useIllustrationTextures.test.tsx` の流儀を保つ: `loadIllustrationTexture` を `jest.mock` し、`createDeferred` で完了の順序を制御し、`renderHook` で戻り値を見る。
- **フレームの扱い（要件）**: `useIllustrationTextures.test.tsx` の中に、フレームのキュー用のローカルなテスト用ヘルパー（`installFrameQueue` / `flushFrames`）を置く。ほかの補助（`settleLoads`・`renderTexturesProbe` など）も、このファイル内に置く。`window.requestAnimationFrame` / `cancelAnimationFrame` を、コールバックを `Map<number, FrameRequestCallback>` に溜めるキューに差し替え（`jest.fn` で包み、呼び出し回数を見られるようにする。手法は `__tests__/useMapVisibilityTransition.test.tsx:36-50` と同じ `Object.defineProperty`）、`beforeEach` で取り付け、`afterEach` で元の値に戻す。`flushFrames()` は、溜まったコールバックを `act` の中で順に実行し、キューを空にする（実行中に新しく要求されたものは、次の `flushFrames()` に回す）。ヘルパーは共有モジュールにしない（このフックのテストだけが使う）。
- **偽タイマーは使わない**: 既存のテストファイルは `jest.useFakeTimers` を使っていない（確認済み）。Promise の解決と混ざるので、今回も足さない。
- **更新回数の数え方（1 つの方法に統一）**: 「戻り値の Map の同一性が変わった回数」だけで数える。小さなプローブ（`renderHook` のコールバックの中で、戻り値の参照が前回と違えば `Set<ReadonlyMap>` または配列に記録する）で、異なる Map の参照の数を集める。レンダリング回数のカウンターや `setLoaded` の呼び出し回数は使わない。初期値の `NO_TEXTURES`（空の Map）も 1 つの参照として数えるが、期待値は「初期の参照を除いた変化の回数」で書く。
- **既存テストの変更（`waitFor` の扱い）**: 以前の想定（「jsdom の既定の rAF は非同期なので、`waitFor` は通る」）は取り下げる。実装後は、テクスチャが戻り値に入るのは、完了に加えて 1 フレームが走った後になる。キューに差し替えると、フレームを実行しない限り `waitFor` は通らない。また、`act(async …)` が終わった直後に戻り値を確認しているテスト（「読み込み中に nodes が変わっても…」「アンマウント後に読み込みが終わったテクスチャは…」の型）は、フレームが走るまで失敗する。そこで、待ちが必要な既存テスト 7 件を、次の形に機械的に直す（直さない 4 件は確認項目 8 を参照）: 「読み込みを解決する（`await act(async () => {…})`）→ `flushFrames()` → 確認」。`waitFor` は使わない。
- 確認する項目:
  1. 同じフレームの前に 3 枚が完了 → フレームを実行して、戻り値の Map の同一性が 1 回だけ変わり、3 件を含む。フレームの要求は 1 回だけ（要件 1・2）。
  2. 1 枚が完了 → フレーム実行 → もう 1 枚が完了 → フレーム実行、で同一性の変化が 2 回（要件 3）。
  3. 1 枚だけの完了で 1 回（要件 4）。
  4. 保留中のフレームがあるままアンマウント → `cancelAnimationFrame` が呼ばれ、残ったコールバックを手で実行しても更新されない（要件 5）。runtime の変更でも同様。空振りを避けるため、アンマウントの前に、キューにコールバックが 1 件あることを先に確かめ、アンマウントの後に `cancelAnimationFrame` がその id で呼ばれたことを確かめる。あわせて「読み込みの完了 → フレームを流さずにアンマウント」で、保留中のテクスチャの `destroy(true)` が呼ばれることを確かめる。
  5. アンマウントの後に完了が届く → `destroy` が呼ばれ、`requestAnimationFrame` は増えない（要件 6）。
  6. 1 枚が失敗、もう 1 枚が成功 → フレームの要求は成功した分の 1 回で、戻り値に成功分だけが入る（要件 7）。
  7. 保留中に nodes を変える（URL を足す・消す）→ 保留中のフレームは取り消されず、読み込み済みのテクスチャは戻り値に残る（要件 8）。
  8. 既存のテストは、上の機械的な変更の後に、期待する値を変えずに緑になる。変更するのは次のテスト（名前で示す）:
     - 「イラストのあるノードのテクスチャを読み込んで、data URL をキーに返す」: `waitFor` → 解決 + `flushFrames()`。
     - 「同じ data URL は、1回だけ読み込む」: `waitFor` → 解決 + `flushFrames()`。
     - 「読み込み中に nodes が変わっても、そのテクスチャが最終的に返る」: `act` の後に `flushFrames()` を足す（足さないと失敗する）。
     - 「複数の画像のテクスチャをすべて返す」: `waitFor` → 解決 + `flushFrames()`（`size` が 2）。
     - 「1枚の読み込みに失敗しても、ほかの画像のテクスチャは返る」: `waitFor` → 解決 + `flushFrames()`。
     - 「アンマウント時に、テクスチャを destroy する」: `waitFor` → 解決 + `flushFrames()` の後に `unmount()`。
     - 「runtime が変わると、前の runtime のテクスチャを destroy して、新しい runtime で読み込み直す」: 2 か所の `waitFor` を、それぞれ 解決 + `flushFrames()` にする。
     - 変更しないテスト: 「読み込みに失敗しても、例外を投げず…」「読み込みに失敗した画像は、nodes が変わっても読み込み直さない」「runtime が null の間は…」「アンマウント後に読み込みが終わったテクスチャは、すぐに destroy する」（フレームを要求しない経路なので、`flushFrames()` を呼んでも結果は同じ。呼ばなくてよい）。
- TDD: 1・2 の束ねのテストを先に書き、現状で RED（更新が N 回になる）になることを確認してから実装する。
- `client` で `npm run verify`。

## 更新するドキュメント（実装時）

- `docs/architecture/overview.md`: 294 行付近（`useRenderedMapScene.ts`, `useIllustrationTextures.ts`, ... の説明）に、「テクスチャの完了は 1 フレームに束ねて 1 回の state 更新にする。破棄時はフレームをキャンセルする」を足す。635-660 行付近の Pixi シーンの節に、テクスチャの Map の同一性が変わるのは束ねたフレームごとで、保持レイヤーはそのテクスチャを使うノードだけを作り直す、と書く。
- `docs/specifications/features.md`（実装後のレビューで追加）: §7.3 の「Pixi `Texture` のセッション管理と GPU リソース解放」の項目に、セッションの 2 つのフィールド `pendingFrame` / `scheduler` を足し、完了を 1 フレームに束ねて 1 回だけ反映することを書く。クリーンアップでは保留中のフレームを取り消し、反映前のテクスチャも含めて `destroy(true)` することを書く。
- `ROADMAP.md`: 「現在地」に #115 の行と同じ形式で #117 の行を足す（完了内容、束ねの仕組み（rAF + 既存のスケジューラ）、却下した案の要点、差分更新が対象外であること、実ブラウザでの計測は未実施であること、PR の CI の記録）。「最終更新」を 2026-12-12 にする。

## 適用する知見

- L-108: コンポーネント破棄時にタイマーを解除しない・破棄の後に続きが走る（フレームを `cancelFrame` し、コールバック先頭でも `disposed` を確認する）。
- L-399: 通知のたびに張り直すデバウンスに上限が無い（今回は 1 フレームの固定の窓で、張り直さないので、完了が続いても更新が先延ばしにならない）。
- L-040: 後から解決した古い結果が新しい状態を上書きする（フラッシュの時点の最新の `session.textures` を丸ごと渡す。runtime が違う結果は返さない既存の判定を保つ）。
- L-037: 非同期結果を識別子だけで対象に結び付けない（結果を `runtime` に結び付けた `LoadedTextures` の形を保つ）。
- L-001: 失敗を呼び出し元に伝える・握りつぶさない（読み込みの失敗は既存のとおり「イラストなし」として扱い、再試行しない。束ねの対象にしない）。
- L-203 / L-355: 失敗経路まで通すテスト（成功と失敗が混ざる場合、破棄後の完了のテストを入れる）。
- docs・ROADMAP の同期: 実装と同じ変更で overview・ROADMAP を更新する。

## リスクと緩和

- **非表示タブで反映が遅れる**: 表示された最初のフレームで反映される。描画されない間は見た目に影響しない。データは `session.textures` に残る。
- **フレームを待つぶんの遅れ**: 最大 1 フレーム（約 16 ms）。テクスチャは Sprite が出る前の空の枠が 1 フレーム長く出るだけで、現状も非同期で出ている。
- **`requestAnimationFrame` が無い環境**: 既存のスケジューラが `setTimeout(16)` に倒すので、同じ束ねになる。キャンセルも `clearTimeout` で対になる。
- **StrictMode の二重 effect**: 開発時は session が作り直されるので、前の session のフレームはクリーンアップで取り消される。テストで runtime 変更のキャンセルを確かめる（要件 5）。
- **既存テストへの影響**: 「`waitFor` は変更なしで通る」という想定は誤りで、本節に置き換える。完了の直後に確認するテストはフレームが走るまで失敗し、キューに差し替えると `waitFor` のテストは通らない。テスト方針のとおり、ローカルのヘルパーとすべての既存テストの機械的な変更（`flushFrames()`）で対処する。変更するテストは、テスト方針の確認項目 8 に名前で列挙した。
- **効果の大きさが未計測**: 本当のコストは「50 回の全体の作り直し」ではなく「差分判定 + 該当ノードの作り直し」。束ねで減るのは更新回数・再レンダリング・Map のコピー。体感の改善量は実ブラウザで未計測のまま、ROADMAP に未計測と書く。
