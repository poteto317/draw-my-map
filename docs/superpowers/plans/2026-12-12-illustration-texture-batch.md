# イラストのテクスチャ読み込み完了の束ね 実装プラン

> **For agentic workers:** AGENTS.md に従い `superpowers:subagent-driven-development` でタスクごとに進める。タスクは順番に 1 つずつ、前タスクのレビュー完了後に次へ進む。

**Goal:** `useIllustrationTextures` が、テクスチャの読み込み完了ごとに `setLoaded` を呼ぶのをやめ、1 フレーム（`requestAnimationFrame`）に束ねて 1 回だけ呼ぶ。N 枚が同じフレームの前に完了したら、戻り値の Map の同一性が変わるのは 1 回になる。

**Architecture:** 完了のたびに `session.textures` へ書き込み、`session.pendingFrame` が `null` のときだけ、既存の `createBrowserFrameScheduler`（`components/map/browserMapVisibilityEnvironment.ts`）経由でフレームを 1 つ要求する。フレームのコールバックは「`pendingFrame` を `null` に戻す → `disposed` を確認 → `setLoaded` を 1 回」の順。スケジューラと `pendingFrame` は `TextureSession` が持ち、スケジューラは session を作る effect の中で生成する。クリーンアップ（runtime の変更・アンマウント）で保留中のフレームを `cancelFrame` し、保留中のテクスチャも既存どおり `destroy(true)` する。`useRenderedMapScene`・`renderMapNodes`・保持レイヤーは変更しない。

**設計書:** `docs/superpowers/specs/2026-12-12-illustration-texture-batch-design.md`

**Tech Stack:** TypeScript（strict）、React hooks、Jest + Testing Library（jsdom）。

## Global Constraints

- TDD。先にテストを書き、`cd client && npx jest <path>` で RED（即時の assertion 失敗）を確認してから実装し、GREEN を確認する。最後に `cd client && npm run verify`。
- **コミットはしない**（このリポジトリの開発フローが後でまとめてコミットする）。新依存禁止。一括フォーマット禁止。関係ないファイルには触れない。
- 変更してよいファイルは次のとおり（これ以外は変更しない）。
  - `client/src/components/map/__tests__/useIllustrationTextures.test.tsx`
  - `client/src/components/map/useIllustrationTextures.ts`
  - `docs/architecture/overview.md`、`docs/specifications/features.md`、`ROADMAP.md`
- **偽タイマー（`jest.useFakeTimers`）は使わない。** フレームは、`window.requestAnimationFrame` / `cancelAnimationFrame` を差し替えたキューで進める。
- rAF のキュー（`installFrameQueue()` / `flushFrames()`）は、`useIllustrationTextures.test.tsx` の中のローカル関数として置く。共有モジュールにしない。`installFrameQueue()` は `beforeEach` で取り付け、`afterEach` で元の値（元の property descriptor）に戻す。
- **更新回数は、戻り値の Map の同一性が変わった回数だけで数える**（プローブが異なる参照を記録する）。`setLoaded` の呼び出し回数やレンダリング回数を、更新回数の代わりには使わない。例外が 1 つだけある: 「破棄後のコールバックが `setLoaded` を呼ばない」ことの確認（runtime 変更のテスト）は、Map の同一性では見えない（runtime が違う結果は返さない既存の判定で隠れる）ので、そのテストに限りレンダリング回数の変化を使う。
- **どのテストも、空振りで通ってはならない。** 「呼ばれない」「変わらない」を確かめる前に、対になる「呼ばれる」「変わる」状況を同じテスト内で先に確認する（キューに 1 件ある、`cancelAnimationFrame` がその id で呼ばれた、など）。
- 破棄の後に `setState`（`setLoaded`）しない。フレームのコールバックの先頭で `session.disposed` を確認する。
- TypeScript strict、既存の ESLint ルールに従う（未使用の import は消す。`any` と非 null アサーション `!` は使わない）。
- 既存テストの期待する値は変えない（変えるのは「解決 → `flushFrames()` → 確認」の形への機械的な変更だけ）。
- 守る知見（設計書より）:
  - L-108: 破棄時にタイマーを解除しない・破棄の後に続きが走る → `cancelFrame` とコールバック先頭の `disposed` 確認。
  - L-399: 通知のたびに張り直すデバウンスに上限が無い → 1 フレームの固定の窓で、張り直さない（保留中は追加で要求しない）。
  - L-040: 古い結果が新しい状態を上書きする → フラッシュ時の最新の `session.textures` を丸ごと渡す。runtime が違う結果を返さない既存の判定を保つ。
  - L-037: 非同期結果を識別子だけで対象に結び付けない → `LoadedTextures` の `runtime` 付きの形を保つ。
  - L-001: 失敗を握りつぶさず扱いを決める → 読み込みの失敗は既存どおり「イラストなし」、再試行しない、束ねの対象にしない。
  - L-203 / L-355: 失敗経路まで通すテスト → 成功と失敗の混在、破棄後の完了のテストを入れる。
  - docs・ROADMAP の同期 → 実装と同じ変更で overview・ROADMAP を更新する。

---

### Task 1: テストの土台（rAF のキュー）と既存テストの移行

実装は変えない。既存テストを「解決 → `flushFrames()` → 確認」の形に直し、rAF のキューを入れる。**このタスクの終了時は GREEN**（現在の実装は完了ごとに `setLoaded` を呼ぶので、完了の直後にテクスチャが戻り値に入っている。`flushFrames()` はキューが空なら何もしないので、足しても結果は変わらない。`waitFor` を「解決を待つ `settleLoads()`」に置き換えても、結果は同じ）。このため、どのテストも RED にならない。

**Files**

- 変更: `client/src/components/map/__tests__/useIllustrationTextures.test.tsx`

**Interfaces（このタスクが作る。Task 2 が使う。すべてこのテストファイルの中のローカル）**

```ts
type FrameQueue = {
  pending: Map<number, FrameRequestCallback>; // 溜まっているコールバック（id → コールバック）
  requests: jest.Mock<number, [FrameRequestCallback]>; // window.requestAnimationFrame の差し替え
  cancels: jest.Mock<void, [number]>; // window.cancelAnimationFrame の差し替え
};
let frameQueue: FrameQueue; // beforeEach で入れ替わる
function installFrameQueue(): void; // 取り付ける。元の descriptor を restoreFrameApis に保存する
let restoreFrameApis: () => void; // afterEach で呼ぶ
function flushFrames(): void; // pending を取り出して空にし、act の中で順に実行する（実行中に増えた分は次回）
function settleLoads(): Promise<void>; // act の中で実時間の 1 マクロタスクを待ち、解決済みの読み込みの then を流す
const IMAGE, OTHER_IMAGE: string; // 既存
function createTexture(): Texture & { destroy: jest.Mock }; // 既存
function createDeferred<T>(): { promise: Promise<T>; resolve: (value: T) => void }; // 既存
```

**手順**

- [ ] 1. 現状のテストが緑であることを確認する: `cd client && npx jest src/components/map/__tests__/useIllustrationTextures.test.tsx`（全件 PASS）。
- [ ] 2. テストファイルを次のとおりに書き換える（ファイル全体。`describe` の中の既存テストの期待値は変えず、`waitFor` を `settleLoads()` + `flushFrames()` に置き換えるだけ。`waitFor` の import は消す）。

```tsx
import { act, renderHook } from "@testing-library/react";
import { loadIllustrationTexture } from "@/components/map/pixi/illustrationTextureLoader";
import type { PixiRuntime } from "@/components/map/pixi/pixiTypes";
import { useIllustrationTextures } from "@/components/map/useIllustrationTextures";
import { createTestNode } from "@/testing/createTestNode";
import type { Node } from "@/types/node";
import type { Texture } from "pixi.js";

jest.mock("@/components/map/pixi/illustrationTextureLoader");

const mockedLoad = jest.mocked(loadIllustrationTexture);
const IMAGE = "data:image/jpeg;base64,AAAA";
const OTHER_IMAGE = "data:image/jpeg;base64,BBBB";
const TextureClass = {};
const runtime = { app: {}, constructors: { Texture: TextureClass } } as unknown as PixiRuntime;
const illustratedNode = createTestNode({ id: 1, illustration: IMAGE });

function createTexture() {
  return { destroy: jest.fn() } as unknown as Texture & { destroy: jest.Mock };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

// requestAnimationFrame のキュー。偽タイマーは使わず、フレームをテストから手で進める。
type FrameQueue = {
  pending: Map<number, FrameRequestCallback>;
  requests: jest.Mock<number, [FrameRequestCallback]>;
  cancels: jest.Mock<void, [number]>;
};

let frameQueue: FrameQueue;
let restoreFrameApis: () => void = () => undefined;

function installFrameQueue() {
  const pending = new Map<number, FrameRequestCallback>();
  let nextFrameId = 1;
  const requests = jest.fn((callback: FrameRequestCallback) => {
    const id = nextFrameId++;
    pending.set(id, callback);
    return id;
  });
  const cancels = jest.fn((id: number) => {
    pending.delete(id);
  });
  const names = ["requestAnimationFrame", "cancelAnimationFrame"] as const;
  const originals = names.map((name) => Object.getOwnPropertyDescriptor(window, name));
  Object.defineProperty(window, "requestAnimationFrame", {
    configurable: true,
    writable: true,
    value: requests,
  });
  Object.defineProperty(window, "cancelAnimationFrame", {
    configurable: true,
    writable: true,
    value: cancels,
  });
  restoreFrameApis = () => {
    names.forEach((name, index) => {
      const original = originals[index];
      if (original === undefined) {
        Reflect.deleteProperty(window, name);
      } else {
        Object.defineProperty(window, name, original);
      }
    });
  };
  frameQueue = { pending, requests, cancels };
}

// 溜まっているコールバックを act の中で順に実行する。実行中に新しく要求された分は、次の flushFrames に回す。
function flushFrames() {
  const callbacks = [...frameQueue.pending.values()];
  frameQueue.pending.clear();
  act(() => {
    callbacks.forEach((callback) => callback(0));
  });
}

// 解決済みの読み込みの then を流す（実時間の 1 マクロタスク。偽タイマーではない）。
async function settleLoads() {
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
}

describe("useIllustrationTextures", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    installFrameQueue();
  });

  afterEach(() => {
    restoreFrameApis();
  });

  it("イラストのあるノードのテクスチャを読み込んで、data URL をキーに返す", async () => {
    const texture = createTexture();
    mockedLoad.mockResolvedValue(texture);

    const { result } = renderHook(() => useIllustrationTextures(runtime, [illustratedNode]));
    await settleLoads();
    flushFrames();

    expect(result.current.get(IMAGE)).toBe(texture);
    expect(mockedLoad).toHaveBeenCalledWith(TextureClass, IMAGE);
  });

  it("同じ data URL は、1回だけ読み込む", async () => {
    mockedLoad.mockResolvedValue(createTexture());
    const nodes = [illustratedNode, createTestNode({ id: 2, illustration: IMAGE })];

    const { result, rerender } = renderHook(
      ({ currentNodes }: { currentNodes: Node[] }) => useIllustrationTextures(runtime, currentNodes),
      { initialProps: { currentNodes: nodes } },
    );
    await settleLoads();
    flushFrames();
    expect(result.current.has(IMAGE)).toBe(true);
    rerender({ currentNodes: [...nodes] });

    expect(mockedLoad).toHaveBeenCalledTimes(1);
  });

  it("読み込み中に nodes が変わっても、そのテクスチャが最終的に返る", async () => {
    const texture = createTexture();
    const deferred = createDeferred<Texture>();
    mockedLoad.mockReturnValueOnce(deferred.promise);

    const { result, rerender } = renderHook(
      ({ currentNodes }: { currentNodes: Node[] }) => useIllustrationTextures(runtime, currentNodes),
      { initialProps: { currentNodes: [illustratedNode] } },
    );
    rerender({ currentNodes: [illustratedNode, createTestNode({ id: 2 })] });

    await act(async () => {
      deferred.resolve(texture);
      await deferred.promise;
    });
    flushFrames();

    expect(result.current.get(IMAGE)).toBe(texture);
    expect(texture.destroy).not.toHaveBeenCalled();
    expect(mockedLoad).toHaveBeenCalledTimes(1);
  });

  it("複数の画像のテクスチャをすべて返す", async () => {
    const first = createTexture();
    const second = createTexture();
    mockedLoad.mockImplementation(async (_TextureClass, url) => (url === IMAGE ? first : second));

    const { result } = renderHook(() => useIllustrationTextures(runtime, [
      illustratedNode,
      createTestNode({ id: 2, illustration: OTHER_IMAGE }),
    ]));
    await settleLoads();
    flushFrames();

    expect(result.current.size).toBe(2);
    expect(result.current.get(IMAGE)).toBe(first);
    expect(result.current.get(OTHER_IMAGE)).toBe(second);
  });

  it("読み込みに失敗しても、例外を投げず、そのテクスチャは無いまま", async () => {
    const failure = Promise.reject(new Error("decode failed"));
    mockedLoad.mockReturnValue(failure);

    const { result } = renderHook(() => useIllustrationTextures(runtime, [illustratedNode]));
    await act(async () => {
      await failure.catch(() => undefined);
    });

    expect(result.current.size).toBe(0);
  });

  it("読み込みに失敗した画像は、nodes が変わっても読み込み直さない", async () => {
    const failure = Promise.reject(new Error("decode failed"));
    mockedLoad.mockReturnValue(failure);
    const { result, rerender } = renderHook(
      ({ currentNodes }: { currentNodes: Node[] }) => useIllustrationTextures(runtime, currentNodes),
      { initialProps: { currentNodes: [illustratedNode] } },
    );
    await act(async () => {
      await failure.catch(() => undefined);
    });

    rerender({ currentNodes: [illustratedNode, createTestNode({ id: 2, illustration: IMAGE })] });

    expect(mockedLoad).toHaveBeenCalledTimes(1);
    expect(result.current.size).toBe(0);
  });

  it("1枚の読み込みに失敗しても、ほかの画像のテクスチャは返る", async () => {
    const texture = createTexture();
    mockedLoad.mockImplementation((_Texture, url) => (
      url === IMAGE ? Promise.reject(new Error("decode failed")) : Promise.resolve(texture)
    ));
    const nodes = [illustratedNode, createTestNode({ id: 2, illustration: OTHER_IMAGE })];

    const { result } = renderHook(() => useIllustrationTextures(runtime, nodes));
    await settleLoads();
    flushFrames();

    expect(result.current.get(OTHER_IMAGE)).toBe(texture);
    expect(result.current.has(IMAGE)).toBe(false);
  });

  it("runtime が null の間は、何も読み込まない", () => {
    const { result } = renderHook(() => useIllustrationTextures(null, [illustratedNode]));

    expect(mockedLoad).not.toHaveBeenCalled();
    expect(result.current.size).toBe(0);
  });

  it("アンマウント時に、テクスチャを destroy する", async () => {
    const texture = createTexture();
    mockedLoad.mockResolvedValue(texture);
    const { result, unmount } = renderHook(() => useIllustrationTextures(runtime, [illustratedNode]));
    await settleLoads();
    flushFrames();
    expect(result.current.has(IMAGE)).toBe(true);

    unmount();

    expect(texture.destroy).toHaveBeenCalledWith(true);
  });

  it("アンマウント後に読み込みが終わったテクスチャは、すぐに destroy する", async () => {
    const texture = createTexture();
    const deferred = createDeferred<Texture>();
    mockedLoad.mockReturnValueOnce(deferred.promise);
    const { unmount } = renderHook(() => useIllustrationTextures(runtime, [illustratedNode]));

    unmount();
    await act(async () => {
      deferred.resolve(texture);
      await deferred.promise;
    });

    expect(texture.destroy).toHaveBeenCalledWith(true);
  });

  it("runtime が変わると、前の runtime のテクスチャを destroy して、新しい runtime で読み込み直す", async () => {
    const first = createTexture();
    const second = createTexture();
    mockedLoad.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const nextRuntime = { app: {}, constructors: { Texture: {} } } as unknown as PixiRuntime;
    const { result, rerender } = renderHook(
      ({ currentRuntime }: { currentRuntime: PixiRuntime }) =>
        useIllustrationTextures(currentRuntime, [illustratedNode]),
      { initialProps: { currentRuntime: runtime } },
    );
    await settleLoads();
    flushFrames();
    expect(result.current.get(IMAGE)).toBe(first);

    rerender({ currentRuntime: nextRuntime });

    expect(first.destroy).toHaveBeenCalledWith(true);
    expect(result.current.has(IMAGE)).toBe(false);
    await settleLoads();
    flushFrames();
    expect(result.current.get(IMAGE)).toBe(second);
    expect(mockedLoad).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] 3. `cd client && npx jest src/components/map/__tests__/useIllustrationTextures.test.tsx` を実行し、**全件 PASS（GREEN）** を確認する（実装を変えていないので、`flushFrames()` は空のキューに対する no-op、`settleLoads()` は完了の `then` を流すだけ）。失敗するテストがあれば、実装は変えずに、そのテストの変換が設計書のテスト方針（解決 → `flushFrames()` → 確認、期待値は不変）から外れていないかを見直す。
- [ ] 4. `cd client && npx eslint src/components/map/__tests__/useIllustrationTextures.test.tsx` が通ることを確認する（`waitFor` の未使用 import が残っていないこと）。

---

### Task 2: テクスチャ完了を 1 フレームに束ねる（TDD）

**Files**

- 変更: `client/src/components/map/__tests__/useIllustrationTextures.test.tsx`（Task 1 の状態に追記）
- 変更: `client/src/components/map/useIllustrationTextures.ts`

**Interfaces（前タスクから。このテストファイルの中のローカル）**: Task 1 の `Interfaces` のとおり。`frameQueue`（`pending` / `requests` / `cancels`）、`flushFrames()`、`settleLoads()`、`createTexture()`、`createDeferred()`、`IMAGE`、`OTHER_IMAGE`、`runtime`、`illustratedNode`、`mockedLoad`。`describe` の `beforeEach` は `jest.clearAllMocks(); installFrameQueue();`、`afterEach` は `restoreFrameApis();`。

**Interfaces（このタスクが作る）**

```ts
// client/src/components/map/useIllustrationTextures.ts（公開 API は変えない）
export function useIllustrationTextures(
  runtime: PixiRuntime | null,
  nodes: readonly Node[],
): ReadonlyMap<string, Texture>;

// 内部（export しない）
type FrameScheduler = ReturnType<typeof createBrowserFrameScheduler>;
type TextureSession = {
  runtime: PixiRuntime;
  requested: Set<string>;
  textures: Map<string, Texture>;
  disposed: boolean;
  pendingFrame: number | null; // 保留中のフレームの id。無ければ null
  scheduler: FrameScheduler; // session の作成時（effect の中）に生成する
};
function scheduleFlush(session: TextureSession, setLoaded: (loaded: LoadedTextures) => void): void;
```

**手順**

- [ ] 1. テストファイルの先頭 import の下（`const illustratedNode` の近く）に定数 `THIRD_IMAGE` を足す。

```tsx
const THIRD_IMAGE = "data:image/jpeg;base64,CCCC";
```

- [ ] 2. テストファイルの `settleLoads` の定義の直後（`describe` の前）に、次のローカルのヘルパーを足す。

```tsx
// 戻り値の Map の同一性が変わった回数（初期の参照を除く）を数えるプローブ。
// renders は「破棄後のコールバックが setLoaded を呼ばない」確認にだけ使う。
function renderTexturesProbe(initialRuntime: PixiRuntime | null, initialNodes: readonly Node[]) {
  const seen: ReadonlyMap<string, Texture>[] = [];
  const counts = { renders: 0 };
  const hook = renderHook(
    ({ currentRuntime, currentNodes }: { currentRuntime: PixiRuntime | null; currentNodes: readonly Node[] }) => {
      const textures = useIllustrationTextures(currentRuntime, currentNodes);
      counts.renders += 1;
      if (seen[seen.length - 1] !== textures) seen.push(textures);
      return textures;
    },
    { initialProps: { currentRuntime: initialRuntime, currentNodes: initialNodes } },
  );
  return {
    ...hook,
    counts,
    changeCount: () => seen.length - 1,
  };
}

// URL ごとに、完了の順序を制御できる読み込みを用意する（urls と同じ順の配列を返す）。
function mockLoadsByUrl(urls: readonly string[]) {
  const loads = urls.map(() => createDeferred<Texture>());
  mockedLoad.mockImplementation((_TextureClass, url) => loads[urls.indexOf(url)].promise);
  return loads;
}

async function resolveLoad(load: ReturnType<typeof createDeferred<Texture>>, texture: Texture) {
  await act(async () => {
    load.resolve(texture);
    await load.promise;
  });
}
```

- [ ] 3. `describe("useIllustrationTextures", …)` の末尾（最後の `it` の後、閉じる `});` の前）に、次の新しいテストをすべて追加する。

```tsx
  describe("完了を 1 フレームに束ねる", () => {
    it("同じフレームの前に3枚が完了すると、Map の同一性が1回だけ変わり、3件を含む", async () => {
      const urls = [IMAGE, OTHER_IMAGE, THIRD_IMAGE];
      const textures = urls.map(() => createTexture());
      const loads = mockLoadsByUrl(urls);
      const nodes = urls.map((url, index) => createTestNode({ id: index + 1, illustration: url }));
      const { result, changeCount } = renderTexturesProbe(runtime, nodes);

      await resolveLoad(loads[0], textures[0]);
      await resolveLoad(loads[1], textures[1]);
      await resolveLoad(loads[2], textures[2]);

      // フレームを流すまでは、Map は変わらない（完了ごとの更新をしない）
      expect(changeCount()).toBe(0);
      expect(frameQueue.requests).toHaveBeenCalledTimes(1);
      expect(frameQueue.pending.size).toBe(1);

      flushFrames();

      expect(changeCount()).toBe(1);
      expect(result.current.size).toBe(3);
      urls.forEach((url, index) => expect(result.current.get(url)).toBe(textures[index]));
      expect(frameQueue.requests).toHaveBeenCalledTimes(1);
    });

    it("1枚だけの完了でも、フレームの後に Map の同一性が1回だけ変わる", async () => {
      const texture = createTexture();
      const [load] = mockLoadsByUrl([IMAGE]);
      const { result, changeCount } = renderTexturesProbe(runtime, [illustratedNode]);

      await resolveLoad(load, texture);
      expect(changeCount()).toBe(0);
      expect(frameQueue.pending.size).toBe(1);

      flushFrames();

      expect(changeCount()).toBe(1);
      expect(result.current.get(IMAGE)).toBe(texture);
    });

    it("完了がフレームをまたぐと、Map の同一性は2回変わる", async () => {
      const urls = [IMAGE, OTHER_IMAGE];
      const first = createTexture();
      const second = createTexture();
      const loads = mockLoadsByUrl(urls);
      const nodes = urls.map((url, index) => createTestNode({ id: index + 1, illustration: url }));
      const { result, changeCount } = renderTexturesProbe(runtime, nodes);

      await resolveLoad(loads[0], first);
      expect(changeCount()).toBe(0);
      flushFrames();
      expect(changeCount()).toBe(1);
      expect(result.current.size).toBe(1);

      await resolveLoad(loads[1], second);
      // フレームのコールバックが pendingFrame を戻したので、新しいフレームが要求される
      expect(frameQueue.pending.size).toBe(1);
      expect(changeCount()).toBe(1);
      flushFrames();

      expect(changeCount()).toBe(2);
      expect(result.current.size).toBe(2);
      expect(frameQueue.requests).toHaveBeenCalledTimes(2);
    });

    it("1枚の読み込みに失敗しても、フレームの要求は成功した分の1回で、成功分だけが戻り値に入る", async () => {
      const texture = createTexture();
      mockedLoad.mockImplementation((_TextureClass, url) => (
        url === IMAGE ? Promise.reject(new Error("decode failed")) : Promise.resolve(texture)
      ));
      const nodes = [illustratedNode, createTestNode({ id: 2, illustration: OTHER_IMAGE })];
      const { result, changeCount } = renderTexturesProbe(runtime, nodes);

      await settleLoads();
      expect(frameQueue.requests).toHaveBeenCalledTimes(1);
      expect(changeCount()).toBe(0);

      flushFrames();

      expect(changeCount()).toBe(1);
      expect(result.current.size).toBe(1);
      expect(result.current.get(OTHER_IMAGE)).toBe(texture);
      expect(result.current.has(IMAGE)).toBe(false);
    });

    it("保留中に nodes が変わっても、フレームは取り消されず、読み込み済みのテクスチャが残る", async () => {
      const texture = createTexture();
      const loads = mockLoadsByUrl([IMAGE, OTHER_IMAGE]);
      const { result, rerender, changeCount } = renderTexturesProbe(runtime, [illustratedNode]);
      await resolveLoad(loads[0], texture);
      expect(frameQueue.pending.size).toBe(1);

      // IMAGE のノードを消し、別の URL（読み込みは終わらない）を足す
      rerender({
        currentRuntime: runtime,
        currentNodes: [createTestNode({ id: 2, illustration: OTHER_IMAGE })],
      });

      expect(frameQueue.cancels).not.toHaveBeenCalled();
      expect(frameQueue.pending.size).toBe(1);

      flushFrames();

      expect(changeCount()).toBe(1);
      expect(result.current.get(IMAGE)).toBe(texture);
      expect(texture.destroy).not.toHaveBeenCalled();
    });

    it("保留中のフレームがあるままアンマウントすると、フレームをキャンセルし、保留中のテクスチャを destroy する", async () => {
      const texture = createTexture();
      const [load] = mockLoadsByUrl([IMAGE]);
      const { unmount } = renderTexturesProbe(runtime, [illustratedNode]);
      await resolveLoad(load, texture);
      expect(frameQueue.pending.size).toBe(1);
      const [[frameId, callback]] = [...frameQueue.pending.entries()];

      unmount();

      expect(frameQueue.cancels).toHaveBeenCalledWith(frameId);
      expect(frameQueue.pending.size).toBe(0);
      expect(texture.destroy).toHaveBeenCalledTimes(1);
      expect(texture.destroy).toHaveBeenCalledWith(true);

      // キャンセルを逃れたコールバックが走っても、何も起きない（例外・二重の destroy）
      expect(() => act(() => callback(0))).not.toThrow();
      expect(texture.destroy).toHaveBeenCalledTimes(1);
    });

    it("runtime が変わると、保留中のフレームをキャンセルし、残ったコールバックは setLoaded を呼ばない", async () => {
      const first = createTexture();
      const nextRuntime = { app: {}, constructors: { Texture: {} } } as unknown as PixiRuntime;
      mockedLoad
        .mockReturnValueOnce(Promise.resolve(first))
        .mockReturnValueOnce(createDeferred<Texture>().promise); // 新しい runtime の読み込みは終わらない
      const { rerender, counts, changeCount } = renderTexturesProbe(runtime, [illustratedNode]);
      await settleLoads();
      expect(frameQueue.pending.size).toBe(1);
      const [[frameId, callback]] = [...frameQueue.pending.entries()];

      rerender({ currentRuntime: nextRuntime, currentNodes: [illustratedNode] });

      expect(frameQueue.cancels).toHaveBeenCalledWith(frameId);
      expect(frameQueue.pending.size).toBe(0);
      expect(first.destroy).toHaveBeenCalledWith(true);

      // 古い session のコールバックが走っても、setLoaded を呼ばない（再レンダリングが起きない）
      const rendersAfterRerender = counts.renders;
      const changesAfterRerender = changeCount();
      act(() => callback(0));
      expect(counts.renders).toBe(rendersAfterRerender);
      expect(changeCount()).toBe(changesAfterRerender);
    });

    it("アンマウント後に届いた完了は、destroy され、フレームを要求しない", async () => {
      const texture = createTexture();
      const [load] = mockLoadsByUrl([IMAGE]);
      const { unmount } = renderTexturesProbe(runtime, [illustratedNode]);
      expect(frameQueue.requests).not.toHaveBeenCalled();

      unmount();
      await resolveLoad(load, texture);

      expect(texture.destroy).toHaveBeenCalledWith(true);
      expect(frameQueue.requests).not.toHaveBeenCalled();
      expect(frameQueue.pending.size).toBe(0);
    });
  });
```

- [ ] 4. `cd client && npx jest src/components/map/__tests__/useIllustrationTextures.test.tsx` を実行し、**RED** を確認する。期待する結果と、その即時の失敗理由（現在の実装は完了ごとに `setLoaded` を呼び、フレームを一度も要求しない）:
  - 失敗する（RED）:
    - 「同じフレームの前に3枚が完了すると…」: `expect(changeCount()).toBe(0)` が `Received: 3` で失敗する。
    - 「1枚だけの完了でも…」: `expect(changeCount()).toBe(0)` が `Received: 1` で失敗する。
    - 「完了がフレームをまたぐと…」: 最初の `expect(changeCount()).toBe(0)` が `Received: 1` で失敗する。
    - 「1枚の読み込みに失敗しても、フレームの要求は…」: `expect(frameQueue.requests).toHaveBeenCalledTimes(1)` が `Received number of calls: 0` で失敗する。
    - 「保留中に nodes が変わっても…」: `expect(frameQueue.pending.size).toBe(1)` が `Received: 0` で失敗する。
    - 「保留中のフレームがあるままアンマウントすると…」: `expect(frameQueue.pending.size).toBe(1)` が `Received: 0` で失敗する。
    - 「runtime が変わると、保留中のフレームを…」: `expect(frameQueue.pending.size).toBe(1)` が `Received: 0` で失敗する。
  - 通る（GREEN。現状の保証を固定するガード）: 「アンマウント後に届いた完了は…」（現状はフレームを一切要求しないので通る。実装後も通ることが目的）、および Task 1 までの既存テスト。
  - いずれも assertion の失敗で、タイムアウトで落ちるものは無いこと。タイムアウトや型エラーで落ちるときは、テストの書き方を直す（実装はまだ変えない）。
- [ ] 5. `client/src/components/map/useIllustrationTextures.ts` を次の内容にする（ファイル全体）。

```ts
"use client";

import { useEffect, useRef, useState } from "react";
import { createBrowserFrameScheduler } from "@/components/map/browserMapVisibilityEnvironment";
import { loadIllustrationTexture } from "@/components/map/pixi/illustrationTextureLoader";
import type { PixiRuntime } from "@/components/map/pixi/pixiTypes";
import type { Node } from "@/types/node";
import type { Texture } from "pixi.js";

const NO_TEXTURES: ReadonlyMap<string, Texture> = new Map();

type FrameScheduler = ReturnType<typeof createBrowserFrameScheduler>;

// runtime ごとの読み込み状態。nodes が変わっても読み込み中の結果を捨てないように、
// 破棄の判断（disposed）は effect の実行ごとではなく runtime ごとに持つ。
// pendingFrame は、完了を state に反映するフレームの id（無ければ null）。
// クリーンアップがキャンセルできるよう、effect のクロージャではなく session に置く。
type TextureSession = {
  runtime: PixiRuntime;
  requested: Set<string>;
  textures: Map<string, Texture>;
  disposed: boolean;
  pendingFrame: number | null;
  scheduler: FrameScheduler;
};

type LoadedTextures = {
  runtime: PixiRuntime;
  textures: ReadonlyMap<string, Texture>;
};

// 完了のたびに state を更新せず、1 フレームにつき 1 回だけ最新の session.textures を丸ごと渡す。
// 保留中は追加で要求しない（張り直さないので、完了が続いても反映が先延ばしにならない）。
function scheduleFlush(session: TextureSession, setLoaded: (loaded: LoadedTextures) => void) {
  if (session.pendingFrame !== null) return;
  session.pendingFrame = session.scheduler.requestFrame(() => {
    // 先に戻すので、このコールバックの後に届いた完了は新しいフレームを要求できる
    session.pendingFrame = null;
    // キャンセルが間に合わなかった場合の保険（破棄の後に setState しない）
    if (session.disposed) return;
    setLoaded({ runtime: session.runtime, textures: new Map(session.textures) });
  });
}

export function useIllustrationTextures(
  runtime: PixiRuntime | null,
  nodes: readonly Node[],
): ReadonlyMap<string, Texture> {
  const [loaded, setLoaded] = useState<LoadedTextures | null>(null);
  const sessionRef = useRef<TextureSession | null>(null);

  // runtime が変わる・アンマウントするときは、保留中のフレームをキャンセルし、その runtime のテクスチャを破棄する
  // （フレームで反映する前のテクスチャも session.textures にあるので、ここで破棄される）。
  // マップの置き換えで使われなくなったテクスチャは、枚数が少なく、ここで破棄されるので、その場では破棄しない。
  useEffect(() => {
    if (runtime === null) return;
    const session: TextureSession = {
      runtime,
      requested: new Set(),
      textures: new Map(),
      disposed: false,
      pendingFrame: null,
      scheduler: createBrowserFrameScheduler(window, performance),
    };
    sessionRef.current = session;
    return () => {
      session.disposed = true;
      if (session.pendingFrame !== null) {
        session.scheduler.cancelFrame(session.pendingFrame);
        session.pendingFrame = null;
      }
      session.textures.forEach((texture) => texture.destroy(true));
      session.textures.clear();
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, [runtime]);

  useEffect(() => {
    const session = sessionRef.current;
    if (runtime === null || session === null || session.runtime !== runtime) return;

    for (const node of nodes) {
      const url = node.illustration;
      if (url === undefined || session.requested.has(url)) continue;
      session.requested.add(url);
      loadIllustrationTexture(runtime.constructors.Texture, url).then(
        (texture) => {
          if (session.disposed) {
            texture.destroy(true);
            return;
          }
          session.textures.set(url, texture);
          scheduleFlush(session, setLoaded);
        },
        // 読み込めない画像は、イラストなしのままにする（再試行しない。フレームも要求しない）
        () => {},
      );
    }
  }, [runtime, nodes]);

  return loaded !== null && loaded.runtime === runtime ? loaded.textures : NO_TEXTURES;
}
```

- [ ] 6. `cd client && npx jest src/components/map/__tests__/useIllustrationTextures.test.tsx` を実行し、**全件 PASS（GREEN）** を確認する。
- [ ] 7. `useIllustrationTextures` の利用側のテストと型を確認する: `cd client && npx jest src/components/map` と `cd client && npx tsc --noEmit` と `cd client && npx eslint src/components/map/useIllustrationTextures.ts src/components/map/__tests__/useIllustrationTextures.test.tsx`。すべて通ること。`MapStage` 側のテストが `requestAnimationFrame` を使わずに完了を待っている場合は、変更せずに結果を報告する（このフックの利用者は `MapStage` だけで、そのテストがこのフックを実物のまま使っているなら、ここで失敗が出る）。

---

### Task 3: ドキュメントと全体の検証

**Files**

- 変更: `docs/architecture/overview.md`
- 変更: `docs/specifications/features.md`（実装後のレビューで追加）
- 変更: `ROADMAP.md`

**Interfaces（前タスクから）:** `useIllustrationTextures(runtime, nodes)` の公開 API は不変。内部で `createBrowserFrameScheduler(window, performance)` を session ごとに作り、`session.pendingFrame` に保留中のフレームの id を持つ。完了は 1 フレームに束ねられ、戻り値の Map の同一性が変わるのは束ねたフレームごと。クリーンアップは保留中のフレームを `cancelFrame` し、`disposed` を立てて全テクスチャを `destroy(true)` する。

**手順**

- [ ] 1. `docs/architecture/overview.md` の「マップステージ制御フック」の節の 1 行（行頭に 4 スペースのインデントが付いた `- \`useRenderedMapScene.ts\`, \`useIllustrationTextures.ts\`, \`useMapVisibilityTransition.ts\`: …` で始まる行。294 行付近）を、次のとおり書き換える。変更前の末尾は `…と \`destroy(true)\` 解放、160ms フェード Tween 調停。` で、**次の文を、`destroy(true)\` 解放、` の直後（`160ms フェード Tween 調停。` の前）に挿入する**。

  変更前:
  ```
  `PixiRuntime` ごとのイラスト `Texture` セッションキャッシュと `destroy(true)` 解放、160ms フェード Tween 調停。
  ```
  変更後:
  ```
  `PixiRuntime` ごとのイラスト `Texture` セッションキャッシュと `destroy(true)` 解放（読み込みの完了は `requestAnimationFrame`（`createBrowserFrameScheduler`）の 1 フレームに束ねて 1 回の state 更新にする。runtime の変更・アンマウントでは、保留中のフレームをキャンセルし、反映前のテクスチャも破棄する）、160ms フェード Tween 調停。
  ```

- [ ] 2. 同じファイルの「3.3 シーンツリー描画モデル」の「差分レンダリングの最適化」の最後の項目（`  - 単なる**パンやズーム（ビューポート変化）**の際は、…不要なオブジェクト再生成が一切発生しません。` で始まる行。659 行付近）の直後に、次の 1 項目を挿入する（同じインデント `  - `）。

  ```
  - イラストの `Texture` を持つノードの描画入力には、自身のテクスチャ（`textures.get(node.illustration)` の値）が入ります。テクスチャの Map の同一性が変わるとシーンの effect が再実行され、ノードごとの描画入力が比較されます。作り直されるのは、自身のテクスチャが新しく届いて値が変わったノードだけで、ほかのノードの Container は再利用されます。Map の同一性が変わるのは、完了を束ねたフレーム（`useIllustrationTextures` の `requestAnimationFrame` 1 回）ごとで、完了した画像 1 枚ごとではありません。
  ```

  （行頭は、直前の項目と同じ 2 スペースのインデント + `- `。上の例のとおりに挿入し、直前の項目の子項目にしない。）

- [ ] 3. **（実装後のレビューで追加）** `docs/specifications/features.md` の §7.3「Pixi `Texture` のセッション管理と GPU リソース解放」の項目（863 行付近）を、現行の文面に当たる次の最終テキストにする。見出しの行（`- **Pixi \`Texture\` のセッション管理と GPU リソース解放** …`）は変更しない。変更・追加するのは、`TextureSession` のフィールド一覧（`pendingFrame`・`scheduler` を追記）、完了を 1 フレームに束ねる新しい項目、アンマウント・クリーンアップの項目（保留中のフレームの取り消しと反映前のテクスチャの破棄を追記）。実装後は、このブロックと一致することを確認する。

  ```
- **Pixi `Texture` のセッション管理と GPU リソース解放** (`useIllustrationTextures.ts`, `illustrationTextureLoader.ts`):
  - `useIllustrationTextures(runtime, nodes)` は、`PixiRuntime` インスタンスごとに独立した `TextureSession`（`requested: Set<string>`, `textures: Map<string, Texture>`, `disposed: boolean`, `pendingFrame: number | null`, `scheduler: FrameScheduler`）を生成・管理します。
  - 読み込みの完了は 1 枚ごとに state へ反映せず、`requestAnimationFrame`（`createBrowserFrameScheduler`）の 1 フレームに束ねて 1 回だけ反映します。保留中のフレームの id は `session.pendingFrame` に持ち、保留中はフレームを追加で要求しません。
  - 各ノードの `node.illustration`（Data URL）を走査し、未リクエストの URL を `session.requested.add(url)` に記録したうえで `loadIllustrationTexture` を非同期実行します。デコードに失敗（`image.onerror` 等）した場合も URL は `session.requested` に残るため、再レンダリング時に壊れた Data URL に対して無限リトライが発生するのを防ぎます。
  - コンポーネントのアンマウント時や `PixiRuntime` の再生成（クリーンアップ）時には、`session.disposed = true` を設定し、保留中のフレームを取り消したうえで、キャッシュ済みの全テクスチャ（読み込みは終わったが反映前のものを含む）に対して `texture.destroy(true)` を呼び出してベーステクスチャを含む GPU メモリを確実に解放します（非同期デコード完了時点で既に `session.disposed === true` だった場合もその場で `texture.destroy(true)` を実行します。なお、同一 `runtime` 内でノード削除やマップ置換により使われなくなったテクスチャは枚数が少ないためその場では個別破棄せず、`runtime` 終了時にまとめて `destroy(true)` で解放する設計となっています）。
  ```

- [ ] 4. `ROADMAP.md` の「現在地」に、#117 の行を足す。`- かんばん #116（share_links・share_revisions の索引定義）` で始まる行の**直後**（次の行の直前）に、次の 1 行を挿入する。#115 の行（`- #115（D1・R2・共同編集 Worker・Resend への fetch にタイムアウトを入れる）が完了（ロードマップ外・かんばん #115）。…`）と同じ形式（箇条書き 1 行、先頭が `- #番号（要約）が完了（ロードマップ外・かんばん #番号）。`）で書く。

  ```
  - #117（イラストのテクスチャ読み込み完了を束ねる）が完了（ロードマップ外・かんばん #117）。`useIllustrationTextures` は、読み込みの完了ごとに `setLoaded` を呼ぶのをやめ、1 フレームに束ねて 1 回だけ呼ぶようにした。完了のたびに `session.textures` へ書き込み、`session.pendingFrame` が `null` のときだけ、既存の `createBrowserFrameScheduler`（`requestAnimationFrame`、無ければ `setTimeout(16)`）でフレームを 1 つ要求する。フレームのコールバックは `pendingFrame` を戻し、`disposed` を確認してから、最新の `session.textures` を丸ごとコピーして渡す。runtime の変更・アンマウントでは、保留中のフレームを `cancelFrame` し、反映前のテクスチャも `destroy(true)` する。失敗した読み込みはフレームを要求せず、nodes の変化は保留中のフレームを取り消さない。却下した案は、`queueMicrotask`（別のタスクで届く完了を束ねられない）、`setTimeout` の固定の窓（待ち時間が大きくフレームと揃わない）、rAF とタイムアウトの併用（非表示タブで利点が無く分岐が増える）、完了ごとの更新を残して Map のコピーだけ減らす案（更新回数が減らない）。Sprite のテクスチャだけを差し替える差分更新は対象外（`renderMapNodes` の描画入力と保持の単位の設計変更で、サイズが「小」を超える。必要なら新カードにする）。更新回数は、ローカルの rAF のキュー（偽タイマーなし）を使った Jest のテストで、戻り値の Map の同一性が変わった回数として測った（同じフレームの前に 3 枚が完了して 1 回、フレームをまたいで 2 回、1 枚だけで 1 回、失敗の混在、保留中のアンマウント・runtime の変更・nodes の変更）。実ブラウザでのフレーム時間・体感の計測は未実施（束ねで減るのは更新回数・`MapStage` の再レンダリング・`renderer.update` の差分判定・Map のコピーで、Container の作り直しの総数は変わらない見込み（未計測））。client の Jest と `npm run verify` で確認済み。
  ```

  この行の末尾の「`npm run verify` で確認済み」は、手順 5 が成功して初めて事実になる。手順 5 が失敗した場合は、この文言を実際の結果に合わせて直す（確認できていないことを「確認済み」と書いたまま残さない）。

  「最終更新:」の日付は、すでに `2026-12-12` になっているので変更しない（確認だけする。違っていれば `2026-12-12` にする）。実装を終えていない項目は完了にしない（今回の変更は #117 の行だけ）。

- [ ] 5. `cd client && npm run verify` を実行し、すべて成功することを確認する（`tailwind:scan`・lint・typecheck・Jest・build）。失敗した場合は、原因が今回の変更か既存かを切り分けて報告する（今回の変更が原因なら修正し、再実行する）。成功した後に、手順 4 の ROADMAP の「確認済み」の文言が事実と一致していることを確認する。失敗したまま進める場合は、ROADMAP の該当文言を事実に合わせて直す。
- [ ] 6. `git status --short` で、変更ファイルが次の 5 つ（新規の設計書・本プランを除く）だけであることを確認する: `client/src/components/map/useIllustrationTextures.ts`、`client/src/components/map/__tests__/useIllustrationTextures.test.tsx`、`docs/architecture/overview.md`、`docs/specifications/features.md`、`ROADMAP.md`。コミットはしない。

---

## Spec coverage

| 設計書の要件・決めたこと | 対応するタスク・手順 |
| --- | --- |
| 要件 1: 完了ごとに `setLoaded` を呼ばず、`createBrowserFrameScheduler` 経由の 1 フレームにまとめる。`pendingFrame` が `null` でない間は追加で要求しない | Task 2 手順 5（`scheduleFlush`）、手順 3 の「3枚が完了…」（`requests` が 1 回） |
| 要件 2: フレームで最新の `session.textures` を丸ごとコピーして 1 回。N 枚で 1 回・N 件 | Task 2 手順 3 の「3枚が完了…」 |
| 要件 3: フレームをまたぐと 2 回 | Task 2 手順 3 の「完了がフレームをまたぐと…」 |
| 要件 4: 1 枚だけでも反映される（1 回） | Task 2 手順 3 の「1枚だけの完了でも…」 |
| 要件 5: 保留中のアンマウント・runtime 変更で `cancelFrame`、`setLoaded` なし、`disposed` の保険、保留中のテクスチャも `destroy(true)` | Task 2 手順 3 の「保留中のフレームがあるままアンマウント…」「runtime が変わると…」、手順 5（クリーンアップ・コールバック先頭の `disposed`） |
| 要件 6: 破棄後の完了は `destroy(true)` し、フレームを要求しない | Task 2 手順 3 の「アンマウント後に届いた完了は…」、既存のテスト（Task 1） |
| 要件 7: 失敗はフレームを要求せず、`textures` を変えず、ほかを妨げず、再読み込みしない | Task 2 手順 3 の「1枚の読み込みに失敗しても…」、既存の「読み込みに失敗した画像は…読み込み直さない」（Task 1） |
| 要件 8: nodes の変化で保留中のフレームを取り消さない | Task 2 手順 3 の「保留中に nodes が変わっても…」 |
| 要件 9: 戻り値の型・runtime 違いは空の Map・同じ URL は 1 回・アンマウント時の `destroy` は不変 | Task 1（既存テストの移行。期待値は不変）、Task 2 手順 6 |
| 要件 10: `pendingFrame` とスケジューラは `TextureSession` に持たせ、スケジューラは effect の中で生成 | Task 2 手順 5（`TextureSession`、session を作る effect） |
| 要件 11: `useRenderedMapScene`・`renderMapNodes`・保持レイヤーは変更しない | Global Constraints の変更してよいファイルの一覧、Task 3 手順 6 |
| 決めたこと 1・4・6: rAF + 既存スケジューラ、コールバックの順序（`null` に戻す → `disposed` → `setLoaded`）、1 枚も同じ経路 | Task 2 手順 5 |
| 決めたこと 2: 背景タブ用のタイムアウトは足さない | Task 2 手順 5（足していない）、Task 3 手順 4 の ROADMAP の記述 |
| 決めたこと 7: URL が消えてもテクスチャを残す | Task 2 手順 3 の「保留中に nodes が変わっても…」 |
| テスト方針: ローカルのキュー、`beforeEach` で取り付け・`afterEach` で復元、偽タイマー不使用、Map の同一性のプローブ、`waitFor` の置き換え | Task 1（キュー・移行）、Task 2 手順 2（プローブ）、Global Constraints |
| テスト方針: 既存テストの変更（`waitFor` → 解決 + `flushFrames()`）と、変更しないテスト | Task 1 手順 2（変更しない 4 テストは `flushFrames()` を足していない） |
| TDD: 束ねのテストを先に書き、現状で RED を確認 | Task 2 手順 3〜4（RED の理由を 1 件ずつ明記） |
| `npm run verify` | Task 3 手順 5 |
| 更新するドキュメント: `overview.md`（294 行付近と 3.3 節）、`features.md`（§7.3、実装後のレビューで追加）、`ROADMAP.md`（#117 の行・最終更新） | Task 3 手順 1〜4 |
| 適用する知見 L-108・L-399・L-040・L-037・L-001・L-203/L-355・docs 同期 | Global Constraints の「守る知見」、Task 2 のテストと実装 |
| 対象外（差分更新による Sprite の差し替え、並列数の制限、背景タブのタイムアウト、実ブラウザの計測） | 実装しない。Task 3 手順 4 の ROADMAP の記述に、対象外・未計測として書く |
