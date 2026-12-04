import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ILLUSTRATED_NODE_HEIGHT,
  RECT_HEIGHT,
  RECT_WIDTH,
} from "@/config/shapes";
import { layoutNodeForest } from "@/domain/nodes/nodeAutoLayout";
import {
  NODE_RESIZE_MAX_HEIGHT,
  NODE_RESIZE_MAX_WIDTH,
  replaceNodeRect,
  resolveNodeResizeCommit,
  resizeNodeFromHandle,
} from "@/domain/nodes/nodeResize";
import { createTestNode } from "@/testing/createTestNode";

jest.mock("@/domain/nodes/nodeAutoLayout", () => {
  const actual = jest.requireActual<typeof import("@/domain/nodes/nodeAutoLayout")>(
    "@/domain/nodes/nodeAutoLayout",
  );
  return {
    ...actual,
    layoutNodeForest: jest.fn(actual.layoutNodeForest),
  };
});

const actualLayout = jest.requireActual<typeof import("@/domain/nodes/nodeAutoLayout")>(
  "@/domain/nodes/nodeAutoLayout",
).layoutNodeForest;

const START = {
  x: 100,
  y: 200,
  width: 200,
  height: 100,
} as const;

describe("resizeNodeFromHandle — 辺（対辺固定）", () => {
  it("東辺: x/y/height 不変で幅だけ変わる", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "e",
        pointer: { x: 350, y: 250 },
        shiftKey: false,
      }),
    ).toEqual({ x: 100, y: 200, width: 250, height: 100 });
  });

  it("西辺: 右辺固定で x と幅が変わる", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "w",
        pointer: { x: 50, y: 250 },
        shiftKey: false,
      }),
    ).toEqual({ x: 50, y: 200, width: 250, height: 100 });
  });

  it("南辺: y/x/width 不変で高さだけ変わる", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "s",
        pointer: { x: 150, y: 360 },
        shiftKey: false,
      }),
    ).toEqual({ x: 100, y: 200, width: 200, height: 160 });
  });

  it("北辺: 下辺固定で y と高さが変わる", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "n",
        pointer: { x: 150, y: 150 },
        shiftKey: false,
      }),
    ).toEqual({ x: 100, y: 150, width: 200, height: 150 });
  });
});

describe("resizeNodeFromHandle — 角", () => {
  it("南東: 左上固定で両軸", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "se",
        pointer: { x: 350, y: 360 },
        shiftKey: false,
      }),
    ).toEqual({ x: 100, y: 200, width: 250, height: 160 });
  });

  it("北西: 右下固定で両軸", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "nw",
        pointer: { x: 50, y: 150 },
        shiftKey: false,
      }),
    ).toEqual({ x: 50, y: 150, width: 250, height: 150 });
  });

  it("北東: 左下固定", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "ne",
        pointer: { x: 350, y: 150 },
        shiftKey: false,
      }),
    ).toEqual({ x: 100, y: 150, width: 250, height: 150 });
  });

  it("南西: 右上固定", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "sw",
        pointer: { x: 50, y: 360 },
        shiftKey: false,
      }),
    ).toEqual({ x: 50, y: 200, width: 250, height: 160 });
  });
});

describe("resizeNodeFromHandle — clamp", () => {
  it("最小幅 RECT_WIDTH・最小高さ RECT_HEIGHT", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "se",
        pointer: { x: 110, y: 210 },
        shiftKey: false,
      }),
    ).toEqual({ x: 100, y: 200, width: RECT_WIDTH, height: RECT_HEIGHT });
  });

  it("イラスト有りは高さ下限 ILLUSTRATED_NODE_HEIGHT", () => {
    expect(
      resizeNodeFromHandle({
        start: { ...START, illustration: "data:image/png;base64,AA" },
        handle: "s",
        pointer: { x: 150, y: 210 },
        shiftKey: false,
      }),
    ).toEqual({
      x: 100,
      y: 200,
      width: 200,
      height: ILLUSTRATED_NODE_HEIGHT,
    });
  });

  it("最大 800×600", () => {
    expect(NODE_RESIZE_MAX_WIDTH).toBe(800);
    expect(NODE_RESIZE_MAX_HEIGHT).toBe(600);
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "se",
        pointer: { x: 2000, y: 2000 },
        shiftKey: false,
      }),
    ).toEqual({
      x: 100,
      y: 200,
      width: NODE_RESIZE_MAX_WIDTH,
      height: NODE_RESIZE_MAX_HEIGHT,
    });
  });

  it("西辺で最小幅に当たると右辺を保つ", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "w",
        pointer: { x: 280, y: 250 },
        shiftKey: false,
      }),
    ).toEqual({ x: 200, y: 200, width: RECT_WIDTH, height: 100 });
  });

  it("対辺越え（西が大きく右へ）は絶対値拡大せず右辺固定の最小幅", () => {
    // start 右辺=300。pointer x=500 は対辺越え。abs すると幅 200 に拡大してしまう
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "w",
        pointer: { x: 500, y: 250 },
        shiftKey: false,
      }),
    ).toEqual({ x: 200, y: 200, width: RECT_WIDTH, height: 100 });
  });

  it("対辺越え（東が大きく左へ）は左辺固定の最小幅", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "e",
        pointer: { x: -50, y: 250 },
        shiftKey: false,
      }),
    ).toEqual({ x: 100, y: 200, width: RECT_WIDTH, height: 100 });
  });

  it("対辺越え（北が大きく下へ）は下辺固定の最小高さ", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "n",
        pointer: { x: 150, y: 500 },
        shiftKey: false,
      }),
    ).toEqual({ x: 100, y: 240, width: 200, height: RECT_HEIGHT });
  });
});

describe("resizeNodeFromHandle — Shift 比", () => {
  it("角+Shift: 開始時アスペクト比を維持", () => {
    // start 200×100 → ratio 2。SE で幅 300 → 高さ 150
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "se",
        pointer: { x: 400, y: 400 },
        shiftKey: true,
      }),
    ).toEqual({ x: 100, y: 200, width: 300, height: 150 });
  });

  it("東辺+Shift: 左辺固定・y 不変で高さは比に合わせる", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "e",
        pointer: { x: 400, y: 999 },
        shiftKey: true,
      }),
    ).toEqual({ x: 100, y: 200, width: 300, height: 150 });
  });

  it("南辺+Shift: 上辺固定・x 不変で幅は比に合わせる", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "s",
        pointer: { x: 999, y: 400 },
        shiftKey: true,
      }),
    ).toEqual({ x: 100, y: 200, width: 400, height: 200 });
  });

  it("西辺+Shift: 右辺固定・N 側（y）固定で高さは比", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "w",
        pointer: { x: 0, y: 999 },
        shiftKey: true,
      }),
    ).toEqual({ x: 0, y: 200, width: 300, height: 150 });
  });

  it("北辺+Shift: 下辺固定・W 側（x）固定で幅は比", () => {
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "n",
        pointer: { x: 999, y: 100 },
        shiftKey: true,
      }),
    ).toEqual({ x: 100, y: 100, width: 400, height: 200 });
  });

  it("clamp 優先: 一方の軸が上限なら他軸は比どおりに寄せる（heightOut）", () => {
    // start 200×100。SE+Shift で幅を大きく取り高さ比は 幅/2 だが高さ max 600 で止まる場合、
    // 幅だけ先に max に当たるケース: 幅を 800 まで → 比どおり高さ 400（どちらも範囲内）
    // 高さが先に当たる: start を正方形寄りにして幅が max 前に高さが max
    const tallish = { x: 0, y: 0, width: 200, height: 400 }; // ratio 0.5
    // SE で pointer が大きく、比どおりだと w=1200 h=2400 → 両方超。両方不可 → 開始のまま（別 it）
    // 片方だけ: 幅駆動で h = w/0.5 = 2w。w=300 → h=600 ちょうど。w=350 → h=700→clamp h=600、w は比どおり w=300（寄せる）
    // 「当たった軸で止め、他軸は比どおりに寄せられる範囲まで」→ h clamp 600、比どおり w=300（寄せる）
    expect(
      resizeNodeFromHandle({
        start: tallish,
        handle: "se",
        pointer: { x: 350, y: 2000 },
        shiftKey: true,
      }),
    ).toEqual({ x: 0, y: 0, width: 300, height: 600 });
  });

  it("clamp 優先: widthOut 後も高さ clamp したら幅を比へ寄せる", () => {
    // start 200×400（比 0.5）。E+Shift で desiredW=50 → widthOut のみ（desiredH=100 は範囲内）。
    // 幅下限 100 へ寄せ → 高さ 200。仮に高さが clamp されても幅を比へ戻す（heightOut と対称）。
    const tallish = { x: 0, y: 0, width: 200, height: 400 };
    expect(
      resizeNodeFromHandle({
        start: tallish,
        handle: "e",
        pointer: { x: 50, y: 999 },
        shiftKey: true,
      }),
    ).toEqual({ x: 0, y: 0, width: RECT_WIDTH, height: 200 });
  });

  it("両軸が上限超えでも clamp 可能なら clamp 後の矩形（比維持）", () => {
    // start 200×100（比 2）。E+Shift で desiredW=1600 → desiredH=800 と両軸範囲外だが、
    // 幅を max 800 に寄せると高さ 400 は範囲内 → 800×400
    expect(
      resizeNodeFromHandle({
        start: START,
        handle: "e",
        pointer: { x: 100 + 1600, y: 999 },
        shiftKey: true,
      }),
    ).toEqual({ x: 100, y: 200, width: NODE_RESIZE_MAX_WIDTH, height: 400 });
  });

  it("両軸とも clamp 後も比を保てないときだけ開始寸法・座標のまま", () => {
    // すでに最小 100×60。さらに SE+Shift で縮小しても比維持のままでは進めない → 開始維持
    const atMin = {
      x: 100,
      y: 200,
      width: RECT_WIDTH,
      height: RECT_HEIGHT,
    };
    expect(
      resizeNodeFromHandle({
        start: atMin,
        handle: "se",
        pointer: { x: 105, y: 205 },
        shiftKey: true,
      }),
    ).toEqual(atMin);
  });
});

describe("replaceNodeRect", () => {
  it("対象の矩形だけ差し替え、無変更・locked は null", () => {
    const nodes = [
      createTestNode({ id: 1, x: 10, y: 20, width: RECT_WIDTH, height: RECT_HEIGHT }),
      createTestNode({ id: 2, x: 30, y: 40, width: 120, height: 80 }),
    ];
    const next = { x: 10, y: 20, width: 180, height: 140 };
    const replaced = replaceNodeRect(nodes, 1, next);
    expect(replaced).not.toBeNull();
    expect(replaced![0]).toMatchObject(next);
    expect(replaced![1]).toBe(nodes[1]);
    expect(replaceNodeRect(nodes, 1, {
      x: 10,
      y: 20,
      width: RECT_WIDTH,
      height: RECT_HEIGHT,
    })).toBeNull();
    expect(
      replaceNodeRect(
        [{ ...nodes[0]!, locked: true }, nodes[1]!],
        1,
        next,
      ),
    ).toBeNull();
  });

  it("非有限・範囲外は拒否（null）", () => {
    const nodes = [
      createTestNode({ id: 1, x: 10, y: 20, width: RECT_WIDTH, height: RECT_HEIGHT }),
    ];
    expect(replaceNodeRect(nodes, 1, {
      x: Number.NaN,
      y: 20,
      width: 180,
      height: 140,
    })).toBeNull();
    expect(replaceNodeRect(nodes, 1, {
      x: 10,
      y: 20,
      width: RECT_WIDTH - 1,
      height: 140,
    })).toBeNull();
    expect(replaceNodeRect(nodes, 1, {
      x: 10,
      y: 20,
      width: NODE_RESIZE_MAX_WIDTH + 1,
      height: 140,
    })).toBeNull();
    expect(replaceNodeRect(nodes, 1, {
      x: 10,
      y: 20,
      width: 180,
      height: NODE_RESIZE_MAX_HEIGHT + 1,
    })).toBeNull();
    expect(
      replaceNodeRect(
        [createTestNode({
          id: 1,
          x: 10,
          y: 20,
          width: RECT_WIDTH,
          height: ILLUSTRATED_NODE_HEIGHT,
          illustration: "data:image/png;base64,AA",
        })],
        1,
        { x: 10, y: 20, width: 180, height: RECT_HEIGHT },
      ),
    ).toBeNull();
  });
});

describe("resolveNodeResizeCommit", () => {
  beforeEach(() => {
    jest.mocked(layoutNodeForest).mockImplementation(actualLayout);
    jest.mocked(layoutNodeForest).mockClear();
  });

  it("manual では矩形差し替えのみ（layout しない）", () => {
    const start = [
      createTestNode({ id: 1, x: 10, y: 20, width: RECT_WIDTH, height: RECT_HEIGHT }),
    ];
    const next = { x: 10, y: 20, width: 180, height: 140 };
    const result = resolveNodeResizeCommit({
      startNodes: start,
      id: 1,
      next,
      layoutMode: "manual",
    });
    expect(result).toEqual([expect.objectContaining(next)]);
    expect(layoutNodeForest).not.toHaveBeenCalled();
  });

  it("無変更でも start 相当を返し null にしない", () => {
    const start = [
      createTestNode({ id: 1, x: 10, y: 20, width: RECT_WIDTH, height: RECT_HEIGHT }),
    ];
    const result = resolveNodeResizeCommit({
      startNodes: start,
      id: 1,
      next: { x: 10, y: 20, width: RECT_WIDTH, height: RECT_HEIGHT },
      layoutMode: "manual",
    });
    expect(result).toEqual(start);
  });

  it("auto+geometry 変化なら layoutNodeForest を呼ぶ", () => {
    const start = [
      createTestNode({
        id: 1,
        parentId: null,
        x: 0,
        y: 0,
        width: RECT_WIDTH,
        height: RECT_HEIGHT,
      }),
      createTestNode({
        id: 2,
        parentId: 1,
        x: 200,
        y: 0,
        width: RECT_WIDTH,
        height: RECT_HEIGHT,
      }),
    ];
    const next = { x: 200, y: 0, width: 180, height: RECT_HEIGHT };
    const result = resolveNodeResizeCommit({
      startNodes: start,
      id: 2,
      next,
      layoutMode: "auto",
    });
    expect(layoutNodeForest).toHaveBeenCalled();
    expect(result).not.toBeNull();
    expect(result!.find((node) => node.id === 2)).toMatchObject({
      width: 180,
      height: RECT_HEIGHT,
    });
  });

  it("auto+layout 失敗は null", () => {
    const start = [
      createTestNode({ id: 1, x: 10, y: 20, width: RECT_WIDTH, height: RECT_HEIGHT }),
    ];
    jest.mocked(layoutNodeForest).mockReturnValueOnce(null);
    expect(
      resolveNodeResizeCommit({
        startNodes: start,
        id: 1,
        next: { x: 10, y: 20, width: 180, height: 140 },
        layoutMode: "auto",
      }),
    ).toBeNull();
  });

  it("auto でも geometry 不変なら layout せず start 相当", () => {
    const start = [
      createTestNode({ id: 1, x: 10, y: 20, width: RECT_WIDTH, height: RECT_HEIGHT }),
    ];
    const result = resolveNodeResizeCommit({
      startNodes: start,
      id: 1,
      next: { x: 10, y: 20, width: RECT_WIDTH, height: RECT_HEIGHT },
      layoutMode: "auto",
    });
    expect(layoutNodeForest).not.toHaveBeenCalled();
    expect(result).toEqual(start);
  });

  it("範囲外 next は null", () => {
    const start = [
      createTestNode({ id: 1, x: 10, y: 20, width: RECT_WIDTH, height: RECT_HEIGHT }),
    ];
    expect(
      resolveNodeResizeCommit({
        startNodes: start,
        id: 1,
        next: { x: 10, y: 20, width: NODE_RESIZE_MAX_WIDTH + 1, height: 140 },
        layoutMode: "manual",
      }),
    ).toBeNull();
  });
});

describe("純関数契約", () => {
  it("pixi を import しない", () => {
    const source = readFileSync(resolve(__dirname, "../nodeResize.ts"), "utf8");
    expect(source).not.toMatch(/from\s+["'][^"']*pixi/i);
    expect(source).not.toMatch(/require\(["'][^"']*pixi/i);
  });
});

describe("Shift リサイズの対角固定と比率の限界", () => {
  it.each([
    ["ne", { x: 420, y: 180 }, { x: 100, y: 180, width: 240, height: 120 }],
    ["nw", { x: 60, y: 100 }, { x: 60, y: 180, width: 240, height: 120 }],
    ["sw", { x: 60, y: 320 }, { x: 60, y: 200, width: 240, height: 120 }],
  ] as const)("%s はポインターの矩形に収まる比率を選び、対角を固定する", (handle, pointer, expected) => {
    expect(resizeNodeFromHandle({ start: START, handle, pointer, shiftKey: true })).toEqual(expected);
  });

  it("幅を上限まで縮めても高さが足りなければ、高さの上限から幅を決める", () => {
    expect(resizeNodeFromHandle({
      start: { x: 30, y: 50, width: 200, height: 400 },
      handle: "e",
      pointer: { x: 2030, y: 400 },
      shiftKey: true,
    })).toEqual({ x: 30, y: 50, width: 300, height: NODE_RESIZE_MAX_HEIGHT });
  });

  it("開始比率の維持と寸法制約が両立しない場合は既存の矩形を保つ", () => {
    const start = { x: 10, y: 20, width: 600, height: 20 };
    expect(resizeNodeFromHandle({
      start, handle: "e", pointer: { x: 30010, y: 20 }, shiftKey: true,
    })).toEqual(start);
  });

  it("確定対象が見つからないかロック済みなら矩形を返さない", () => {
    const locked = createTestNode({ id: 1, locked: true, ...START });
    const input = { startNodes: [locked], next: { ...START, width: 300 }, layoutMode: "manual" as const };
    expect(resolveNodeResizeCommit({ ...input, id: 2 })).toBeNull();
    expect(resolveNodeResizeCommit({ ...input, id: locked.id })).toBeNull();
    expect(locked.width).toBe(START.width);
  });
});
