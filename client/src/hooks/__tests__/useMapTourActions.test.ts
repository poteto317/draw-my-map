import { renderHook } from "@testing-library/react";
import { useMapTourActions } from "@/hooks/useMapTourActions";
import type { StateChange } from "@/hooks/useNodeLayoutState";
import { createTestNode } from "@/testing/createTestNode";
import type { MapViewSnapshot } from "@/types/mapViewSnapshot";
import type { NodeMapState } from "@/types/nodeMapState";

function snapshot(overrides: Partial<MapViewSnapshot> = {}): MapViewSnapshot {
  return {
    viewport: { offsetX: 0, offsetY: 0, scale: 1 },
    selectedNodeId: 1,
    selectedNodeIds: [1],
    focusRootId: null,
    collapsedNodeIds: [],
    resolutionMode: "all",
    autoResolutionLevel: "all",
    ...overrides,
  };
}

function baseState(extra: Partial<NodeMapState> = {}): NodeMapState {
  return {
    layoutMode: "manual",
    nodes: [createTestNode({ id: 1, label: "root" })],
    ...extra,
  };
}

function mockApplyStateChange(
  present: NodeMapState,
  applied: boolean,
): (update: StateChange) => boolean {
  return (update) => {
    const next = update(present, {});
    if (!next) return false;
    return applied;
  };
}

describe("useMapTourActions", () => {
  it("履歴が確定しなくても、コールバックが設定した already-exists を返す", () => {
    const present = baseState({
      tour: { version: 1, title: "既存", steps: [] },
    });
    const { result } = renderHook(() =>
      useMapTourActions({
        applyStateChangeRaw: mockApplyStateChange(present, false),
        newStepId: () => "s-new",
      }),
    );

    expect(result.current.createTour("二重")).toEqual({
      ok: false,
      reason: "already-exists",
    });
  });

  it("plan が成功しても applyStateChange が false なら placement-failed", () => {
    const view = snapshot();
    const present = baseState({
      tour: {
        version: 1,
        title: "t",
        steps: [{ id: "s1", snapshot: view }],
      },
    });
    const { result } = renderHook(() =>
      useMapTourActions({
        applyStateChangeRaw: mockApplyStateChange(present, false),
        newStepId: () => "s-new",
      }),
    );

    expect(result.current.overwriteTourStepSnapshot("s1", view)).toEqual({
      ok: false,
      reason: "placement-failed",
    });
  });
});
describe("useMapTourActions の状態変更", () => {
  type Actions = ReturnType<typeof useMapTourActions>;
  const view = snapshot();
  const tour = {
    version: 1 as const,
    title: "旧タイトル",
    steps: [
      { id: "s1", snapshot: view, caption: "以前の注釈" },
      { id: "s2", snapshot: view },
    ],
  };

  it("ツアー作成から削除まで、変更を順に状態へ反映する", () => {
    let state = baseState();
    const nodes = state.nodes;
    const newStepId = jest.fn(() => "s-generated");
    const applyStateChangeRaw = (update: StateChange) => {
      const next = update(state, {});
      if (next === null) return false;
      state = next;
      return true;
    };
    const { result } = renderHook(() => useMapTourActions({ applyStateChangeRaw, newStepId }));
    const actions = result.current;

    expect(actions.createTour("  案内  ")).toEqual({ ok: true });
    expect(state.tour).toEqual({ version: 1, title: "案内", steps: [] });
    expect(actions.setTourTitle(" 更新 ")).toEqual({ ok: true });
    expect(actions.addTourStep(view)).toEqual({ ok: true, stepId: "s-generated" });
    expect(actions.addTourStep(view, " s-explicit ")).toEqual({ ok: true, stepId: "s-explicit" });
    expect(newStepId).toHaveBeenCalledTimes(1);
    expect(actions.reorderTourStep(0, 1)).toEqual({ ok: true });
    expect(state.tour?.steps.map((step) => step.id)).toEqual(["s-explicit", "s-generated"]);
    expect(actions.setTourStepCaption("s-generated", " 注釈 ")).toEqual({ ok: true });
    const updatedView = snapshot({ viewport: { offsetX: 42, offsetY: 21, scale: 2 } });
    expect(actions.overwriteTourStepSnapshot("s-generated", updatedView)).toEqual({ ok: true });
    expect(state.tour).toEqual({
      version: 1, title: "更新", steps: [
        { id: "s-explicit", snapshot: view },
        { id: "s-generated", snapshot: updatedView, caption: "注釈" },
      ],
    });
    expect(actions.removeTourStep("s-explicit")).toEqual({ ok: true });
    expect(state.tour?.steps.map((step) => step.id)).toEqual(["s-generated"]);
    expect(actions.removeTour()).toEqual({ ok: true });
    expect(state).not.toHaveProperty("tour");
    expect(state.nodes).toBe(nodes);
  });

  it.each<[string, (actions: Actions) => unknown]>([
    ["createTour", (actions) => actions.createTour("案内")],
    ["removeTour", (actions) => actions.removeTour()],
    ["setTourTitle", (actions) => actions.setTourTitle("更新")],
    ["addTourStep", (actions) => actions.addTourStep(view)],
    ["removeTourStep", (actions) => actions.removeTourStep("s1")],
    ["reorderTourStep", (actions) => actions.reorderTourStep(0, 1)],
    ["setTourStepCaption", (actions) => actions.setTourStepCaption("s1", "更新")],
  ])("%s は有効な変更を履歴が拒否すると placement-failed を返す", (name, mutate) => {
    const present = name === "createTour" ? baseState() : baseState({ tour });
    const { result } = renderHook(() => useMapTourActions({
      applyStateChangeRaw: mockApplyStateChange(present, false),
      newStepId: () => "s-generated",
    }));

    expect(mutate(result.current)).toEqual({ ok: false, reason: "placement-failed" });
  });

  it.each<[string, string, (actions: Actions) => unknown]>([
    ["createTour", "invalid-title", (actions) => actions.createTour(" ")],
    ["removeTour", "missing-tour", (actions) => actions.removeTour()],
    ["setTourTitle", "noop", (actions) => actions.setTourTitle(" 旧タイトル ")],
    ["addTourStep", "invalid-snapshot", (actions) => actions.addTourStep(view, "s1")],
    ["removeTourStep", "missing-step", (actions) => actions.removeTourStep("missing")],
    ["reorderTourStep", "invalid-index", (actions) => actions.reorderTourStep(0, 2)],
    ["overwriteTourStepSnapshot", "missing-step", (actions) => actions.overwriteTourStepSnapshot("missing", view)],
    ["setTourStepCaption", "noop", (actions) => actions.setTourStepCaption("s1", " 以前の注釈 ")],
  ])("%s は %s を返し状態変更を渡さない", (name, reason, mutate) => {
    const present = name === "createTour" || name === "removeTour" ? baseState() : baseState({ tour });
    const proposed = jest.fn();
    const { result } = renderHook(() => useMapTourActions({
      applyStateChangeRaw: (update) => {
        proposed(update(present, {}));
        return false;
      },
      newStepId: () => "s-generated",
    }));

    expect(mutate(result.current)).toEqual({ ok: false, reason });
    expect(proposed).toHaveBeenCalledWith(null);
  });

  it.each<[string, string, (actions: Actions) => unknown]>([
    ["createTour", "invalid-title", (actions) => actions.createTour("案内")],
    ["removeTour", "missing-tour", (actions) => actions.removeTour()],
    ["setTourTitle", "missing-tour", (actions) => actions.setTourTitle("更新")],
    ["addTourStep", "missing-tour", (actions) => actions.addTourStep(view)],
    ["removeTourStep", "missing-tour", (actions) => actions.removeTourStep("s1")],
    ["reorderTourStep", "missing-tour", (actions) => actions.reorderTourStep(0, 1)],
    ["overwriteTourStepSnapshot", "missing-tour", (actions) => actions.overwriteTourStepSnapshot("s1", view)],
    ["setTourStepCaption", "missing-tour", (actions) => actions.setTourStepCaption("s1", "更新")],
  ])("%s は更新の関数が呼ばれなければ %s を返す", (_name, reason, mutate) => {
    const { result } = renderHook(() => useMapTourActions({
      applyStateChangeRaw: () => false,
      newStepId: () => "s-generated",
    }));

    expect(mutate(result.current)).toEqual({ ok: false, reason });
  });

  it("受け取る関数が同じなら、描画し直しても操作の参照を変えない", () => {
    const first = { applyStateChangeRaw: () => false, newStepId: () => "s-1" };
    const { result, rerender } = renderHook((props) => useMapTourActions(props), { initialProps: first });
    const before = result.current;
    const changedKeys = () =>
      (Object.keys(before) as (keyof Actions)[]).filter((key) => result.current[key] !== before[key]);

    rerender({ ...first });
    expect(changedKeys()).toEqual([]);

    // newStepId を使うのは addTourStep だけ
    rerender({ ...first, newStepId: () => "s-2" });
    expect(changedKeys()).toEqual(["addTourStep"]);
  });
});
