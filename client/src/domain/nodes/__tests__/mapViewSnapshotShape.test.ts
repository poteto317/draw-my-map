import { isMapViewSnapshot } from "@/domain/nodes/mapViewSnapshotShape";
import { INVALID_MAP_VIEW_SNAPSHOT_CASES, VALID_MAP_VIEW_SNAPSHOT } from "@/testing/mapViewSnapshotCases";

describe("isMapViewSnapshot", () => {
  it.each<[string, unknown]>([
    ["すべての項目が正しい", VALID_MAP_VIEW_SNAPSHOT],
    ["ID がすべて null・空", { ...VALID_MAP_VIEW_SNAPSHOT, selectedNodeId: null, selectedNodeIds: [] }],
    ["フォーカスと折りたたみがある", { ...VALID_MAP_VIEW_SNAPSHOT, focusRootId: 1, collapsedNodeIds: [2, 3] }],
    ["scale が下限", { ...VALID_MAP_VIEW_SNAPSHOT, viewport: { offsetX: 0, offsetY: 0, scale: 0.25 } }],
    ["scale が上限", { ...VALID_MAP_VIEW_SNAPSHOT, viewport: { offsetX: 0, offsetY: 0, scale: 4 } }],
    ["解像度が固定", { ...VALID_MAP_VIEW_SNAPSHOT, resolutionMode: "high", autoResolutionLevel: "medium" }],
    ["余分な項目がある", { ...VALID_MAP_VIEW_SNAPSHOT, extra: "x" }],
  ])("受け付ける（%s）", (_name, value) => {
    expect(isMapViewSnapshot(value)).toBe(true);
  });

  it.each([
    ...INVALID_MAP_VIEW_SNAPSHOT_CASES,
    ["offsetX が NaN", { ...VALID_MAP_VIEW_SNAPSHOT, viewport: { offsetX: NaN, offsetY: 0, scale: 1 } }] as const,
    ["selectedNodeIds に空きがある", { ...VALID_MAP_VIEW_SNAPSHOT, selectedNodeIds: new Array(1) }] as const,
  ])("形の違う値は拒否する（%s）", (_name, value) => {
    expect(isMapViewSnapshot(value)).toBe(false);
  });
});
