import { act, cleanup, render, screen } from "@testing-library/react";
import { ViewportFrameMinimap } from "@/components/map/ViewportFrameMinimap";
import type { ViewportFrame } from "@/components/map/useViewportFrameNotification";
import { createViewportFrameStore } from "@/components/map/viewportFrameStore";
import { createTestNode } from "@/testing/createTestNode";

function frame(offsetX: number): ViewportFrame {
  return {
    viewport: { offsetX, offsetY: 0, scale: 1 },
    screen: { width: 400, height: 300 },
  };
}

function renderConnected(store = createViewportFrameStore()) {
  render(
    <ViewportFrameMinimap
      nodes={[
        createTestNode({ id: 1, x: 0, y: 0, width: 40, height: 30, label: "a" }),
        createTestNode({ id: 2, x: 200, y: 100, width: 40, height: 30, label: "b" }),
      ]}
      visibleNodeIds={new Set([1])}
      onPanToWorldPoint={jest.fn()}
      viewportFrameStore={store}
    />,
  );
  return store;
}

describe("ViewportFrameMinimap", () => {
  beforeEach(() => {
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  });
  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
  });

  it("publish されるまでは何も描画しない", () => {
    renderConnected();
    expect(screen.queryByTestId("minimap-viewport-rect")).not.toBeInTheDocument();
    expect(document.querySelector("canvas")).toBeNull();
  });

  it("publish の後に Minimap を描画し、さらに publish すると矩形のスタイルが更新される", () => {
    const store = renderConnected();
    act(() => store.publish(frame(0)));
    const rect = screen.getByTestId("minimap-viewport-rect");
    const before = rect.style.left;

    act(() => store.publish(frame(-100)));
    expect(screen.getByTestId("minimap-viewport-rect").style.left).not.toBe(before);
  });
});
