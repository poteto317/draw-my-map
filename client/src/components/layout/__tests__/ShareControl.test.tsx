import { render, screen } from "@testing-library/react";
import { ShareControl } from "@/components/layout/ShareControl";

describe("ShareControl", () => {
  it.each([
    ["有効なら、理由を渡しても名前に出さない", false, "共有"],
    ["無効なら、名前（理由）になる", true, "共有（学習中は使えません）"],
  ])("%s", (_title, disabled, name) => {
    render(
      <ShareControl expanded={false} disabled={disabled} disabledReason="学習中は使えません" onOpen={jest.fn()} />,
    );

    expect(screen.getByRole("button", { name })).toBeInTheDocument();
  });
});
