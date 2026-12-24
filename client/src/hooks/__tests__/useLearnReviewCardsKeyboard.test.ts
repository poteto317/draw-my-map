import { fireEvent, renderHook } from "@testing-library/react";
import { useLearnReviewCardsKeyboard } from "@/hooks/useLearnReviewCardsKeyboard";

describe("useLearnReviewCardsKeyboard", () => {
  it("有効時に Space で表裏・矢印で前後を呼ぶ", () => {
    const onFlip = jest.fn();
    const onPrevious = jest.fn();
    const onNext = jest.fn();
    renderHook(() =>
      useLearnReviewCardsKeyboard({ enabled: true, onFlip, onPrevious, onNext }),
    );

    fireEvent.keyDown(window, { key: " ", code: "Space" });
    expect(onFlip).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(onPrevious).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("入力フォーカス中はキーを奪わない", () => {
    const onFlip = jest.fn();
    renderHook(() =>
      useLearnReviewCardsKeyboard({
        enabled: true,
        onFlip,
        onPrevious: jest.fn(),
        onNext: jest.fn(),
      }),
    );
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    fireEvent.keyDown(input, { key: " ", code: "Space" });
    expect(onFlip).not.toHaveBeenCalled();
    input.remove();
  });

  it("ボタンフォーカス中は Space を奪わず、ボタン自身の動作に任せる", () => {
    const onFlip = jest.fn();
    renderHook(() =>
      useLearnReviewCardsKeyboard({
        enabled: true,
        onFlip,
        onPrevious: jest.fn(),
        onNext: jest.fn(),
      }),
    );
    const button = document.createElement("button");
    button.type = "button";
    document.body.append(button);
    button.focus();
    // true は preventDefault されていないことを示す
    expect(fireEvent.keyDown(button, { key: " ", code: "Space" })).toBe(true);
    expect(onFlip).not.toHaveBeenCalled();
    button.remove();
  });

  it("フォーカス中のボタンが無効になった後の Space は表裏を呼ぶ", () => {
    const onFlip = jest.fn();
    renderHook(() =>
      useLearnReviewCardsKeyboard({
        enabled: true,
        onFlip,
        onPrevious: jest.fn(),
        onNext: jest.fn(),
      }),
    );
    const button = document.createElement("button");
    button.type = "button";
    document.body.append(button);
    button.focus();
    // 端のカードへ進むと、フォーカスを持ったまま「次へ」「前へ」が無効になる
    button.disabled = true;
    fireEvent.keyDown(button, { key: " ", code: "Space" });
    expect(onFlip).toHaveBeenCalledTimes(1);
    button.remove();
  });

  it("ボタンフォーカス中も矢印で前後を呼ぶ", () => {
    const onPrevious = jest.fn();
    const onNext = jest.fn();
    renderHook(() =>
      useLearnReviewCardsKeyboard({
        enabled: true,
        onFlip: jest.fn(),
        onPrevious,
        onNext,
      }),
    );
    const button = document.createElement("button");
    button.type = "button";
    document.body.append(button);
    button.focus();
    fireEvent.keyDown(button, { key: "ArrowLeft" });
    expect(onPrevious).toHaveBeenCalledTimes(1);
    expect(onNext).not.toHaveBeenCalled();
    fireEvent.keyDown(button, { key: "ArrowRight" });
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onPrevious).toHaveBeenCalledTimes(1);
    button.remove();
  });
});
