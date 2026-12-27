import { render, screen } from "@testing-library/react";
import { CommentsControl } from "@/components/layout/CommentsControl";

describe("CommentsControl", () => {
  it.each([
    ["有効なら、理由を渡しても名前に出さない", false, "コメント"],
    ["無効なら、名前（理由）になる", true, "コメント（学習中は使えません）"],
  ])("%s", (_title, disabled, name) => {
    render(
      <CommentsControl expanded={false} disabled={disabled} disabledReason="学習中は使えません" onOpen={jest.fn()} />,
    );

    expect(screen.getByRole("button", { name })).toBeInTheDocument();
  });
});
