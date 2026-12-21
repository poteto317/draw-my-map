import { fireEvent, render, screen } from "@testing-library/react";
import { buildHistorySlot } from "@/components/map/MapEditorDockSlots";

test("音声入力中も履歴を操作でき、発表中は同じボタンが無効になる", () => {
  const history = {
    effectiveCanUndo: true, effectiveCanRedo: true,
    effectiveUndo: jest.fn(), effectiveRedo: jest.fn(),
    editorShortcutsEnabled: false, listening: true, playingPresentation: false,
  };
  const { rerender } = render(buildHistorySlot(history));
  const undo = screen.getByRole("button", { name: "元に戻す" });
  const redo = screen.getByRole("button", { name: "やり直す" });
  fireEvent.click(undo);
  fireEvent.click(redo);
  expect(history.effectiveUndo).toHaveBeenCalledTimes(1);
  expect(history.effectiveRedo).toHaveBeenCalledTimes(1);
  rerender(buildHistorySlot({ ...history, playingPresentation: true }));
  expect(screen.getByRole("button", { name: "元に戻す" })).toBe(undo);
  expect(undo).toBeDisabled();
  expect(redo).toBeDisabled();
});
