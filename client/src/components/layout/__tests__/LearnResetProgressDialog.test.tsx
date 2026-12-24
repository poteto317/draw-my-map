import { StrictMode, useRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { LearnResetProgressDialog } from "@/components/layout/LearnResetProgressDialog";

const onConfirm = jest.fn();
const onCancel = jest.fn();
const onMouseClick = jest.fn();

type HarnessProps = { open: boolean; openerShown?: boolean; openerDisabled?: boolean };

function Harness({ open, openerShown = true, openerDisabled = false }: HarnessProps) {
  const fallbackRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={fallbackRef} type="button">
        学習を終了
      </button>
      {openerShown && (
        <button type="button" disabled={openerDisabled}>
          進捗をリセット
        </button>
      )}
      <LearnResetProgressDialog
        open={open}
        onConfirm={onConfirm}
        onCancel={onCancel}
        onMouseClick={onMouseClick}
        returnFocusFallbackRef={fallbackRef}
      />
    </>
  );
}

function button(name: string) {
  return screen.getByRole("button", { name });
}

// 閉じた状態でマウントし、開くボタンにフォーカスしてから開く
function openDialog(wrapper?: typeof StrictMode) {
  const result = render(<Harness open={false} />, { wrapper });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  button("進捗をリセット").focus();
  result.rerender(<Harness open />);
  return result;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("LearnResetProgressDialog", () => {
  it("開くと「リセット」にフォーカスし、Escape で onCancel を呼ぶ", () => {
    openDialog();
    expect(button("リセット")).toHaveFocus();
    fireEvent.keyDown(button("リセット"), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("Tab・Shift+Tab がダイアログ内で循環する", () => {
    openDialog();
    fireEvent.keyDown(button("リセット"), { key: "Tab" });
    expect(button("キャンセル")).toHaveFocus();
    fireEvent.keyDown(button("キャンセル"), { key: "Tab", shiftKey: true });
    expect(button("リセット")).toHaveFocus();
  });

  it("背景を押しても閉じず、フォーカスも外へ出ない", () => {
    openDialog();
    const overlay = screen.getByRole("dialog").parentElement!;
    expect(fireEvent.pointerDown(overlay)).toBe(false);
    expect(fireEvent.mouseDown(overlay)).toBe(false);
    fireEvent.click(overlay, { detail: 1 });
    expect(button("リセット")).toHaveFocus();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it.each(["Enter", " "])("押し続けた %p だけを止める", (key) => {
    openDialog();
    for (const name of ["キャンセル", "リセット"]) {
      expect(fireEvent.keyDown(button(name), { key, repeat: true })).toBe(false);
      expect(fireEvent.keyDown(button(name), { key })).toBe(true);
    }
  });

  it("マウスのクリックだけを記録し、ダブルクリックの続きは届けない", () => {
    openDialog();
    fireEvent.click(button("リセット"), { detail: 0 });
    expect(onMouseClick).not.toHaveBeenCalled();
    fireEvent.click(button("リセット"), { detail: 1 });
    expect(onMouseClick).toHaveBeenCalledTimes(1);
    fireEvent.click(button("リセット"), { detail: 2 });
    expect(onMouseClick).toHaveBeenCalledTimes(2);
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["通常", undefined],
    ["StrictMode", StrictMode],
  ])("閉じると開いたボタンへフォーカスを戻す（%s）", (_, wrapper) => {
    const { rerender } = openDialog(wrapper);
    expect(button("リセット")).toHaveFocus();
    rerender(<Harness open={false} />);
    expect(button("進捗をリセット")).toHaveFocus();
  });

  it.each([
    ["外れた", { openerShown: false }],
    ["無効になった", { openerDisabled: true }],
  ])("開いたボタンが%sときは代わりの要素へ送る", (_, closedProps) => {
    const { rerender } = openDialog();
    rerender(<Harness open={false} {...closedProps} />);
    expect(button("学習を終了")).toHaveFocus();
  });
});
