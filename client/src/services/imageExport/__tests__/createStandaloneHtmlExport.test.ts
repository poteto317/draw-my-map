import { createStandaloneHtmlExport } from "@/services/imageExport/createStandaloneHtmlExport";
import { createTestNode } from "@/testing/createTestNode";

function parseHtml(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

function mockCanvasTextMeasure(width = 42): void {
  const context = {
    font: "",
    measureText: () => ({ width }) as TextMetrics,
  } as unknown as CanvasRenderingContext2D;
  jest.spyOn(document, "createElement").mockImplementation(() => (
    { getContext: () => context } as unknown as HTMLCanvasElement
  ));
}

describe("createStandaloneHtmlExport", () => {
  afterEach(() => jest.restoreAllMocks());

  it("空ノードでは null を返す", () => {
    const createElement = jest.spyOn(document, "createElement");

    expect(createStandaloneHtmlExport([], "旅行")).toBeNull();
    expect(createElement).not.toHaveBeenCalled();
  });

  it("1 ノード以上で html に svg 断片が含まれる", () => {
    mockCanvasTextMeasure();

    const result = createStandaloneHtmlExport(
      [createTestNode({
        id: 1, parentId: null, x: 10, y: 20,
        width: 120, height: 48, label: "中心ノード",
      })],
      "旅行",
    );

    expect(result).not.toBeNull();
    expect(result?.html).toMatch(/^<!DOCTYPE html>/i);
    const doc = parseHtml(result!.html);
    const svg = doc.body.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("xmlns")).toBe("http://www.w3.org/2000/svg");
    expect(doc.querySelector("title")?.textContent).toBe("旅行");
  });

  it("ラベルに < / & / 引用符があっても HTML 構造が壊れず textContent が正しい", () => {
    const label = `A<script>&"'B`;
    mockCanvasTextMeasure(Array.from(label).length * 10);

    const result = createStandaloneHtmlExport(
      [createTestNode({ x: 0, y: 0, label })],
      `Map<&>"'`,
    );

    expect(result).not.toBeNull();
    const doc = parseHtml(result!.html);
    expect(doc.querySelectorAll("script")).toHaveLength(0);
    expect(doc.body.querySelectorAll("svg")).toHaveLength(1);
    expect(doc.querySelector("title")?.textContent).toBe(`Map<&>"'`);

    const labelTexts = Array.from(doc.body.querySelectorAll("svg text tspan"))
      .map((el) => el.textContent)
      .filter((text) => text && text.length > 0);
    expect(labelTexts.join("")).toBe(label);
    expect(result!.html).not.toContain("<script>");
  });
});