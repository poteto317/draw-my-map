import { act, renderHook } from "@testing-library/react";
import {
  useMapTourEditor,
  type UseMapTourEditorOptions,
} from "@/hooks/useMapTourEditor";
import type { MapTour } from "@/types/mapTour";
import type { MapViewSnapshot } from "@/types/mapViewSnapshot";

const view: MapViewSnapshot = {
  viewport: { offsetX: 5, offsetY: 2, scale: 1 },
  selectedNodeId: null,
  selectedNodeIds: [],
  focusRootId: null,
  collapsedNodeIds: [],
  resolutionMode: "all",
  autoResolutionLevel: "all",
};

const tour: MapTour = {
  version: 1,
  title: "案内",
  steps: [
    { id: "first", caption: "はじめ", snapshot: view },
    { id: "second", snapshot: view },
    { id: "third", caption: "おわり", snapshot: view },
  ],
};

function setup(overrides: Partial<UseMapTourEditorOptions> = {}) {
  const options = {
    tour,
    editDisabled: false,
    captureView: jest.fn(() => view),
    createTour: jest.fn<ReturnType<UseMapTourEditorOptions["createTour"]>, [string]>(() => ({ ok: true })),
    removeTour: jest.fn<ReturnType<UseMapTourEditorOptions["removeTour"]>, []>(() => ({ ok: true })),
    setTourTitle: jest.fn<ReturnType<UseMapTourEditorOptions["setTourTitle"]>, [string]>(() => ({ ok: true })),
    addTourStep: jest.fn<ReturnType<UseMapTourEditorOptions["addTourStep"]>, [MapViewSnapshot]>(() => ({
      ok: true,
      stepId: "new",
    })),
    removeTourStep: jest.fn<ReturnType<UseMapTourEditorOptions["removeTourStep"]>, [string]>(() => ({ ok: true })),
    reorderTourStep: jest.fn<ReturnType<UseMapTourEditorOptions["reorderTourStep"]>, [number, number]>(() => ({ ok: true })),
    overwriteTourStepSnapshot: jest.fn<ReturnType<UseMapTourEditorOptions["overwriteTourStepSnapshot"]>, [string, MapViewSnapshot]>(() => ({ ok: true })),
    setTourStepCaption: jest.fn<ReturnType<UseMapTourEditorOptions["setTourStepCaption"]>, [string, string]>(() => ({ ok: true })),
  };
  const { result } = renderHook(() => useMapTourEditor({ ...options, ...overrides }));
  const read = () => result.current;
  return { read, options };
}

describe("useMapTourEditor", () => {
  it("新規ツアーではタイトルへ、閉じた後はヘッダーへフォーカスを求める", () => {
    const { read, options } = setup({ tour: undefined });
    expect(read().screen).toBe("closed");
    act(() => read().open());
    expect(read()).toMatchObject({
      screen: "open", focusRequest: "title", titleDraft: "", selectedStepId: null,
    });
    act(() => read().selectStep("missing"));
    expect(read().captionDraft).toBe("");
    act(() => read().setTitleDraft(" 新しい案内 "));
    act(() => read().submitCreateTour());
    expect(options.createTour).toHaveBeenCalledWith(" 新しい案内 ");
    expect(read().dialogNotices).toEqual({ sequence: 1, status: "ツアーを作成しました。", alert: null });
    expect(read().focusRequest).toBeNull();
    act(() => read().close());
    expect(read()).toMatchObject({ screen: "closed", focusRequest: "header" });
    act(() => read().consumeFocusRequest());
    expect(read().focusRequest).toBeNull();
  });

  it("ツアーの作成に失敗したら、focusRequest を変えない", () => {
    const { read, options } = setup({ tour: undefined });
    act(() => read().open());
    options.createTour.mockReturnValueOnce({ ok: false, reason: "invalid-title" });
    act(() => read().submitCreateTour());
    expect(options.createTour).toHaveBeenCalledTimes(1);
    expect(read().focusRequest).toBe("title");
  });

  it("既存ツアーを開き直すと保存済みタイトルと最初のステップを読み直す", () => {
    const { read, options } = setup();
    act(() => read().open());
    expect(read()).toMatchObject({
      titleDraft: "案内", selectedStepId: "first", captionDraft: "はじめ", focusRequest: null,
    });
    act(() => read().selectStep("third"));
    expect(read().captionDraft).toBe("おわり");
    act(() => read().selectStep("second"));
    expect(read().captionDraft).toBe("");
    act(() => read().selectStep(null));
    expect(read()).toMatchObject({ selectedStepId: null, captionDraft: "" });
    act(() => read().setTitleDraft("改題"));
    act(() => read().submitSetTitle());
    expect(options.setTourTitle).toHaveBeenCalledWith("改題");
    expect(read().dialogNotices).toMatchObject({ sequence: 1, status: "タイトルを更新しました。" });
    act(() => read().close());
    act(() => read().open());
    expect(read()).toMatchObject({
      titleDraft: "案内", selectedStepId: "first", captionDraft: "はじめ",
      dialogNotices: { sequence: 0, status: null, alert: null },
    });
  });

  it("追加したステップを選択し、ID が返らなければ選択と下書きを保つ", () => {
    const { read, options } = setup();
    act(() => read().open());
    options.addTourStep.mockReturnValueOnce({ ok: true });
    act(() => read().submitAddStep());
    expect(read()).toMatchObject({ selectedStepId: "first", captionDraft: "はじめ" });
    act(() => read().submitAddStep());
    expect(options.addTourStep.mock.calls).toEqual([[view], [view]]);
    expect(read()).toMatchObject({
      selectedStepId: "new", captionDraft: "",
      dialogNotices: { sequence: 2, status: "ステップを追加しました。", alert: null },
    });
  });

  it.each([
    ["first", "second", ""],
    ["second", "third", "おわり"],
    ["third", "second", ""],
  ])("ステップ %s 削除後は %s を選ぶ", (selected, next, caption) => {
    const { read, options } = setup();
    act(() => read().open());
    act(() => read().selectStep(selected));
    act(() => read().submitRemoveSelectedStep());
    expect(options.removeTourStep).toHaveBeenCalledWith(selected);
    expect(read()).toMatchObject({
      selectedStepId: next, captionDraft: caption,
      dialogNotices: { sequence: 1, status: "ステップを削除しました。", alert: null },
    });
  });

  it("最後のステップを削除すると選択が外れ、ツアーを削除するとタイトルも消える", () => {
    const { read, options } = setup({ tour: { ...tour, steps: [tour.steps[0]!] } });
    act(() => read().open());
    act(() => read().submitRemoveSelectedStep());
    expect(read()).toMatchObject({ selectedStepId: null, captionDraft: "", titleDraft: "案内" });
    act(() => read().submitRemoveTour());
    expect(options.removeTour).toHaveBeenCalledTimes(1);
    expect(read()).toMatchObject({
      titleDraft: "",
      dialogNotices: { sequence: 2, status: "ツアーを削除しました。", alert: null },
    });
  });

  it("並べ替えは隣のインデックスへ移し、両端や存在しない選択では実行しない", () => {
    const { read, options } = setup();
    act(() => read().open());
    act(() => read().submitMoveSelectedStepUp());
    expect(options.reorderTourStep).not.toHaveBeenCalled();
    act(() => read().submitMoveSelectedStepDown());
    expect(read().dialogNotices.status).toBe("ステップを下へ移動しました。");
    act(() => read().selectStep("third"));
    act(() => read().submitMoveSelectedStepDown());
    act(() => read().submitMoveSelectedStepUp());
    expect(read().dialogNotices.status).toBe("ステップを上へ移動しました。");
    act(() => read().selectStep("missing"));
    expect(read().captionDraft).toBe("");
    act(() => read().submitMoveSelectedStepDown());
    act(() => read().submitMoveSelectedStepUp());
    expect(options.reorderTourStep.mock.calls).toEqual([[0, 1], [2, 1]]);
    expect(read().dialogNotices.sequence).toBe(2);
  });

  it("キャプションと現在の表示を選択ステップへ渡す", () => {
    const { read, options } = setup();
    act(() => read().open());
    act(() => read().setCaptionDraft(" 注釈 "));
    act(() => read().submitSetCaption());
    expect(options.setTourStepCaption).toHaveBeenCalledWith("first", " 注釈 ");
    expect(read().dialogNotices.status).toBe("キャプションを更新しました。");
    act(() => read().submitOverwriteSelectedStep());
    expect(options.overwriteTourStepSnapshot).toHaveBeenCalledWith("first", view);
    expect(read().dialogNotices.status).toBe("表示をステップに上書きしました。");
  });

  it.each([
    ["createTour", "submitCreateTour", "invalid-title", "タイトルは前後の空白を除いて1〜80文字で入力してください。"],
    ["createTour", "submitCreateTour", "already-exists", "ツアーはすでにあります。"],
    ["removeTour", "submitRemoveTour", "missing-tour", "先にツアーを作成してください。"],
    ["setTourTitle", "submitSetTitle", "noop", "変更はありません。"],
    ["addTourStep", "submitAddStep", "step-limit", "ステップは最大50件までです。"],
    ["removeTourStep", "submitRemoveSelectedStep", "missing-step", "ステップが見つかりません。"],
    ["reorderTourStep", "submitMoveSelectedStepUp", "invalid-index", "操作を完了できませんでした。"],
    ["reorderTourStep", "submitMoveSelectedStepDown", "invalid-index", "操作を完了できませんでした。"],
    ["overwriteTourStepSnapshot", "submitOverwriteSelectedStep", "invalid-snapshot", "操作を完了できませんでした。"],
    ["setTourStepCaption", "submitSetCaption", "invalid-caption", "キャプションは前後の空白を除いて1〜500文字で入力してください。"],
  ] as const)("%s の %s が %s を返すと下書きを保ち警告する", (mutation, submit, reason, alert) => {
    const { read, options } = setup();
    act(() => read().open());
    act(() => read().submitSetTitle());
    act(() => read().selectStep("second"));
    act(() => read().setCaptionDraft("入力中"));
    options[mutation].mockReturnValueOnce({ ok: false, reason });
    act(() => read()[submit]());
    expect(read()).toMatchObject({
      selectedStepId: "second", titleDraft: "案内", captionDraft: "入力中",
      dialogNotices: { sequence: 2, status: null, alert },
    });
  });

  it("編集不可では開かず、すべての変更を拒否する", () => {
    const { read, options } = setup({ editDisabled: true });
    act(() => {
      read().open();
      read().submitCreateTour();
      read().submitSetTitle();
      read().submitRemoveTour();
      read().submitAddStep();
      read().submitRemoveSelectedStep();
      read().submitMoveSelectedStepUp();
      read().submitMoveSelectedStepDown();
      read().submitOverwriteSelectedStep();
      read().submitSetCaption();
    });
    expect(read().screen).toBe("closed");
    for (const callback of [
      options.captureView, options.createTour, options.setTourTitle, options.removeTour,
      options.addTourStep, options.removeTourStep, options.reorderTourStep,
      options.overwriteTourStepSnapshot, options.setTourStepCaption,
    ]) {
      expect(callback).not.toHaveBeenCalled();
    }
  });

  it("未選択のときはステップ操作を実行しない", () => {
    const { read, options } = setup({ tour: { ...tour, steps: [] } });
    act(() => read().open());
    act(() => {
      read().submitRemoveSelectedStep();
      read().submitMoveSelectedStepUp();
      read().submitMoveSelectedStepDown();
      read().submitOverwriteSelectedStep();
      read().submitSetCaption();
    });
    expect(read()).toMatchObject({ selectedStepId: null, captionDraft: "", dialogNotices: { sequence: 0 } });
    expect(options.removeTourStep).not.toHaveBeenCalled();
    expect(options.reorderTourStep).not.toHaveBeenCalled();
    expect(options.captureView).not.toHaveBeenCalled();
    expect(options.overwriteTourStepSnapshot).not.toHaveBeenCalled();
    expect(options.setTourStepCaption).not.toHaveBeenCalled();
  });
});
