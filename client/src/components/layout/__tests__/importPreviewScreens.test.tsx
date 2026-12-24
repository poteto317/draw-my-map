import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExchangeImportPreviewScreen } from "@/components/layout/ExchangeImportPreviewScreen";
import { OutlineImportPreviewScreen } from "@/components/layout/OutlineImportPreviewScreen";
import type { OutlineParentCandidate } from "@/components/layout/outlineParentCandidate";
import { buildExchangePreview } from "@/domain/exchange/exchangePreview";
import type { OutlineImportTarget } from "@/domain/nodes/resolveForestImportInsertionTarget";
import { parseOutlineText } from "@/domain/outline/outlineParser";
import { buildOutlinePreview } from "@/domain/outline/outlinePreview";

type SharedProps = {
  parentCandidate: OutlineParentCandidate;
  target: OutlineImportTarget;
  onTargetChange: jest.Mock;
  onSubmit: jest.Mock;
  onBack: jest.Mock;
};

const ids = { headingId: "heading", summaryId: "summary", warningsId: "warnings" };

function renderOutline(props: SharedProps) {
  const result = parseOutlineText("- 親\n  - 子");
  if (!result.ok) throw new Error(`parse failed: ${result.error.kind}`);
  render(
    <OutlineImportPreviewScreen
      {...ids}
      {...props}
      outline={result.outline}
      preview={buildOutlinePreview(result.outline)}
      regionRef={createRef<HTMLDivElement>()}
    />,
  );
}

function renderExchange(props: SharedProps) {
  const items = [
    { label: "親", parentIndex: null },
    { label: "子", parentIndex: 0 },
  ];
  render(
    <ExchangeImportPreviewScreen
      {...ids}
      {...props}
      entry="opml"
      parsed={{ items, warnings: [] }}
      preview={buildExchangePreview(items)}
      regionRef={createRef<HTMLDivElement>()}
    />,
  );
}

function createProps(parentCandidate: OutlineParentCandidate = { kind: "none" }): SharedProps {
  return {
    parentCandidate,
    target: "root",
    onTargetChange: jest.fn(),
    onSubmit: jest.fn(),
    onBack: jest.fn(),
  };
}

function submitButton() {
  return screen.getByRole("button", { name: "マップに追加" });
}

describe.each([
  { name: "箇条書きの取り込み", renderScreen: renderOutline },
  { name: "ファイルの取り込み", renderScreen: renderExchange },
])("$name のプレビュー画面", ({ renderScreen }) => {
  it("親の候補が無いときは、文だけを表示してラジオボタンを置かない", () => {
    renderScreen(createProps());

    expect(screen.getByText("新しいルートとして追加します。")).toBeInTheDocument();
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
  });

  it("親が見つからないときも「子として追加」を選べる", async () => {
    const user = userEvent.setup();
    const props = createProps({ kind: "missing" });
    renderScreen(props);

    const child = screen.getByRole("radio", { name: "選択していたノードの子として追加" });
    expect(child).toBeEnabled();
    await user.click(child);

    expect(props.onTargetChange).toHaveBeenCalledTimes(1);
    expect(props.onTargetChange).toHaveBeenCalledWith("child");
  });

  it("長い親ラベルの行に、折り返しの指定がある", () => {
    const label = "W".repeat(40);
    renderScreen(createProps({ kind: "found", label }));

    const row = screen
      .getByRole("radio", { name: `選択中のノード「${label}」の子として追加` })
      .closest("label");
    expect(row).toHaveClass("[overflow-wrap:anywhere]");
    // 併記すると break-word が勝ち、fieldset の最小幅が縮まずにはみ出す
    expect(row).not.toHaveClass("break-words");
  });

  it.each(["Enter", " "])(
    "「マップに追加」の押し続けの %p の keydown だけを preventDefault する",
    (key) => {
      renderScreen(createProps());

      expect(fireEvent.keyDown(submitButton(), { key, repeat: true })).toBe(false);
      expect(fireEvent.keyDown(submitButton(), { key, repeat: false })).toBe(true);
    },
  );

  it("「マップに追加」はダブルクリックの続きの click を無視する", () => {
    const props = createProps();
    renderScreen(props);

    fireEvent.click(submitButton(), { detail: 2 });
    expect(props.onSubmit).not.toHaveBeenCalled();

    fireEvent.click(submitButton(), { detail: 1 });
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });
});
