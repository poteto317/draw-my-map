import { areMapToursEqual, normalizeTour, projectTour } from "@/domain/map/mapTour";
import { createTestNode } from "@/testing/createTestNode";
import { INVALID_MAP_VIEW_SNAPSHOT_CASES, VALID_MAP_VIEW_SNAPSHOT } from "@/testing/mapViewSnapshotCases";
import type { MapViewSnapshot } from "@/types/mapViewSnapshot";
import type { Node } from "@/types/node";

function snapshot(overrides: Partial<MapViewSnapshot> = {}): MapViewSnapshot {
  return {
    viewport: { offsetX: 0, offsetY: 0, scale: 1 },
    selectedNodeId: null,
    selectedNodeIds: [],
    focusRootId: null,
    collapsedNodeIds: [],
    resolutionMode: "all",
    autoResolutionLevel: "all",
    ...overrides,
  };
}

const nodes: readonly Node[] = [
  createTestNode({ id: 1, parentId: null, label: "root" }),
  createTestNode({ id: 2, parentId: 1, label: "child" }),
];

const validStep = {
  id: "step-a",
  snapshot: snapshot({ selectedNodeId: 1, selectedNodeIds: [1] }),
  caption: "見出し",
};

const validTour = {
  version: 1 as const,
  title: "ツアー",
  steps: [validStep],
};

describe("projectTour", () => {
  it("steps が 0 件なら tour キーを出さない", () => {
    expect(projectTour({ version: 1, title: "下書き", steps: [] })).toEqual({});
    expect(projectTour(undefined)).toEqual({});
  });

  it("有効な tour をそのまま載せる", () => {
    expect(projectTour(validTour)).toEqual({ tour: validTour });
  });
});

describe("normalizeTour", () => {
  const nodeIdSet = new Set(nodes.map((node) => node.id));

  it("往復できる tour を正規化する", () => {
    expect(normalizeTour(validTour, nodeIdSet, nodes)).toEqual(validTour);
  });

  it("version / title が不正なら tour 全体を落とす", () => {
    expect(normalizeTour({ version: 2, title: "x", steps: [validStep] }, nodeIdSet, nodes)).toBeUndefined();
    expect(normalizeTour({ version: 1, title: "  ", steps: [validStep] }, nodeIdSet, nodes)).toBeUndefined();
    expect(normalizeTour({ version: 1, title: "あ".repeat(81), steps: [validStep] }, nodeIdSet, nodes)).toBeUndefined();
    expect(normalizeTour("nope", nodeIdSet, nodes)).toBeUndefined();
  });

  it("不正ステップだけ除外し、残りが 0 なら tour を落とす", () => {
    const raw = {
      version: 1,
      title: "混在",
      steps: [
        validStep,
        { id: "", snapshot: snapshot() },
        { id: "bad-snap", snapshot: { viewport: { offsetX: 0, offsetY: 0, scale: 0.1 } } },
        null,
      ],
    };
    expect(normalizeTour(raw, nodeIdSet, nodes)).toEqual({
      version: 1,
      title: "混在",
      steps: [validStep],
    });
    expect(
      normalizeTour({ version: 1, title: "空", steps: [{ id: "", snapshot: snapshot() }] }, nodeIdSet, nodes),
    ).toBeUndefined();
  });

  it("caption 不正はキャプション無しでステップを残す", () => {
    const raw = {
      version: 1,
      title: "c",
      steps: [
        { id: "s1", snapshot: snapshot(), caption: "" },
        { id: "s2", snapshot: snapshot(), caption: "あ".repeat(501) },
        { id: "s3", snapshot: snapshot(), caption: 123 },
      ],
    };
    expect(normalizeTour(raw, nodeIdSet, nodes)).toEqual({
      version: 1,
      title: "c",
      steps: [
        { id: "s1", snapshot: snapshot() },
        { id: "s2", snapshot: snapshot() },
        { id: "s3", snapshot: snapshot() },
      ],
    });
  });

  it("51 件超は先頭 50 件に切り詰める", () => {
    const steps = Array.from({ length: 51 }, (_, index) => ({
      id: `s${index}`,
      snapshot: snapshot(),
    }));
    const normalized = normalizeTour({ version: 1, title: "many", steps }, nodeIdSet, nodes);
    expect(normalized?.steps.length).toBe(50);
    expect(normalized?.steps[0]?.id).toBe("s0");
    expect(normalized?.steps[49]?.id).toBe("s49");
  });
});

describe("areMapToursEqual", () => {
  it("未定義同士は等価", () => {
    expect(areMapToursEqual(undefined, undefined)).toBe(true);
  });

  it("内容差分を検出する", () => {
    expect(areMapToursEqual(undefined, validTour)).toBe(false);
    expect(
      areMapToursEqual(validTour, { ...validTour, title: "別" }),
    ).toBe(false);
    expect(
      areMapToursEqual(validTour, {
        ...validTour,
        steps: [{ ...validStep, caption: "変更" }],
      }),
    ).toBe(false);
  });

  it("同一内容なら等価", () => {
    expect(areMapToursEqual(validTour, { ...validTour, steps: [...validTour.steps] })).toBe(true);
  });
});

describe("normalizeTour の表示の状態", () => {
  const nodeIdSet = new Set(nodes.map((node) => node.id));
  const tourWith = (rawSnapshot: unknown) => ({
    version: 1,
    title: "案内",
    steps: [validStep, { id: "step-b", snapshot: rawSnapshot }],
  });

  it.each(INVALID_MAP_VIEW_SNAPSHOT_CASES)("形の違うステップは除く（%s）", (_name, rawSnapshot) => {
    expect(normalizeTour(tourWith(VALID_MAP_VIEW_SNAPSHOT), nodeIdSet, nodes)?.steps).toHaveLength(2);
    expect(normalizeTour(tourWith(rawSnapshot), nodeIdSet, nodes)?.steps).toEqual([validStep]);
  });

  it("決まった項目だけを残し、余分な項目は落とす", () => {
    const raw = {
      ...VALID_MAP_VIEW_SNAPSHOT,
      extra: "x",
      viewport: { ...VALID_MAP_VIEW_SNAPSHOT.viewport, extra: "x" },
    };

    expect(normalizeTour(tourWith(raw), nodeIdSet, nodes)?.steps[1]).toEqual({
      id: "step-b",
      snapshot: VALID_MAP_VIEW_SNAPSHOT,
    });
  });

  it("無いノードの選択・フォーカス・折りたたみは、ステップを残して取り除く", () => {
    const raw = snapshot({ selectedNodeId: 99, selectedNodeIds: [99], focusRootId: 99, collapsedNodeIds: [1, 99] });

    expect(normalizeTour(tourWith(raw), nodeIdSet, nodes)?.steps[1]?.snapshot).toEqual(
      snapshot({ collapsedNodeIds: [1] }),
    );
  });

  it.each<[string, Partial<MapViewSnapshot>]>([
    ["選択", { selectedNodeId: 2, selectedNodeIds: [2] }],
    ["フォーカス", { focusRootId: 2 }],
    ["折りたたみ", { collapsedNodeIds: [2] }],
  ])("%sのノードが、渡した ID の集合に無いステップは除く", (_name, overrides) => {
    const family = [...nodes, createTestNode({ id: 3, parentId: 2, label: "grandchild" })];
    const raw = snapshot(overrides);

    expect(normalizeTour(tourWith(raw), new Set([1, 2, 3]), family)?.steps).toHaveLength(2);
    expect(normalizeTour(tourWith(raw), new Set([1, 3]), family)?.steps).toEqual([validStep]);
  });

  it("タイトルと注釈の長さは、絵文字を 1 文字と数える", () => {
    const tour = (title: string, caption: string) =>
      normalizeTour({ version: 1, title, steps: [{ ...validStep, caption }] }, nodeIdSet, nodes);

    expect(tour("😀".repeat(80), "😀".repeat(500))?.steps[0]?.caption).toBe("😀".repeat(500));
    expect(tour("😀".repeat(80), "😀".repeat(501))?.steps[0]).not.toHaveProperty("caption");
    expect(tour("😀".repeat(81), "注釈")).toBeUndefined();
  });
});
