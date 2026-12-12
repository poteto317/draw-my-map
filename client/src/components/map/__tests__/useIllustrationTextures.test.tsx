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
const THIRD_IMAGE = "data:image/jpeg;base64,CCCC";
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

describe("useIllustrationTextures", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedLoad.mockReset(); // once のキューと実装は clearAllMocks では消えないので、テストの失敗がほかのテストへ連鎖しないようにリセットする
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
});
