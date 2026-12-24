import { StrictMode, useLayoutEffect, useRef } from "react";
import { render, screen } from "@testing-library/react";
import { useDialogReturnFocus } from "@/components/layout/useDialogReturnFocus";

type HarnessProps = {
  open: boolean;
  openerShown?: boolean;
  openerDisabled?: boolean;
  fieldsetDisabled?: boolean;
  fallbackDisabled?: boolean;
};

let skipReturnFocus: () => void;

function Inner({ captureReturnFocus }: { captureReturnFocus: () => void }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    captureReturnFocus();
    buttonRef.current?.focus();
  }, [captureReturnFocus]);
  return (
    <button ref={buttonRef} type="button">
      中のボタン
    </button>
  );
}

function Harness({
  open,
  openerShown = true,
  openerDisabled = false,
  fieldsetDisabled = false,
  fallbackDisabled = false,
}: HarnessProps) {
  const fallbackRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useDialogReturnFocus({ open, fallbackRef });
  useLayoutEffect(() => {
    skipReturnFocus = returnFocus.skipReturnFocus;
  });
  return (
    <>
      {openerShown && (
        <fieldset disabled={fieldsetDisabled}>
          <button type="button" disabled={openerDisabled}>
            開くボタン
          </button>
        </fieldset>
      )}
      <button ref={fallbackRef} type="button" disabled={fallbackDisabled}>
        代わりのボタン
      </button>
      <button type="button">別のボタン</button>
      {open && <Inner captureReturnFocus={returnFocus.captureReturnFocus} />}
    </>
  );
}

function button(name: string) {
  return screen.getByRole("button", { name });
}

describe("useDialogReturnFocus", () => {
  it("閉じると、開く直前にフォーカスがあった要素へ戻す", () => {
    const { rerender } = render(<Harness open={false} />);
    button("開くボタン").focus();
    rerender(<Harness open />);
    expect(button("中のボタン")).toHaveFocus();
    rerender(<Harness open={false} />);
    expect(button("開くボタン")).toHaveFocus();
  });

  it("StrictMode で控えが2回呼ばれても、最初に控えた要素へ戻す", () => {
    const { rerender } = render(<Harness open={false} />, { wrapper: StrictMode });
    button("開くボタン").focus();
    rerender(<Harness open />);
    expect(button("中のボタン")).toHaveFocus();
    rerender(<Harness open={false} />);
    expect(button("開くボタン")).toHaveFocus();
  });

  it("開くたびに控え直す", () => {
    const { rerender } = render(<Harness open={false} />);
    button("開くボタン").focus();
    rerender(<Harness open />);
    rerender(<Harness open={false} />);
    button("別のボタン").focus();
    rerender(<Harness open />);
    rerender(<Harness open={false} />);
    expect(button("別のボタン")).toHaveFocus();
  });

  it.each([
    ["文書から外れた", { openerShown: false }],
    ["無効になった", { openerDisabled: true }],
    ["fieldset ごと無効になった", { fieldsetDisabled: true }],
  ])("控えた要素が%sときは、代わりの要素へ送る", (_, closedProps) => {
    const { rerender } = render(<Harness open={false} />);
    button("開くボタン").focus();
    rerender(<Harness open />);
    rerender(<Harness open={false} {...closedProps} />);
    expect(button("代わりのボタン")).toHaveFocus();
  });

  it("開く直前のフォーカスが body のときは、代わりの要素へ送る", () => {
    const { rerender } = render(<Harness open={false} />);
    expect(document.body).toHaveFocus();
    rerender(<Harness open />);
    rerender(<Harness open={false} />);
    expect(button("代わりのボタン")).toHaveFocus();
  });

  it("代わりの要素も無効なら、フォーカスを動かさない", () => {
    const { rerender } = render(<Harness open={false} />);
    rerender(<Harness open />);
    rerender(<Harness open={false} fallbackDisabled />);
    expect(document.body).toHaveFocus();
  });

  it("一度も開いていなければ、フォーカスを動かさない", () => {
    const { rerender } = render(<Harness open={false} />);
    rerender(<Harness open={false} />);
    expect(document.body).toHaveFocus();
  });

  it("skipReturnFocus の後に閉じると戻さず、もう一度開いて閉じると戻す", () => {
    const { rerender } = render(<Harness open={false} />);
    button("開くボタン").focus();
    rerender(<Harness open />);
    skipReturnFocus();
    rerender(<Harness open={false} />);
    expect(document.body).toHaveFocus();

    button("開くボタン").focus();
    rerender(<Harness open />);
    rerender(<Harness open={false} />);
    expect(button("開くボタン")).toHaveFocus();
  });
});
