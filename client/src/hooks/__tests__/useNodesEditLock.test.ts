import { act, renderHook } from "@testing-library/react";
import { useNodes } from "@/hooks/useNodes";
import { planNodeSplit } from "@/domain/nodes/nodeSplit";
import { planNodeMerge } from "@/domain/nodes/nodeMerge";
import { createTestNode } from "@/testing/createTestNode";
import type { MapViewSnapshot } from "@/types/mapViewSnapshot";

const snapshot: MapViewSnapshot = {
  viewport: { offsetX: 0, offsetY: 0, scale: 1 },
  selectedNodeId: 1,
  selectedNodeIds: [1],
  focusRootId: null,
  collapsedNodeIds: [],
  resolutionMode: "all",
  autoResolutionLevel: "all",
};

const guard = {
  learningActive: true,
  playingPresentation: false,
  selectedNodeIds: [1],
  isProtectedMode: false,
  hasConflict: false,
  isExternallyDeleted: false,
};

/** 関連線・グループ・ツアーと、Undo / Redo の両方がある文書を作る */
function setup() {
  const { result } = renderHook(() => useNodes());
  act(() => {
    result.current.replaceMap({
      layoutMode: "manual",
      nodes: [
        createTestNode({ id: 1, label: "根" }),
        createTestNode({ id: 2, parentId: 1, x: 200, label: "子a,子b" }),
        createTestNode({ id: 3, parentId: 1, x: 200, y: 200, label: "子c" }),
      ],
    });
  });
  act(() => {
    result.current.addRelation(2, 3);
    result.current.addGroup([2, 3], "組");
    result.current.createTour("案内");
    result.current.addTourStep(snapshot, "s1");
    result.current.updateNodeLabel(3, "子c2");
  });
  act(() => {
    result.current.undo();
  });
  return result;
}

describe("useNodes の編集ロック", () => {
  it("ロック中は文書を変える公開関数が状態を変えず、結果を返すものは失敗を返す", () => {
    const result = setup();
    const relationId = result.current.relations![0]!.id;
    const groupId = result.current.groups![0]!.id;
    const visible: ReadonlySet<number> = new Set([1, 2, 3]);
    const splitPlan = planNodeSplit(result.current.getCurrentState().nodes, 2, ",", visible);
    const mergePlan = planNodeMerge(result.current.getCurrentState().nodes, [2, 3], 2, " ", visible, "m1");
    const before = result.current.getCurrentState();
    const revision = result.current.getContentRevision();

    act(() => {
      result.current.setEditLocked(true);
    });

    act(() => {
      const n = result.current;
      const failures = [
        n.addRelation(1, 3),
        n.removeRelation(relationId),
        n.updateRelation(relationId, { directed: true }),
        n.addGroup([1, 2]),
        n.removeGroup(groupId),
        n.updateGroupLabel(groupId, "新"),
        n.createTour("別"),
        n.removeTour(),
        n.setTourTitle("別"),
        n.addTourStep(snapshot, "s2"),
        n.removeTourStep("s1"),
        n.reorderTourStep(0, 0),
        n.overwriteTourStepSnapshot("s1", snapshot),
        n.setTourStepCaption("s1", "説明"),
        n.revealLearnNode(1, { ...guard, revealedNodeIds: new Set<number>() }),
        n.resetLearnProgress(guard),
        n.replaceLearnCards([{ id: "c1", prompt: "問", answer: "答", sourceNodeIds: [1] }]),
        n.generateLearnReviewCards(guard),
        n.applyTask(1, undefined, { completed: true }),
        n.applyCustomAttribute(1, null, null, { name: "数", type: "number", value: 1 }),
        n.applyAiProposals([]),
        n.applyAiStructureProposals([], visible, "m1"),
        n.addNodeLink(1, "https://example.com"),
        n.addNodeTag(1, "札"),
        n.addNodeSource(1, { title: "本" }),
        n.addNodeMapLink(1, "m1", { targetMapId: "m2" }),
        n.insertForest([{ label: "森", parentIndex: null }], { kind: "root" }),
        n.reorderSibling(2, { kind: "step", direction: "down" }, visible),
        n.changeNodeIndent(3, "indent", visible),
        n.insertParentNode(2, visible),
        n.splitNode(2, ",", visible, splitPlan),
        n.mergeNodes([2, 3], 2, " ", visible, mergePlan, "m1"),
        n.moveBranch(3, 2),
        n.deleteNodeOnly(2, visible),
        n.setNodeLayoutPinned(2, true),
        n.setBranchLayout(1, "tb"),
      ];
      expect(failures.map((outcome) => outcome.ok)).toEqual(failures.map(() => false));

      const rejected = [
        n.updateNodeLabel(1, "変"),
        n.updateNodeLabels(new Map([[1, "変"]])),
        n.setLabelFontSize(1, 24),
        n.toggleLabelBold(1),
        n.toggleLabelUnderline(1),
        n.setNodeIcon(1, "★"),
        n.setNodeKind(1, "idea"),
        n.updateNodeImportance(1, "high"),
        n.updateNodesImportance([1, 2], "high"),
        n.attachIllustration(1, "data:image/png;base64,AA=="),
        n.removeIllustration(1),
        n.previewNodeNote(1, "メモ"),
        n.removeNodeLink(1, "https://example.com"),
        n.removeNodeTag(1, "札"),
        n.removeNodeSource(1, 0),
        n.removeNodeMapLink(1, { targetMapId: "m2" }),
        n.commitManualNodes([createTestNode({ id: 1, x: 9 })]),
        n.toggleNodeEditLock(1),
        n.lockNodeSubtree(1),
        n.unlockNodeSubtree(1),
        n.movePinnedNode(1, 5, 5),
        n.finalizePinnedNodeMove(),
        n.connectNodes(2, 3),
        n.commitNodeResize(1, { x: 0, y: 0, width: 300, height: 300 }),
        n.undo(),
        n.redo(),
      ];
      expect(rejected).toEqual(rejected.map(() => false));

      expect(n.addChildNode(1)).toBeNull();
      expect(n.addSiblingNode(2)).toBeNull();
      expect(n.duplicateSubtree(2)).toBeNull();
      expect(n.pasteSubtree({ nodes: [createTestNode({ id: 1 })], rootId: 1 })).toBeNull();
      expect(n.insertSubtree([createTestNode({ id: 1 })], 1, null)).toBeNull();

      n.addNode(10, 10);
      n.moveNode(1, 50, 50);
      n.deleteNode(2);
      n.setLayoutMode("auto");
      n.setTreeDirection("tb");
      n.setLayoutSpacing({ childGap: 120, siblingGap: 80 });
      n.setLayoutStyle("radial");
      n.beginNodeResize(1);
      n.previewNodeResize(1, { x: 0, y: 0, width: 300, height: 300 });
      n.beginMoveHistory().finish();
    });

    expect(result.current.getCurrentState()).toBe(before);
    expect(result.current.getContentRevision()).toBe(revision);
  });

  it("解除後は編集できる", () => {
    const result = setup();
    act(() => {
      result.current.setEditLocked(true);
      result.current.setEditLocked(false);
    });
    act(() => {
      expect(result.current.updateNodeLabel(1, "変")).toBe(true);
    });
    expect(result.current.nodes[0]?.label).toBe("変");
  });

  it("リサイズ中にロックされた後も replaceMap（リモートの投影）は適用される", () => {
    const result = setup();
    act(() => {
      result.current.beginNodeResize(1);
      result.current.previewNodeResize(1, { x: 0, y: 0, width: 300, height: 300 });
    });
    expect(result.current.isNodeResizeInProgress()).toBe(true);
    act(() => {
      result.current.setEditLocked(true);
    });
    act(() => {
      result.current.replaceMap({
        layoutMode: "manual",
        nodes: [createTestNode({ id: 1, label: "リモート" })],
      });
    });
    expect(result.current.nodes.map((node) => node.label)).toEqual(["リモート"]);
  });
});
