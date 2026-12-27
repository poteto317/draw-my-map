import { render, screen } from "@testing-library/react";
import { NodeCommentsSection } from "@/components/layout/NodeCommentsSection";

describe("NodeCommentsSection", () => {
  it.each([
    ["理由が無ければ有効で、名前だけにする", null, "コメントを開く"],
    ["無効なら、名前（理由）になる", "学習中は使えません", "コメントを開く（学習中は使えません）"],
  ])("%s", (_title, disabledReason, name) => {
    render(
      <NodeCommentsSection
        summary={{ open: 1, resolved: 2 }}
        onOpen={jest.fn()}
        disabledReason={disabledReason}
      />,
    );

    const button = screen.getByRole("button", { name });
    expect(button.hasAttribute("disabled")).toBe(disabledReason !== null);
  });
});
