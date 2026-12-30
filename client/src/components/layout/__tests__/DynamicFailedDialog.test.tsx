import { fireEvent, render, screen } from "@testing-library/react";
import { DynamicFailedDialog } from "@/components/layout/DynamicFailedDialog";

describe("DynamicFailedDialog", () => {
  it("id を dialog 要素へ渡し、閉じるボタンで onClose を呼ぶ", () => {
    const onClose = jest.fn();
    render(<DynamicFailedDialog id="print-dialog" onClose={onClose} />);

    const dialog = screen.getByRole("dialog", { name: "読み込みエラー" });
    expect(dialog).toHaveAttribute("id", "print-dialog");
    expect(dialog).not.toHaveAttribute("tabindex");
    expect(screen.getByRole("alert")).toHaveTextContent("読み込みに失敗しました。");

    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("onCancel でも閉じられる", () => {
    const onCancel = jest.fn();
    render(<DynamicFailedDialog onCancel={onCancel} />);

    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("Escape キーで onClose を呼ぶ", () => {
    const onClose = jest.fn();
    render(<DynamicFailedDialog onClose={onClose} />);

    fireEvent.keyDown(screen.getByRole("dialog", { name: "読み込みエラー" }), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
