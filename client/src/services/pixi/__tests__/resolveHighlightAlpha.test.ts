import { HIGHLIGHT_DIM_ALPHA } from "@/domain/nodes/highlightSets";
import { resolveHighlightAlpha } from "@/services/pixi/resolveHighlightAlpha";

describe("resolveHighlightAlpha", () => {
  it.each([
    { name: "強調の集合が空", highlighted: [], expected: 1 },
    { name: "両端とも対象", highlighted: [1, 2], expected: 1 },
    { name: "1 つ目の端だけ対象", highlighted: [1], expected: HIGHLIGHT_DIM_ALPHA },
    { name: "2 つ目の端だけ対象", highlighted: [2], expected: HIGHLIGHT_DIM_ALPHA },
    { name: "両端とも対象外", highlighted: [3], expected: HIGHLIGHT_DIM_ALPHA },
  ])("$name のとき $expected を返す", ({ highlighted, expected }) => {
    expect(resolveHighlightAlpha(1, 2, new Set(highlighted))).toBe(expected);
  });
});
