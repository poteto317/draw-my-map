import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExportScopeControl } from "@/components/layout/ExportScopeControl";

describe("ExportScopeControl", () => {
  it("書き出し対象を切り替え、選択不可時は選択を無効化する", async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    const { rerender } = render(
      <ExportScopeControl
        scope="all"
        onChange={onChange}
        selectionAvailable
      />,
    );

    expect(screen.getByRole("group", { name: "書き出し対象" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "表示中" }));
    expect(onChange).toHaveBeenCalledWith("visible");

    await user.click(screen.getByRole("button", { name: "選択" }));
    expect(onChange).toHaveBeenCalledWith("selection");

    rerender(
      <ExportScopeControl
        scope="all"
        onChange={onChange}
        selectionAvailable={false}
      />,
    );

    const selection = screen.getByRole("button", { name: /選択/ });
    expect(selection).toBeDisabled();
    expect(selection).toHaveAccessibleName(/ノードを1つ選んでください/);
    expect(screen.getByRole("button", { name: "表示中" })).toBeEnabled();
  });

  it.each([
    ["有効なら、理由を名前に出さない", true, "選択"],
    ["無効なら、名前（理由）になる", false, "選択（ノードを1つ選んでください）"],
  ])("%s", (_title, selectionAvailable, selectionName) => {
    render(<ExportScopeControl scope="all" onChange={jest.fn()} selectionAvailable={selectionAvailable} />);

    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "全件",
      "表示中",
      selectionName,
    ]);
  });
});
