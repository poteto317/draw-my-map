import {
  shouldShowTouchFloatingToolbar,
  type TouchFloatingToolbarVisibilityInput,
} from "@/domain/map/touchFloatingToolbarVisibility";

function baseInput(
  overrides: Partial<TouchFloatingToolbarVisibilityInput> = {},
): TouchFloatingToolbarVisibilityInput {
  return {
    viewMode: "map",
    selectedNodeId: 1,
    selectedNodeIdsLength: 1,
    canvasSelectionIsNodes: true,
    pointerCoarse: true,
    editorModalsBlockEditing: false,
    learningActive: false,
    playingPresentation: false,
    storageBlocked: false,
    contextMenuOpen: false,
    ...overrides,
  };
}

describe("shouldShowTouchFloatingToolbar", () => {
  it("map・単一ノード選択・coarse・ブロッカーなしで表示", () => {
    expect(shouldShowTouchFloatingToolbar(baseInput())).toBe(true);
  });

  it("outline では非表示", () => {
    expect(shouldShowTouchFloatingToolbar(baseInput({ viewMode: "outline" }))).toBe(false);
  });

  it("選択 0 件では非表示", () => {
    expect(
      shouldShowTouchFloatingToolbar(
        baseInput({ selectedNodeId: null, selectedNodeIdsLength: 0 }),
      ),
    ).toBe(false);
  });

  it("選択 2 件以上では非表示", () => {
    expect(
      shouldShowTouchFloatingToolbar(
        baseInput({ selectedNodeIdsLength: 2 }),
      ),
    ).toBe(false);
  });

  it("selectedNodeId が null かつ長さ 1 でも非表示", () => {
    expect(
      shouldShowTouchFloatingToolbar(
        baseInput({ selectedNodeId: null, selectedNodeIdsLength: 1 }),
      ),
    ).toBe(false);
  });

  it("canvasSelection が nodes 以外では非表示", () => {
    expect(
      shouldShowTouchFloatingToolbar(baseInput({ canvasSelectionIsNodes: false })),
    ).toBe(false);
  });

  it("fine pointer では非表示", () => {
    expect(shouldShowTouchFloatingToolbar(baseInput({ pointerCoarse: false }))).toBe(false);
  });

  it.each([
    ["editorModalsBlockEditing", { editorModalsBlockEditing: true }],
    ["learningActive", { learningActive: true }],
    ["playingPresentation", { playingPresentation: true }],
    ["storageBlocked", { storageBlocked: true }],
    ["contextMenuOpen", { contextMenuOpen: true }],
  ] as const)("ブロッカー %s で非表示", (_label, overrides) => {
    expect(shouldShowTouchFloatingToolbar(baseInput(overrides))).toBe(false);
  });
});