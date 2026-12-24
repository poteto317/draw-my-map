import { StrictMode, useRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LearnReviewCardsPanel } from "@/components/layout/LearnReviewCardsPanel";

describe("LearnReviewCardsPanel", () => {
  const card = {
    id: "c1",
    prompt: "Q",
    answer: "A",
    sourceNodeIds: [1] as const,
  };

  it("空状態と表裏表示", async () => {
    const user = userEvent.setup();
    const onFlip = jest.fn();
    const base = {
      open: true,
      cardIndex: 0,
      showingAnswer: false,
      onClose: jest.fn(),
      onFlip,
      onPrevious: jest.fn(),
      onNext: jest.fn(),
      canGenerate: true,
      generateDisabledReason: null,
      onMouseClick: jest.fn(),
      returnFocusFallbackRef: { current: null },
    };

    const { rerender } = render(<LearnReviewCardsPanel {...base} cards={[]} />);
    expect(screen.getByText(/まだありません/)).toBeInTheDocument();

    rerender(<LearnReviewCardsPanel {...base} cards={[card]} />);
    expect(screen.getByText("Q")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "表裏をめくる" }));
    expect(onFlip).toHaveBeenCalled();

    rerender(<LearnReviewCardsPanel {...base} cards={[card]} showingAnswer />);
    expect(screen.getByText("A")).toBeInTheDocument();
  });
});

describe("LearnReviewCardsPanel のフォーカス制御", () => {
  const cards = [
    { id: "c1", prompt: "Q1", answer: "A1", sourceNodeIds: [1] as const },
    { id: "c2", prompt: "Q2", answer: "A2", sourceNodeIds: [2] as const },
  ];
  const onClose = jest.fn();
  const onFlip = jest.fn();
  const onMouseClick = jest.fn();

  type HarnessProps = {
    open: boolean;
    hasCards?: boolean;
    openerShown?: boolean;
    openerDisabled?: boolean;
  };

  function Harness({
    open,
    hasCards = true,
    openerShown = true,
    openerDisabled = false,
  }: HarnessProps) {
    const fallbackRef = useRef<HTMLButtonElement>(null);
    return (
      <>
        <button ref={fallbackRef} type="button">
          学習を終了
        </button>
        {openerShown && (
          <button type="button" disabled={openerDisabled}>
            復習カード
          </button>
        )}
        <LearnReviewCardsPanel
          open={open}
          cards={hasCards ? cards : []}
          cardIndex={0}
          showingAnswer={false}
          onClose={onClose}
          onFlip={onFlip}
          onPrevious={() => {}}
          onNext={() => {}}
          canGenerate
          generateDisabledReason={null}
          onMouseClick={onMouseClick}
          returnFocusFallbackRef={fallbackRef}
        />
      </>
    );
  }

  function button(name: string) {
    return screen.getByRole("button", { name });
  }

  // 閉じた状態でマウントし、開くボタンにフォーカスしてから開く
  function openPanel({ hasCards = true, wrapper }: { hasCards?: boolean; wrapper?: typeof StrictMode } = {}) {
    const result = render(<Harness open={false} hasCards={hasCards} />, { wrapper });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    button("復習カード").focus();
    result.rerender(<Harness open hasCards={hasCards} />);
    return result;
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("カードがあれば「表裏をめくる」にフォーカスし、Escape で onClose を呼ぶ", () => {
    openPanel();
    expect(button("表裏をめくる")).toHaveFocus();
    fireEvent.keyDown(button("表裏をめくる"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("カードが無ければ「閉じる」にフォーカスし、開いたままカードができてもフォーカスを動かさない", () => {
    const { rerender } = openPanel({ hasCards: false });
    expect(button("閉じる")).toHaveFocus();
    rerender(<Harness open />);
    expect(button("閉じる")).toHaveFocus();
  });

  it("Tab・Shift+Tab がダイアログ内で循環する", () => {
    openPanel();
    button("閉じる").focus();
    fireEvent.keyDown(button("閉じる"), { key: "Tab" });
    // 先頭のカードでは「前へ」が無効なので、「表裏をめくる」が最初になる
    expect(button("表裏をめくる")).toHaveFocus();
    fireEvent.keyDown(button("表裏をめくる"), { key: "Tab", shiftKey: true });
    expect(button("閉じる")).toHaveFocus();
  });

  it("背景を押しても閉じず、フォーカスも外へ出ない", () => {
    openPanel();
    const overlay = screen.getByRole("dialog").parentElement!;
    expect(fireEvent.pointerDown(overlay)).toBe(false);
    expect(fireEvent.mouseDown(overlay)).toBe(false);
    fireEvent.click(overlay, { detail: 1 });
    expect(button("表裏をめくる")).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each(["Enter", " "])("押し続けた %p だけを止める", (key) => {
    openPanel();
    for (const name of ["表裏をめくる", "次へ", "閉じる"]) {
      expect(fireEvent.keyDown(button(name), { key, repeat: true })).toBe(false);
      expect(fireEvent.keyDown(button(name), { key })).toBe(true);
    }
  });

  it("マウスのクリックだけを記録し、ダブルクリックの続きは届けない", () => {
    openPanel();
    fireEvent.click(button("表裏をめくる"), { detail: 0 });
    expect(onMouseClick).not.toHaveBeenCalled();
    fireEvent.click(button("表裏をめくる"), { detail: 1 });
    expect(onMouseClick).toHaveBeenCalledTimes(1);
    fireEvent.click(button("表裏をめくる"), { detail: 2 });
    expect(onMouseClick).toHaveBeenCalledTimes(2);
    expect(onFlip).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["通常", undefined],
    ["StrictMode", StrictMode],
  ])("閉じると開いたボタンへフォーカスを戻す（%s）", (_, wrapper) => {
    const { rerender } = openPanel({ wrapper });
    expect(button("表裏をめくる")).toHaveFocus();
    rerender(<Harness open={false} />);
    expect(button("復習カード")).toHaveFocus();
  });

  it.each([
    ["外れた", { openerShown: false }],
    ["無効になった", { openerDisabled: true }],
  ])("開いたボタンが%sときは代わりの要素へ送る", (_, closedProps) => {
    const { rerender } = openPanel();
    rerender(<Harness open={false} {...closedProps} />);
    expect(button("学習を終了")).toHaveFocus();
  });
});
