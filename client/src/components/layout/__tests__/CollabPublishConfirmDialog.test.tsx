import { StrictMode, useRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { CollabPublishConfirmDialog } from "@/components/layout/CollabPublishConfirmDialog";
import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";

const YES = COLLAB_MESSAGES.publishConfirmYes;
const NO = COLLAB_MESSAGES.publishConfirmNo;

const onConfirm = jest.fn();
const onDismiss = jest.fn();
const dialogMouseClickedAtRef: { current: number | null } = { current: null };

type HarnessProps = { open: boolean; openerShown?: boolean; openerDisabled?: boolean };

function Harness({ open, openerShown = true, openerDisabled = false }: HarnessProps) {
  const fallbackRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={fallbackRef} type="button">
        書き出し
      </button>
      {openerShown && (
        <button type="button" disabled={openerDisabled}>
          直前のボタン
        </button>
      )}
      <CollabPublishConfirmDialog
        open={open}
        onConfirm={onConfirm}
        onDismiss={onDismiss}
        dialogMouseClickedAtRef={dialogMouseClickedAtRef}
        returnFocusFallbackRef={fallbackRef}
      />
    </>
  );
}

function button(name: string) {
  return screen.getByRole("button", { name });
}

// 閉じた状態でマウントし、別のボタンにフォーカスしてから開く
function openDialog(wrapper?: typeof StrictMode) {
  const result = render(<Harness open={false} />, { wrapper });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  button("直前のボタン").focus();
  result.rerender(<Harness open />);
  return result;
}

beforeEach(() => {
  jest.clearAllMocks();
  dialogMouseClickedAtRef.current = null;
});

describe("CollabPublishConfirmDialog", () => {
  it("開くと「あとで」にフォーカスし、Escape で onDismiss を呼ぶ", () => {
    openDialog();
    expect(screen.getByRole("dialog", { name: COLLAB_MESSAGES.publishConfirmTitle })).toBeInTheDocument();
    expect(button(NO)).toHaveFocus();
    fireEvent.keyDown(button(NO), { key: "Escape" });
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("本文をダイアログの説明として関連付ける", () => {
    openDialog();
    expect(screen.getByRole("dialog")).toHaveAccessibleDescription(COLLAB_MESSAGES.publishConfirmBody);
  });

  it("Tab・Shift+Tab がダイアログ内で循環する", () => {
    openDialog();
    fireEvent.keyDown(button(NO), { key: "Tab", shiftKey: true });
    expect(button(YES)).toHaveFocus();
    fireEvent.keyDown(button(YES), { key: "Tab" });
    expect(button(NO)).toHaveFocus();
  });

  it("背景を押しても閉じず、フォーカスも外へ出ない", () => {
    openDialog();
    const overlay = screen.getByRole("dialog").parentElement!;
    expect(fireEvent.pointerDown(overlay)).toBe(false);
    expect(fireEvent.mouseDown(overlay)).toBe(false);
    fireEvent.click(overlay, { detail: 1 });
    expect(button(NO)).toHaveFocus();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it.each(["Enter", " "])("押し続けた %p だけを止める", (key) => {
    openDialog();
    for (const name of [NO, YES]) {
      expect(fireEvent.keyDown(button(name), { key, repeat: true })).toBe(false);
      expect(fireEvent.keyDown(button(name), { key })).toBe(true);
    }
  });

  it("押下ではなくマウスのクリックの時刻を記録し、ダブルクリックの続きは届けない", () => {
    openDialog();
    fireEvent.mouseDown(button(NO));
    fireEvent.click(button(NO), { detail: 0 });
    expect(dialogMouseClickedAtRef.current).toBeNull();
    fireEvent.click(button(NO), { detail: 1 });
    expect(dialogMouseClickedAtRef.current).toEqual(expect.any(Number));
    fireEvent.click(button(NO), { detail: 2 });
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["通常", undefined],
    ["StrictMode", StrictMode],
  ])("閉じると直前にフォーカスがあった要素へ戻す（%s）", (_, wrapper) => {
    const { rerender } = openDialog(wrapper);
    expect(button(NO)).toHaveFocus();
    rerender(<Harness open={false} />);
    expect(button("直前のボタン")).toHaveFocus();
  });

  it.each([
    ["外れた", { openerShown: false }],
    ["無効になった", { openerDisabled: true }],
  ])("直前の要素が%sときは代わりの要素へ送る", (_, closedProps) => {
    const { rerender } = openDialog();
    rerender(<Harness open={false} {...closedProps} />);
    expect(button("書き出し")).toHaveFocus();
  });

  it.each([
    ["あとで", () => fireEvent.click(button(NO))],
    ["Escape", () => fireEvent.keyDown(button(NO), { key: "Escape" })],
  ])("「公開を更新する」で閉じると戻さず、開き直して%sで閉じると戻す", (_, dismiss) => {
    const { rerender } = openDialog();
    fireEvent.click(button(YES));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    rerender(<Harness open={false} />);
    expect(document.body).toHaveFocus();

    button("直前のボタン").focus();
    rerender(<Harness open />);
    dismiss();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    rerender(<Harness open={false} />);
    expect(button("直前のボタン")).toHaveFocus();
  });
});
