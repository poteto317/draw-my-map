import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MapImageExportControls } from "@/components/layout/MapImageExportControls";

describe("MapImageExportControls", () => {
  it("PNG・SVG・HTML書き出しcommandを対応するボタンから実行する", async () => {
    const user = userEvent.setup();
    const onExportPng = jest.fn();
    const onExportSvg = jest.fn();
    const onExportHtml = jest.fn();
    render(
      <MapImageExportControls
        onExportPng={onExportPng}
        onExportSvg={onExportSvg}
        onExportHtml={onExportHtml}
        isExportingPng={false}
      />,
    );

    const pngButton = screen.getByRole("button", { name: "PNG書き出し" });
    const svgButton = screen.getByRole("button", { name: "SVG書き出し" });
    const htmlButton = screen.getByRole("button", { name: "HTML書き出し" });
    expect(pngButton).toHaveAttribute("type", "button");
    expect(svgButton).toHaveAttribute("type", "button");
    expect(htmlButton).toHaveAttribute("type", "button");

    await user.click(pngButton);
    await user.click(svgButton);
    await user.click(htmlButton);

    expect(onExportPng).toHaveBeenCalledTimes(1);
    expect(onExportSvg).toHaveBeenCalledTimes(1);
    expect(onExportHtml).toHaveBeenCalledTimes(1);
  });

  it("htmlEnabled=false のとき HTML 書き出しだけを無効化する", () => {
    render(
      <MapImageExportControls
        onExportPng={jest.fn()}
        onExportSvg={jest.fn()}
        onExportHtml={jest.fn()}
        isExportingPng={false}
        htmlEnabled={false}
        htmlDisabledReason="この書き出し対象では使えません"
      />,
    );

    const htmlButton = screen.getByRole("button", { name: /HTML書き出し/ });
    expect(htmlButton).toBeDisabled();
    expect(htmlButton).toHaveAttribute(
      "title",
      "この書き出し対象では使えません",
    );
    expect(screen.getByRole("button", { name: "SVG書き出し" })).toBeEnabled();
  });

  it("PNG処理中はPNG書き出しだけを無効化する", () => {
    render(
      <MapImageExportControls
        onExportPng={jest.fn()}
        onExportSvg={jest.fn()}
        onExportHtml={jest.fn()}
        isExportingPng
      />,
    );

    expect(screen.getByRole("button", { name: "PNG書き出し" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "SVG書き出し" })).toBeEnabled();
  });
});

describe("MapImageExportControlsの名前", () => {
  const props = {
    onExportPng: jest.fn(),
    onExportSvg: jest.fn(),
    onExportHtml: jest.fn(),
    isExportingPng: false,
    pngDisabledReason: "PNGの理由",
    svgDisabledReason: "SVGの理由",
    htmlDisabledReason: "HTMLの理由",
  };

  it("有効なら、理由を渡しても名前に出さない", () => {
    render(<MapImageExportControls {...props} />);

    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "PNG書き出し",
      "SVG書き出し",
      "HTML書き出し",
    ]);
  });

  it.each([
    ["PNG", { pngEnabled: false }],
    ["SVG", { svgEnabled: false }],
    ["HTML", { htmlEnabled: false }],
  ])("%sが無効なら、名前（理由）になる", (format, disabled) => {
    render(<MapImageExportControls {...props} {...disabled} />);

    expect(screen.getByRole("button", { name: `${format}書き出し（${format}の理由）` })).toBeDisabled();
    expect(screen.getAllByRole("button", { name: /（/ })).toHaveLength(1);
  });
});
