import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OutlineExportControls } from "@/components/layout/OutlineExportControls";

it("形式別ボタンから対応する書き出しだけを実行する", async () => {
  const onExportMarkdown = jest.fn();
  const onExportPlainText = jest.fn();
  render(<OutlineExportControls onExportMarkdown={onExportMarkdown} onExportPlainText={onExportPlainText} />);
  const markdown = screen.getByRole("button", { name: "Markdown書き出し" });
  const plainText = screen.getByRole("button", { name: "箇条書き書き出し" });
  expect(markdown).toHaveAttribute("type", "button");
  expect(plainText).toHaveAttribute("type", "button");
  await userEvent.click(markdown);
  expect(onExportMarkdown).toHaveBeenCalledTimes(1);
  expect(onExportPlainText).not.toHaveBeenCalled();
  await userEvent.click(plainText);
  expect(onExportMarkdown).toHaveBeenCalledTimes(1);
  expect(onExportPlainText).toHaveBeenCalledTimes(1);
});

describe("OutlineExportControlsの名前", () => {
  const props = {
    onExportMarkdown: jest.fn(),
    onExportPlainText: jest.fn(),
    markdownDisabledReason: "Markdownの理由",
    plainTextDisabledReason: "箇条書きの理由",
  };

  it("有効なら、理由を渡しても名前に出さない", () => {
    render(<OutlineExportControls {...props} />);

    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "Markdown書き出し",
      "箇条書き書き出し",
    ]);
  });

  it.each([
    ["Markdown", { markdownEnabled: false }],
    ["箇条書き", { plainTextEnabled: false }],
  ])("%sが無効なら、名前（理由）になる", (format, disabled) => {
    render(<OutlineExportControls {...props} {...disabled} />);

    expect(screen.getByRole("button", { name: `${format}書き出し（${format}の理由）` })).toBeDisabled();
    expect(screen.getAllByRole("button", { name: /（/ })).toHaveLength(1);
  });
});
