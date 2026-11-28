import { layoutNodeForest } from "@/domain/nodes/nodeAutoLayout";
import {
  anyNodeGeometryChanged,
  layoutNodesIfGeometryChanged,
  layoutNodesIfHeightsChanged,
  shouldLayoutAfterGeometryChange,
  shouldLayoutAfterHeightFit,
} from "@/domain/nodes/layoutNodesIfChanged";
import { RECT_HEIGHT, RECT_WIDTH } from "@/config/shapes";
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

describe("shouldLayoutAfterHeightFit", () => {
  it("auto かつ高さ変化があるときだけ true", () => {
    const previous = [createTestNode({ id: 1, height: RECT_HEIGHT })];
    const fitted = [{ ...previous[0]!, height: 120 }];
    expect(shouldLayoutAfterHeightFit(previous, fitted, "auto")).toBe(true);
    expect(shouldLayoutAfterHeightFit(previous, fitted, "manual")).toBe(false);
    expect(shouldLayoutAfterHeightFit(previous, previous, "auto")).toBe(false);
  });
});

describe("layoutNodesIfHeightsChanged", () => {
  beforeEach(() => {
    jest.mocked(layoutNodeForest).mockImplementation(actualLayout);
    jest.mocked(layoutNodeForest).mockClear();
  });

  it("manual または高さ不変なら fitted を返し layout しない", () => {
    const previous = [createTestNode({ id: 1, height: RECT_HEIGHT })];
    const fitted = [{ ...previous[0]!, height: 120 }];
    expect(layoutNodesIfHeightsChanged(previous, fitted, "manual")).toBe(fitted);
    expect(layoutNodeForest).not.toHaveBeenCalled();

    expect(layoutNodesIfHeightsChanged(previous, previous, "auto")).toBe(previous);
    expect(layoutNodeForest).not.toHaveBeenCalled();
  });

  it("auto かつ高さ変化なら layoutNodeForest の結果を返す", () => {
    const previous = [
      createTestNode({ id: 1, parentId: null, x: 0, y: 0, height: RECT_HEIGHT }),
      createTestNode({ id: 2, parentId: 1, x: 200, y: 0, height: RECT_HEIGHT }),
    ];
    const fitted = [
      previous[0]!,
      { ...previous[1]!, height: 140 },
    ];
    const result = layoutNodesIfHeightsChanged(previous, fitted, "auto");
    expect(layoutNodeForest).toHaveBeenCalledWith(fitted, undefined);
    expect(result).toEqual(actualLayout(fitted));
  });

  it("layout 失敗時は null", () => {
    const previous = [createTestNode({ id: 1, height: RECT_HEIGHT })];
    const fitted = [{ ...previous[0]!, height: 120 }];
    jest.mocked(layoutNodeForest).mockReturnValueOnce(null);
    expect(layoutNodesIfHeightsChanged(previous, fitted, "auto")).toBeNull();
  });
});

describe("anyNodeGeometryChanged", () => {
  it("幅または高さが変わっていれば true", () => {
    const previous = [
      createTestNode({ id: 1, width: RECT_WIDTH, height: RECT_HEIGHT }),
      createTestNode({ id: 2, width: 120, height: 80 }),
    ];
    expect(anyNodeGeometryChanged(previous, previous)).toBe(false);
    expect(
      anyNodeGeometryChanged(previous, [
        previous[0]!,
        { ...previous[1]!, width: 180 },
      ]),
    ).toBe(true);
    expect(
      anyNodeGeometryChanged(previous, [
        previous[0]!,
        { ...previous[1]!, height: 180 },
      ]),
    ).toBe(true);
  });
});

describe("shouldLayoutAfterGeometryChange", () => {
  it("auto かつ幅または高さ変化があるときだけ true", () => {
    const previous = [
      createTestNode({ id: 1, width: RECT_WIDTH, height: RECT_HEIGHT }),
    ];
    const wider = [{ ...previous[0]!, width: 180 }];
    const taller = [{ ...previous[0]!, height: 120 }];
    expect(shouldLayoutAfterGeometryChange(previous, wider, "auto")).toBe(true);
    expect(shouldLayoutAfterGeometryChange(previous, taller, "auto")).toBe(true);
    expect(shouldLayoutAfterGeometryChange(previous, wider, "manual")).toBe(false);
    expect(shouldLayoutAfterGeometryChange(previous, previous, "auto")).toBe(false);
  });
});

describe("layoutNodesIfGeometryChanged", () => {
  beforeEach(() => {
    jest.mocked(layoutNodeForest).mockImplementation(actualLayout);
    jest.mocked(layoutNodeForest).mockClear();
  });

  it("manual または geometry 不変なら next を返し layout しない", () => {
    const previous = [
      createTestNode({ id: 1, width: RECT_WIDTH, height: RECT_HEIGHT }),
    ];
    const next = [{ ...previous[0]!, width: 180 }];
    expect(layoutNodesIfGeometryChanged(previous, next, "manual")).toBe(next);
    expect(layoutNodeForest).not.toHaveBeenCalled();

    expect(layoutNodesIfGeometryChanged(previous, previous, "auto")).toBe(previous);
    expect(layoutNodeForest).not.toHaveBeenCalled();
  });

  it("auto かつ幅変化なら layoutNodeForest の結果を返す", () => {
    const previous = [
      createTestNode({ id: 1, parentId: null, x: 0, y: 0, width: RECT_WIDTH, height: RECT_HEIGHT }),
      createTestNode({ id: 2, parentId: 1, x: 200, y: 0, width: RECT_WIDTH, height: RECT_HEIGHT }),
    ];
    const next = [
      previous[0]!,
      { ...previous[1]!, width: 180 },
    ];
    const result = layoutNodesIfGeometryChanged(previous, next, "auto");
    expect(layoutNodeForest).toHaveBeenCalledWith(next, undefined);
    expect(result).toEqual(actualLayout(next));
  });

  it("layout 失敗時は null", () => {
    const previous = [
      createTestNode({ id: 1, width: RECT_WIDTH, height: RECT_HEIGHT }),
    ];
    const next = [{ ...previous[0]!, width: 180 }];
    jest.mocked(layoutNodeForest).mockReturnValueOnce(null);
    expect(layoutNodesIfGeometryChanged(previous, next, "auto")).toBeNull();
  });
});
