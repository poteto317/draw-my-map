import { drawMarquee, isDrawableMarquee } from "@/components/map/pixi/renderMarquee";
import { createPixiTestHarness } from "../testing/pixiTestHarness";

describe("isDrawableMarquee", () => {
  it("null は描画対象にしない", () => {
    expect(isDrawableMarquee(null)).toBe(false);
  });

  it("有限な矩形は描画対象にする", () => {
    expect(isDrawableMarquee({ x: 10, y: 20, width: 100, height: 40 })).toBe(true);
  });

  it("幅や高さが 0 または負でも、有限であれば描画対象にする", () => {
    expect(isDrawableMarquee({ x: 10, y: 20, width: 0, height: 0 })).toBe(true);
    expect(isDrawableMarquee({ x: 10, y: 20, width: -5, height: -5 })).toBe(true);
  });

  it.each([
    ["x", { x: NaN, y: 20, width: 100, height: 40 }],
    ["y", { x: 10, y: Infinity, width: 100, height: 40 }],
    ["width", { x: 10, y: 20, width: -Infinity, height: 40 }],
    ["height", { x: 10, y: 20, width: 100, height: NaN }],
  ])("%s が有限でなければ描画対象にしない", (_name, rect) => {
    expect(isDrawableMarquee(rect)).toBe(false);
  });
});

describe("drawMarquee", () => {
  it("渡された Graphics に選択色系のラバーバンドを描き、ポインタを受けない", () => {
    const harness = createPixiTestHarness();
    const band = new harness.Graphics();
    band.eventMode = "static";

    drawMarquee(band as never, { x: 10, y: 20, width: 100, height: 40 });

    expect(harness.Graphics).toHaveBeenCalledTimes(1);
    expect(band.rect).toHaveBeenCalledWith(10, 20, 100, 40);
    expect(band.fill).toHaveBeenCalledWith({ color: 0x2563eb, alpha: 0.15 });
    expect(band.stroke).toHaveBeenCalledWith({ width: 1, color: 0x2563eb, alpha: 0.9 });
    expect(band.eventMode).toBe("none");
  });
});
