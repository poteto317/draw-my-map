import {
  createBranchExtractDialogState,
  failBranchExtractDialog,
  openBranchExtractDialog,
  staleBranchExtractError,
} from "@/hooks/branchExtractDialogState";
import {
  createBranchMoveDialogState,
  openBranchMoveDialog,
  selectBranchMoveParentTarget,
  selectBranchMoveTargetMap,
} from "@/hooks/branchMoveDialogState";
import { INITIAL_DIALOG_ERROR, nextDialogError } from "@/hooks/dialogError";
import {
  createLabelReplaceDialogState,
  failLabelReplaceDialog,
  openLabelReplaceDialog,
  setLabelReplaceReplacement,
  setLabelReplaceScopeSelectedOnly,
} from "@/hooks/labelReplaceDialogState";
import {
  createNodeSplitMergeDialogState,
  failNodeSplitMergeDialog,
  openNodeSplitMergeDialog,
} from "@/hooks/nodeSplitMergeDialogState";

describe("nextDialogError", () => {
  it("最初の値は番号が 0 で、文言が無い", () => {
    expect(INITIAL_DIALOG_ERROR).toEqual({ sequence: 0, message: null });
  });

  it.each([
    ["同じ文言", "失敗", "失敗"],
    ["違う文言", "失敗", "別の失敗"],
    ["文言を消す", "失敗", null],
    ["文言が無いまま", null, null],
  ])("%sでも番号を 1 進める", (_name, before, after) => {
    expect(nextDialogError({ sequence: 4, message: before }, after)).toEqual({ sequence: 5, message: after });
  });

  it("渡した値を書き換えない", () => {
    const previous = { sequence: 4, message: "失敗" };

    nextDialogError(previous, "別の失敗");

    expect(previous).toEqual({ sequence: 4, message: "失敗" });
  });
});

describe("ダイアログの状態の誤り", () => {
  const error = { sequence: 4, message: "失敗" };
  const extract = { ...createBranchExtractDialogState(), error };
  const move = { ...createBranchMoveDialogState("a"), error };
  const label = { ...createLabelReplaceDialogState(), scopeIds: [1], error };
  const splitMerge = { ...createNodeSplitMergeDialogState(), error };

  it.each([
    ["切り出しを開く", openBranchExtractDialog(extract, { sourceId: 2, revision: 1 }).error],
    ["移動を開く", openBranchMoveDialog(move, { sourceId: 2, revision: 1, mapId: "a" }).error],
    ["移動先のマップを選ぶ", selectBranchMoveTargetMap(move, "b").error],
    ["移動先の親を選ぶ", selectBranchMoveParentTarget(move, "5").error],
    ["置換を開く", openLabelReplaceDialog(label, { selectedIds: [1], revision: 1, mapId: "a" }).error],
    ["置換語を変える", setLabelReplaceReplacement(label, "x").error],
    ["置換の範囲を変える", setLabelReplaceScopeSelectedOnly(label, true).error],
    [
      "分割・統合を開く",
      openNodeSplitMergeDialog(splitMerge, {
        target: { kind: "split", nodeId: 2 },
        defaultSeparator: "/",
        revision: 1,
        mapId: "a",
      }).error,
    ],
  ])("%sと、誤りを消して番号を 1 進める", (_name, next) => {
    expect(next).toEqual({ sequence: 5, message: null });
  });

  it.each([
    ["切り出し", failBranchExtractDialog(extract, "失敗").error],
    ["置換", failLabelReplaceDialog(label, "失敗").error],
    ["分割・統合", failNodeSplitMergeDialog(splitMerge, "失敗").error],
  ])("%sの同じ失敗が続いても、番号を 1 進める", (_name, next) => {
    expect(next).toEqual({ sequence: 5, message: "失敗" });
  });

  it("切り出しが古くなったときも、番号を 1 進める", () => {
    expect(staleBranchExtractError(error)).toEqual({
      sequence: 5,
      message: "マップが更新されました。閉じてから切り出す枝を選び直してください。",
    });
  });
});
