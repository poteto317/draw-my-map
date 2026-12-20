import { fireEvent, render, screen } from "@testing-library/react";
import { BranchMoveControl } from "../BranchMoveControl";
import { LabelReplaceControl } from "../LabelReplaceControl";
import { NodeMergeControl } from "../NodeMergeControl";
import { NodeSplitControl } from "../NodeSplitControl";
import * as loaders from "../preloadDialogs";

jest.mock("../preloadDialogs", () => ({
  preloadBranchMove: jest.fn(),
  preloadLabelReplace: jest.fn(),
  preloadNodeMerge: jest.fn(),
  preloadNodeSplit: jest.fn(),
}));

it.each([
  [BranchMoveControl, loaders.preloadBranchMove],
  [LabelReplaceControl, loaders.preloadLabelReplace],
  [NodeMergeControl, loaders.preloadNodeMerge],
  [NodeSplitControl, loaders.preloadNodeSplit],
] as const)("%p はポインター進入・フォーカスで対象だけを先読みする", (Control, preload) => {
  jest.clearAllMocks();
  const onOpen = jest.fn();
  render(<Control expanded={false} disabled={false} disabledReason="" buttonRef={null} onOpen={onOpen} />);
  const button = screen.getByRole("button");
  expect(preload).not.toHaveBeenCalled();
  fireEvent.pointerEnter(button);
  expect(preload).toHaveBeenCalledTimes(1);
  fireEvent.focus(button);
  expect(preload).toHaveBeenCalledTimes(2);
  expect(onOpen).not.toHaveBeenCalled();
  for (const other of Object.values(loaders)) {
    if (jest.isMockFunction(other) && other !== preload) expect(other).not.toHaveBeenCalled();
  }
});
