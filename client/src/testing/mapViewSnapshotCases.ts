// テスト専用。本体のコードから import しない。
import type { MapViewSnapshot } from "@/types/mapViewSnapshot";

export const VALID_MAP_VIEW_SNAPSHOT: MapViewSnapshot = {
  viewport: { offsetX: 10, offsetY: -20, scale: 1 },
  selectedNodeId: 1,
  selectedNodeIds: [1],
  focusRootId: null,
  collapsedNodeIds: [],
  resolutionMode: "auto",
  autoResolutionLevel: "all",
};

function withViewport(viewport: unknown): unknown {
  return { ...VALID_MAP_VIEW_SNAPSHOT, viewport };
}

function withField(key: keyof MapViewSnapshot, value: unknown): unknown {
  return { ...VALID_MAP_VIEW_SNAPSHOT, [key]: value };
}

const { viewport } = VALID_MAP_VIEW_SNAPSHOT;

// 1 項目だけを壊した、表示の状態として受け付けない値（JSON から読める値だけ）
export const INVALID_MAP_VIEW_SNAPSHOT_CASES: readonly (readonly [string, unknown])[] = [
  ["値が null", null],
  ["値が文字列", "nope"],
  ["値が配列", []],
  ["viewport が無い", withViewport(undefined)],
  ["viewport が配列", withViewport([])],
  ["offsetX が文字列", withViewport({ ...viewport, offsetX: "0" })],
  ["offsetY が null", withViewport({ ...viewport, offsetY: null })],
  ["scale が文字列", withViewport({ ...viewport, scale: "1" })],
  ["scale が下限より小さい", withViewport({ ...viewport, scale: 0.1 })],
  ["scale が上限より大きい", withViewport({ ...viewport, scale: 4.1 })],
  ["selectedNodeId が小数", withField("selectedNodeId", 1.5)],
  ["selectedNodeId が無い", withField("selectedNodeId", undefined)],
  ["selectedNodeIds が配列でない", withField("selectedNodeIds", 1)],
  ["selectedNodeIds に文字列が混ざる", withField("selectedNodeIds", [1, "2"])],
  ["focusRootId が文字列", withField("focusRootId", "1")],
  ["collapsedNodeIds が配列でない", withField("collapsedNodeIds", {})],
  ["collapsedNodeIds に null が混ざる", withField("collapsedNodeIds", [null])],
  ["resolutionMode が未知", withField("resolutionMode", "low")],
  ["autoResolutionLevel が未知", withField("autoResolutionLevel", "low")],
  ["autoResolutionLevel が auto", withField("autoResolutionLevel", "auto")],
];
