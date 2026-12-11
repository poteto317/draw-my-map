import { preloadPixi } from "@/components/map/pixi/preloadPixi";

type PixiPreloadState = { fail: boolean; loads: number };

function pixiPreloadState(): PixiPreloadState {
  const g = globalThis as typeof globalThis & { __pixiPreloadState?: PixiPreloadState };
  if (!g.__pixiPreloadState) {
    g.__pixiPreloadState = { fail: false, loads: 0 };
  }
  return g.__pixiPreloadState;
}

jest.mock("pixi.js", () => {
  const g = globalThis as typeof globalThis & { __pixiPreloadState?: PixiPreloadState };
  const state = g.__pixiPreloadState ?? { fail: false, loads: 0 };
  g.__pixiPreloadState = state;
  state.loads += 1;
  if (state.fail) {
    throw new Error("chunk failed");
  }
  return { Application: jest.fn() };
});

describe("preloadPixi", () => {
  afterEach(() => {
    pixiPreloadState().fail = false;
  });

  it("同じ Promise を返し、解決後もそれを返す", async () => {
    const first = preloadPixi();
    const second = preloadPixi();

    expect(second).toBe(first);

    const pixi = await first;
    expect(pixi.Application).toEqual(expect.any(Function));
    expect(preloadPixi()).toBe(first);
  });

  it("reject した Promise は捨て、次の呼び出しが別の Promise で import をやり直す", async () => {
    jest.resetModules();
    const state = pixiPreloadState();
    state.fail = true;
    state.loads = 0;
    const { preloadPixi: load } = await import("@/components/map/pixi/preloadPixi");
    const first = load();
    expect(load()).toBe(first);
    await expect(first).rejects.toThrow("chunk failed");
    const loadsAfterReject = state.loads;

    state.fail = false;
    const retried = load();
    expect(retried).not.toBe(first);
    await expect(retried).resolves.toEqual(
      expect.objectContaining({ Application: expect.any(Function) }),
    );
    expect(state.loads).toBeGreaterThan(loadsAfterReject);
    expect(load()).toBe(retried);
  });
});
