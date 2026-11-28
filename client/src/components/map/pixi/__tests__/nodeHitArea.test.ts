import { createTestNode } from "@/testing/createTestNode";
import { createNodeHitArea } from "@/components/map/pixi/nodeHitArea";
import {
  getFederatedPointerTypeForHitTest,
  resetFederatedPointerTypeForHitTest,
  setFederatedPointerTypeForHitTest,
} from "@/components/map/pixi/federatedPointerTypeScope";
import { TOUCH_NODE_HIT_PADDING_PX } from "@/domain/map/touchTabletConstants";

const node = createTestNode({ id: 1, x: 100, y: 50, width: 80, height: 40 });

describe("createNodeHitArea", () => {
  afterEach(() => {
    resetFederatedPointerTypeForHitTest();
  });

  it("touch 時だけ contains がパディング拡大する", () => {
    const hitArea = createNodeHitArea(node);
    setFederatedPointerTypeForHitTest("touch");
    expect(hitArea.contains(node.x - TOUCH_NODE_HIT_PADDING_PX, node.y)).toBe(true);
    setFederatedPointerTypeForHitTest("mouse");
    expect(hitArea.contains(node.x - TOUCH_NODE_HIT_PADDING_PX, node.y)).toBe(false);
    expect(hitArea.contains(node.x - 1, node.y)).toBe(false);
  });

  it("初期状態は mouse と同じ", () => {
    expect(getFederatedPointerTypeForHitTest()).toBe("mouse");
  });

  it("extraPadding 指定時は矩形外も contains する", () => {
    const extra = 4;
    const hitArea = createNodeHitArea(node, { extraPadding: extra });
    expect(hitArea.contains(node.x + node.width + extra, node.y + node.height / 2)).toBe(true);
    expect(hitArea.contains(node.x + node.width + extra + 1, node.y + node.height / 2)).toBe(false);
    expect(hitArea.contains(node.x - extra, node.y)).toBe(true);
    expect(hitArea.contains(node.x - extra - 1, node.y)).toBe(false);
  });

  it("touch パディングと extraPadding は大きい方を採用する", () => {
    const hitArea = createNodeHitArea(node, { extraPadding: 4 });
    setFederatedPointerTypeForHitTest("touch");
    expect(hitArea.contains(node.x - TOUCH_NODE_HIT_PADDING_PX, node.y)).toBe(true);
    expect(hitArea.contains(node.x - TOUCH_NODE_HIT_PADDING_PX - 1, node.y)).toBe(false);
  });
});