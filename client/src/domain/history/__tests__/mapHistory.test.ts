import {
  MAP_HISTORY_LIMIT,
  areMapStatesEqual,
  beginMapHistoryGroup,
  cancelMapHistoryGroup,
  canRedoMapHistory,
  canUndoMapHistory,
  commitMapHistory,
  createMapHistory,
  finishMapHistoryGroup,
  previewMapHistory,
  redoMapHistory,
  undoMapHistory,
  wasDocumentReplacementApplied,
} from "@/domain/history/mapHistory";
import { DEFAULT_LAYOUT_SPACING } from "@/domain/persistence/mapDocumentLayoutSpacing";
import { createTestNode } from "@/testing/createTestNode";
import type { NodeMapState } from "@/types/nodeMapState";

function state(label: string, x = 0): NodeMapState {
  return {
    layoutMode: "manual",
    nodes: [createTestNode({ id: 1, label, x }), createTestNode({ id: 2, label: "other" })],
  };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const a = state("a");
const b = state("b");
const c = state("c");

describe("mapHistory", () => {
  it("commitでUndo/Redoできる", () => {
    const h = commitMapHistory(createMapHistory(a), b);

    expect(undoMapHistory(h).present).toEqual(a);
    expect(redoMapHistory(undoMapHistory(h)).present).toEqual(b);
    expect(canUndoMapHistory(h)).toBe(true);
    expect(canRedoMapHistory(h)).toBe(false);
  });

  it("同値のcommitは同じhistoryを返す", () => {
    const undone = undoMapHistory(commitMapHistory(createMapHistory(a), b));

    expect(commitMapHistory(undone, { ...a, nodes: a.nodes.map((n) => ({ ...n })) })).toBe(undone);
  });

  it("実変更のcommitはfutureを消す", () => {
    const undone = undoMapHistory(commitMapHistory(createMapHistory(a), b));

    expect(commitMapHistory(undone, c).future).toEqual([]);
  });

  it("空履歴のUndo/Redoは同じhistoryを返す", () => {
    const h = createMapHistory(a);

    expect(undoMapHistory(h)).toBe(h);
    expect(redoMapHistory(h)).toBe(h);
  });

  it("101回の変更でpastは100件に制限される", () => {
    let h = createMapHistory(state("s", 0));
    for (let i = 1; i <= MAP_HISTORY_LIMIT + 1; i += 1) h = commitMapHistory(h, state("s", i));
    expect(h.past).toHaveLength(MAP_HISTORY_LIMIT);

    let undoCount = 0;
    while (canUndoMapHistory(h)) {
      h = undoMapHistory(h);
      undoCount += 1;
    }
    expect(undoCount).toBe(MAP_HISTORY_LIMIT);
    expect(h.present).toEqual(state("s", 1));
    expect(undoMapHistory(h)).toBe(h);

    while (canRedoMapHistory(h)) h = redoMapHistory(h);
    expect(h.present).toEqual(state("s", MAP_HISTORY_LIMIT + 1));
    expect(h.future).toEqual([]);
  });

  it("グループ内のb->cは終了後に1件だけpastへ入る", () => {
    let h = beginMapHistoryGroup(commitMapHistory(createMapHistory(a), b));
    h = previewMapHistory(h, c);
    expect(h.past).toHaveLength(1);
    expect(canUndoMapHistory(h)).toBe(true);
    h = finishMapHistoryGroup(h);

    expect(h.past).toEqual([a, b]);
    expect(h.present).toEqual(c);
    expect(h.groupStart).toBeNull();
  });

  it("cancelMapHistoryGroup は present を groupStart に戻し past を積まない", () => {
    let h = beginMapHistoryGroup(commitMapHistory(createMapHistory(a), b));
    h = previewMapHistory(h, c);
    h = cancelMapHistoryGroup(h);

    expect(h.present).toEqual(b);
    expect(h.past).toEqual([a]);
    expect(h.groupStart).toBeNull();
    expect(canUndoMapHistory(h)).toBe(true);
  });

  it("グループ内で元に戻ればpast/futureを維持する", () => {
    const undone = undoMapHistory(commitMapHistory(createMapHistory(a), b));
    let h = beginMapHistoryGroup(undone);
    h = previewMapHistory(h, c);
    expect(canRedoMapHistory(h)).toBe(false);
    h = finishMapHistoryGroup(previewMapHistory(h, a));

    expect(h.past).toEqual(undone.past);
    expect(h.future).toEqual(undone.future);
    expect(h.groupStart).toBeNull();
    expect(canRedoMapHistory(h)).toBe(true);
  });

  it("pastが空でも、グループ内に実変更があればUndoでき、変更がなければUndoできない", () => {
    let h = beginMapHistoryGroup(createMapHistory(a));
    expect(canUndoMapHistory(h)).toBe(false);
    h = previewMapHistory(h, b);
    expect(canUndoMapHistory(h)).toBe(true);
    h = previewMapHistory(h, a);
    expect(canUndoMapHistory(h)).toBe(false);
  });

  it("グループなしのpreviewは単独編集になる", () => {
    const h = previewMapHistory(createMapHistory(a), b);

    expect(h.past).toEqual([a]);
    expect(previewMapHistory(h, b)).toBe(h);
  });

  it("進行中グループのUndo/Redoは先に終了処理する", () => {
    const base = commitMapHistory(createMapHistory(a), b);
    const grouped = previewMapHistory(beginMapHistoryGroup(base), c);

    const undone = undoMapHistory(grouped);
    expect(undone.present).toEqual(b);
    expect(undone.future).toEqual([c]);
    expect(undone.groupStart).toBeNull();
    expect(redoMapHistory(previewMapHistory(beginMapHistoryGroup(base), c)).present).toEqual(c);
  });

  it("commitは進行中グループを閉じてから単独編集する", () => {
    const grouped = previewMapHistory(beginMapHistoryGroup(createMapHistory(a)), b);
    const h = commitMapHistory(grouped, c);

    expect(h.past).toEqual([a, b]);
    expect(h.groupStart).toBeNull();
  });

  it("入力を変更せず、変更していないNode参照を共有する", () => {
    const input = deepFreeze(state("a"));
    const next = { ...input, nodes: [{ ...input.nodes[0], x: 5 }, input.nodes[1]] };
    const h = commitMapHistory(createMapHistory(input), next);

    expect(h.past[0]).toBe(input);
    expect(h.present.nodes[1]).toBe(input.nodes[1]);
  });

  describe("contentRevision", () => {
    it("createMapHistory は previousRevision+1 を入れ、省略時は 1", () => {
      expect(createMapHistory(a).contentRevision).toBe(1);
      expect(createMapHistory(a, 4).contentRevision).toBe(5);
    });

    it("グループ中の preview は present が変わるたびに 1 増やす", () => {
      const start = beginMapHistoryGroup(createMapHistory(a));
      const once = previewMapHistory(start, b);
      const twice = previewMapHistory(once, c);

      expect(once.contentRevision).toBe(start.contentRevision + 1);
      expect(twice.contentRevision).toBe(once.contentRevision + 1);
      expect(once.past).toEqual([]);
    });

    it("等価な commit は revision を増やさない", () => {
      const created = createMapHistory(a);
      const committed = commitMapHistory(created, b);
      const same = commitMapHistory(committed, state("b"));

      expect(committed.contentRevision).toBe(created.contentRevision + 1);
      expect(same).toBe(committed);
      expect(same.contentRevision).toBe(committed.contentRevision);
    });

    it("reset 相当の createMapHistory は直前番号+1 で 0 に戻らない", () => {
      const edited = commitMapHistory(createMapHistory(a), b);
      const reset = createMapHistory(state("a"), edited.contentRevision);

      expect(reset.contentRevision).toBe(edited.contentRevision + 1);
      expect(reset.contentRevision).toBeGreaterThan(0);
      expect(reset.past).toEqual([]);
      expect(reset.present).toEqual(a);
    });

    it("空でないグループの finish は present 不変なら revision を増やさない", () => {
      const start = beginMapHistoryGroup(createMapHistory(a));
      const previewed = previewMapHistory(start, b);
      const finished = finishMapHistoryGroup(previewed);

      expect(finished.present).toEqual(previewed.present);
      expect(finished.past).toEqual([a]);
      expect(previewed.contentRevision).toBe(start.contentRevision + 1);
      expect(finished.contentRevision).toBe(previewed.contentRevision);
    });

    it("undo と redo は present が変わるたびに revision を増やす", () => {
      const committed = commitMapHistory(createMapHistory(a), b);
      const undone = undoMapHistory(committed);
      const redone = redoMapHistory(undone);

      expect(undone.present).toEqual(a);
      expect(undone.contentRevision).toBe(committed.contentRevision + 1);
      expect(redone.present).toEqual(b);
      expect(redone.contentRevision).toBe(undone.contentRevision + 1);
    });

    it("世代が進んだ置換だけ適用済み。同じ番号は適用していない", () => {
      expect(wasDocumentReplacementApplied(3, 4)).toBe(true);
      expect(wasDocumentReplacementApplied(3, 3)).toBe(false);
    });

    it("cancel で present が戻ると revision は増え、past は積まない", () => {
      const start = beginMapHistoryGroup(createMapHistory(a));
      const previewed = previewMapHistory(start, b);
      const cancelled = cancelMapHistoryGroup(previewed);

      expect(cancelled.present).toEqual(a);
      expect(cancelled.past).toEqual([]);
      expect(cancelled.contentRevision).toBe(previewed.contentRevision + 1);
    });
  });

  describe("areMapStatesEqual", () => {
    const base = createTestNode({ id: 1 });
    const make = (node: Partial<typeof base>): NodeMapState => ({
      layoutMode: "manual",
      nodes: [{ ...base, ...node }],
    });

    it.each([
      ["id", { id: 9 }],
      ["parentId", { parentId: 3 }],
      ["x", { x: 1 }],
      ["y", { y: 1 }],
      ["width", { width: 1 }],
      ["height", { height: 1 }],
      ["label", { label: "z" }],
      ["importance", { importance: "high" as const }],
      ["illustration", { illustration: "data:x" }],
      ["links", { links: ["https://example.com/"] }],
      ["tags", { tags: ["重要"] }],
      ["sources", { sources: [{ title: "設計" }] }],
      ["mapLinks", { mapLinks: [{ targetMapId: "map-b", targetNodeId: 2 }] }],
    ])("%sの違いを検出する", (_name, override) => {
      expect(areMapStatesEqual(make({}), make(override))).toBe(false);
    });

    const n1 = createTestNode({ id: 1 });
    const n2 = createTestNode({ id: 2 });

    it.each<[string, NodeMapState, NodeMapState]>([
      ["配列順序", { layoutMode: "manual", nodes: [n1, n2] }, { layoutMode: "manual", nodes: [n2, n1] }],
      ["layoutMode", { layoutMode: "manual", nodes: [n1] }, { layoutMode: "auto", nodes: [n1] }],
      ["ノード数", { layoutMode: "manual", nodes: [n1] }, { layoutMode: "manual", nodes: [n1, n2] }],
    ])("%sの違いを検出する", (_name, left, right) => {
      expect(areMapStatesEqual(left, right)).toBe(false);
    });

    it("同内容なら参照が違っても等しい", () => {
      expect(areMapStatesEqual(make({}), make({}))).toBe(true);
    });

    describe("配列の値（links）", () => {
      const A = "https://example.com/a";
      const B = "https://example.org/b";
      const withLinks = (links: readonly string[]): NodeMapState => ({
        layoutMode: "manual",
        nodes: [createTestNode({ id: 1, links })],
      });

      it("内容が同じなら別の配列でも等しく、確定しても履歴を積まない（L-135）", () => {
        expect(areMapStatesEqual(withLinks([A, B]), withLinks([A, B]))).toBe(true);

        const committed = commitMapHistory(createMapHistory(withLinks([A])), withLinks([A]));
        expect(committed.past).toHaveLength(0);
      });

      it.each<[string, readonly string[], readonly string[]]>([
        ["要素が違う", [A], [B]],
        ["順が違う", [A, B], [B, A]],
        ["長さが違う", [A], [A, B]],
      ])("%s なら等しくない", (_name, left, right) => {
        expect(areMapStatesEqual(withLinks(left), withLinks(right))).toBe(false);
      });
    });

    describe("配列の値（tags）", () => {
      const withTags = (tags: readonly string[]): NodeMapState => ({
        layoutMode: "manual",
        nodes: [createTestNode({ id: 1, tags })],
      });

      it("内容が同じなら別の配列でも等しく、確定しても履歴を積まない（L-135）", () => {
        expect(areMapStatesEqual(withTags(["Python", "重要"]), withTags(["Python", "重要"]))).toBe(true);

        const committed = commitMapHistory(createMapHistory(withTags(["重要"])), withTags(["重要"]));
        expect(committed.past).toHaveLength(0);
      });

      it.each<[string, readonly string[], readonly string[]]>([
        ["表記が違う", ["Python"], ["python"]],
        ["順が違う", ["Python", "重要"], ["重要", "Python"]],
        ["長さが違う", ["Python"], ["Python", "重要"]],
      ])("%s なら等しくない", (_name, left, right) => {
        expect(areMapStatesEqual(withTags(left), withTags(right))).toBe(false);
      });
    });

    describe("配列の値（sources）", () => {
      const withSources = (
        sources: readonly { title: string; page?: string; url?: string }[] | undefined,
      ): NodeMapState => ({
        layoutMode: "manual",
        nodes: [createTestNode({ id: 1, ...(sources === undefined ? {} : { sources }) })],
      });

      it("内容が同じなら別の配列・別オブジェクトでも等しく、確定しても履歴を積まない（L-135）", () => {
        expect(
          areMapStatesEqual(
            withSources([{ title: "設計", page: "12" }]),
            withSources([{ title: "設計", page: "12" }]),
          ),
        ).toBe(true);

        const committed = commitMapHistory(
          createMapHistory(withSources([{ title: "設計" }])),
          withSources([{ title: "設計" }]),
        );
        expect(committed.past).toHaveLength(0);
      });

      it("未定義と空配列は等しい", () => {
        expect(areMapStatesEqual(withSources(undefined), withSources([]))).toBe(true);
      });

      it.each<[string, readonly { title: string; page?: string; url?: string }[], readonly { title: string; page?: string; url?: string }[]]>([
        ["表記が違う", [{ title: "Python" }], [{ title: "python" }]],
        ["ページが違う", [{ title: "設計", page: "1" }], [{ title: "設計", page: "2" }]],
        ["順が違う", [{ title: "A" }, { title: "B" }], [{ title: "B" }, { title: "A" }]],
        ["長さが違う", [{ title: "A" }], [{ title: "A" }, { title: "B" }]],
      ])("%s なら等しくない", (_name, left, right) => {
        expect(areMapStatesEqual(withSources(left), withSources(right))).toBe(false);
      });
    });

    describe("配列の値（mapLinks）", () => {
      type MapLinkInput = { targetMapId: string; targetNodeId?: number };
      const withMapLinks = (mapLinks: readonly MapLinkInput[] | undefined): NodeMapState => ({
        layoutMode: "manual",
        nodes: [createTestNode({ id: 1, ...(mapLinks === undefined ? {} : { mapLinks }) })],
      });

      it("内容が同じなら別の配列・別オブジェクトでも等しく、確定しても履歴を積まない（L-135）", () => {
        expect(
          areMapStatesEqual(
            withMapLinks([{ targetMapId: "map-b", targetNodeId: 2 }, { targetMapId: "map-c" }]),
            withMapLinks([{ targetMapId: "map-b", targetNodeId: 2 }, { targetMapId: "map-c" }]),
          ),
        ).toBe(true);

        const committed = commitMapHistory(
          createMapHistory(withMapLinks([{ targetMapId: "map-b", targetNodeId: 2 }])),
          withMapLinks([{ targetMapId: "map-b", targetNodeId: 2 }]),
        );
        expect(committed.past).toHaveLength(0);
      });

      it("未定義と空配列は等しい", () => {
        expect(areMapStatesEqual(withMapLinks(undefined), withMapLinks([]))).toBe(true);
      });

      it.each<[string, readonly MapLinkInput[], readonly MapLinkInput[]]>([
        ["マップが違う", [{ targetMapId: "map-b" }], [{ targetMapId: "map-c" }]],
        ["ノードが違う", [{ targetMapId: "map-b", targetNodeId: 1 }], [{ targetMapId: "map-b", targetNodeId: 2 }]],
        ["ノード指定の有無が違う", [{ targetMapId: "map-b" }], [{ targetMapId: "map-b", targetNodeId: 1 }]],
        ["順が違う", [{ targetMapId: "map-b" }, { targetMapId: "map-c" }], [{ targetMapId: "map-c" }, { targetMapId: "map-b" }]],
        ["長さが違う", [{ targetMapId: "map-b" }], [{ targetMapId: "map-b" }, { targetMapId: "map-c" }]],
      ])("%s なら等しくなく、確定すると履歴を積む", (_name, left, right) => {
        expect(areMapStatesEqual(withMapLinks(left), withMapLinks(right))).toBe(false);

        const committed = commitMapHistory(createMapHistory(withMapLinks(left)), withMapLinks(right));
        expect(committed.past).toHaveLength(1);
      });
    });

    describe("文書級 relations / groups", () => {
      const n1 = createTestNode({ id: 1 });
      const n2 = createTestNode({ id: 2 });
      const base = (extra: Partial<NodeMapState> = {}): NodeMapState => ({
        layoutMode: "manual",
        nodes: [n1, n2],
        ...extra,
      });

      it("relations だけ違うと等しくない", () => {
        expect(
          areMapStatesEqual(
            base(),
            base({
              relations: [{ id: 10, fromId: 1, toId: 2, kind: "related", directed: false }],
            }),
          ),
        ).toBe(false);
      });

      it("groups だけ違うと等しくない", () => {
        expect(
          areMapStatesEqual(
            base(),
            base({ groups: [{ id: 20, nodeIds: [1, 2], label: "" }] }),
          ),
        ).toBe(false);
      });

      it("未定義と空配列は等しく、配列順が違っても内容が同じなら等しい", () => {
        const withRelations: NodeMapState = base({
          relations: [
            { id: 10, fromId: 1, toId: 2, kind: "related", directed: false },
            { id: 11, fromId: 2, toId: 1, kind: "dependency", directed: true },
          ],
        });
        const reordered: NodeMapState = base({
          relations: [
            { id: 11, fromId: 2, toId: 1, kind: "dependency", directed: true },
            { id: 10, fromId: 1, toId: 2, kind: "related", directed: false },
          ],
        });
        expect(areMapStatesEqual(base(), base({ relations: [] }))).toBe(true);
        expect(areMapStatesEqual(base(), base({ groups: [] }))).toBe(true);
        expect(areMapStatesEqual(withRelations, reordered)).toBe(true);
      });
    });

    describe("文書級 tour", () => {
      const snapshot = {
        viewport: { offsetX: 0, offsetY: 0, scale: 1 },
        selectedNodeId: null,
        selectedNodeIds: [] as number[],
        focusRootId: null,
        collapsedNodeIds: [] as number[],
        resolutionMode: "all" as const,
        autoResolutionLevel: "all" as const,
      };
      const n1 = createTestNode({ id: 1 });
      const base = (extra: Partial<NodeMapState> = {}): NodeMapState => ({
        layoutMode: "manual",
        nodes: [n1],
        ...extra,
      });

      it("tour だけ違うと等しくない", () => {
        expect(
          areMapStatesEqual(
            base(),
            base({
              tour: {
                version: 1,
                title: "t",
                steps: [{ id: "s1", snapshot }],
              },
            }),
          ),
        ).toBe(false);
      });
    });

    describe("文書級 learn", () => {
      const n1 = createTestNode({ id: 1 });
      const base = (extra: Partial<NodeMapState> = {}): NodeMapState => ({
        layoutMode: "manual",
        nodes: [n1],
        ...extra,
      });

      it("learn だけ違うと等しくない", () => {
        expect(
          areMapStatesEqual(
            base(),
            base({
              learn: {
                version: 1,
                revealedNodeIds: [1],
              },
            }),
          ),
        ).toBe(false);
      });

      it("revealed の順序違いは等価", () => {
        const learn = { version: 1 as const, revealedNodeIds: [2, 1] };
        expect(areMapStatesEqual(base({ learn }), base({ learn: { ...learn, revealedNodeIds: [1, 2] } }))).toBe(true);
      });
    });

    describe("文書級 treeDirection / layoutSpacing / layoutStyle / branchLayouts", () => {
      const base = make({});

      it.each<[string, Partial<NodeMapState>]>([
        ["treeDirection", { treeDirection: "tb" }],
        ["layoutSpacing", { layoutSpacing: { ...DEFAULT_LAYOUT_SPACING, childGap: DEFAULT_LAYOUT_SPACING.childGap + 1 } }],
        ["layoutStyle", { layoutStyle: "radial" }],
        ["branchLayouts", { branchLayouts: [{ nodeId: 1, direction: "rl" }] }],
      ])("%s だけ違うと等しくない", (_name, override) => {
        expect(areMapStatesEqual(base, { ...base, ...override })).toBe(false);
        expect(areMapStatesEqual({ ...base, ...override }, base)).toBe(false);
      });

      it.each<[string, Partial<NodeMapState>]>([
        ["treeDirection", { treeDirection: "lr" }],
        ["layoutSpacing", { layoutSpacing: { ...DEFAULT_LAYOUT_SPACING } }],
        ["layoutStyle", { layoutStyle: "orthogonal" }],
        ["branchLayouts", { branchLayouts: [] }],
      ])("%s の未定義と既定値は等しい", (_name, override) => {
        expect(areMapStatesEqual(base, { ...base, ...override })).toBe(true);
        expect(areMapStatesEqual({ ...base, ...override }, base)).toBe(true);
      });
    });

    describe("比べる順", () => {
      const unreadable = <T extends object>(target: T, key: keyof T): T =>
        Object.defineProperty({ ...target }, key, {
          get: () => {
            throw new Error(`${String(key)} を読んだ`);
          },
        });

      it("ノード数が違えば、任意項目を比べない", () => {
        const left = unreadable<NodeMapState>({ layoutMode: "manual", nodes: [n1] }, "relations");
        expect(areMapStatesEqual(left, { layoutMode: "manual", nodes: [n1, n2] })).toBe(false);
      });

      it("任意項目が違えば、ノードの中身を比べない", () => {
        const left: NodeMapState = { layoutMode: "manual", nodes: [unreadable(n1, "label")] };
        expect(areMapStatesEqual(left, { layoutMode: "manual", nodes: [n1], learn: { version: 1, revealedNodeIds: [1] } }))
          .toBe(false);
      });
    });
  });
});
