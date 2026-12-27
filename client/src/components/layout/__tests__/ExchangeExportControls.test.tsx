import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExchangeExportControls } from "@/components/layout/ExchangeExportControls";

it("形式別ボタンから対応する書き出しだけを実行する", async () => {
  const onExportOpml = jest.fn();
  const onExportCsv = jest.fn();
  const onExportTsv = jest.fn();
  render(
    <ExchangeExportControls
      onExportOpml={onExportOpml}
      onExportCsv={onExportCsv}
      onExportTsv={onExportTsv}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: "OPML書き出し" }));
  expect(onExportOpml).toHaveBeenCalledTimes(1);
  expect(onExportCsv).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole("button", { name: "CSV書き出し" }));
  expect(onExportCsv).toHaveBeenCalledTimes(1);

  await userEvent.click(screen.getByRole("button", { name: "TSV書き出し" }));
  expect(onExportTsv).toHaveBeenCalledTimes(1);
});

describe("ExchangeExportControlsの名前", () => {
  const props = {
    onExportOpml: jest.fn(),
    onExportCsv: jest.fn(),
    onExportTsv: jest.fn(),
    opmlDisabledReason: "OPMLの理由",
    csvDisabledReason: "CSVの理由",
    tsvDisabledReason: "TSVの理由",
  };

  it("有効なら、理由を渡しても名前に出さない", () => {
    render(<ExchangeExportControls {...props} />);

    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "OPML書き出し",
      "CSV書き出し",
      "TSV書き出し",
    ]);
  });

  it.each([
    ["OPML", { opmlEnabled: false }],
    ["CSV", { csvEnabled: false }],
    ["TSV", { tsvEnabled: false }],
  ])("%sが無効なら、名前（理由）になる", (format, disabled) => {
    render(<ExchangeExportControls {...props} {...disabled} />);

    expect(screen.getByRole("button", { name: `${format}書き出し（${format}の理由）` })).toBeDisabled();
    expect(screen.getAllByRole("button", { name: /（/ })).toHaveLength(1);
  });
});
