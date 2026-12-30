import { act, render, renderHook, screen } from "@testing-library/react";
import { createRef, type KeyboardEvent } from "react";
import { useShareMentionAutocomplete } from "@/hooks/useShareMentionAutocomplete";

function keyEvent(partial: Partial<KeyboardEvent<HTMLTextAreaElement>>): KeyboardEvent<HTMLTextAreaElement> {
  return {
    key: "Enter",
    ctrlKey: false,
    metaKey: false,
    preventDefault: jest.fn(),
    ...partial,
  } as KeyboardEvent<HTMLTextAreaElement>;
}

describe("useShareMentionAutocomplete", () => {
  it("mentionDisplayNames が無いときは無効で候補を開かない", () => {
    const onChange = jest.fn();
    const textareaRef = createRef<HTMLTextAreaElement>();
    const { result } = renderHook(() =>
      useShareMentionAutocomplete({
        value: "@山",
        onChange,
        mentionDisplayNames: undefined,
        textareaRef,
      }),
    );
    expect(result.current.enabled).toBe(false);
    expect(result.current.open).toBe(false);
  });

  it("@ クエリに合う候補を出し、Enter で挿入して onChange する", () => {
    const onChange = jest.fn();
    const textareaRef = createRef<HTMLTextAreaElement>();
    const { result, rerender } = renderHook(
      ({ value }: { value: string }) =>
        useShareMentionAutocomplete({
          value,
          onChange,
          mentionDisplayNames: ["山田", "佐藤"],
          textareaRef,
        }),
      { initialProps: { value: "" } },
    );

    act(() => {
      result.current.onValueChange("こんにちは @山", "こんにちは @山".length);
    });
    rerender({ value: "こんにちは @山" });

    expect(result.current.enabled).toBe(true);
    expect(result.current.open).toBe(true);
    expect(result.current.options).toEqual(["山田"]);

    const event = keyEvent({ key: "Enter" });
    let handled = false;
    act(() => {
      handled = result.current.handleKeyDown(event);
    });
    expect(handled).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledWith("こんにちは @山田 ");
  });

  describe("確定後の描画フレーム", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.restoreAllMocks();
      jest.useRealTimers();
    });

    it.each([
      { detach: false, outcome: "入力欄が残れば挿入直後にカーソルを戻す" },
      { detach: true, outcome: "入力欄が外れたらフォーカスも選択範囲も操作しない" },
    ])("本文を一度だけ更新し、$outcome", ({ detach }) => {
      const value = "前 @山後";
      const textareaRef = createRef<HTMLTextAreaElement>();
      const { unmount } = render(<textarea ref={textareaRef} defaultValue={value} />);
      const box = screen.getByRole<HTMLTextAreaElement>("textbox");
      const focus = jest.spyOn(box, "focus");
      const setRange = jest.spyOn(box, "setSelectionRange");
      const onChange = jest.fn((text: string) => {
        box.value = text;
      });
      const { result } = renderHook(() =>
        useShareMentionAutocomplete({ value, onChange, mentionDisplayNames: ["山田"], textareaRef }),
      );
      act(() => result.current.syncCursor("前 @山".length));
      expect(result.current.options).toEqual(["山田"]);
      const request = jest.spyOn(window, "requestAnimationFrame");
      act(() => result.current.applyMention("山田"));

      expect(onChange.mock.calls).toEqual([["前 @山田 後"]]);
      expect(request).toHaveBeenCalledTimes(1);
      expect(focus).not.toHaveBeenCalled();
      expect(setRange).not.toHaveBeenCalled();
      expect(box.selectionStart).toBe(box.value.length);
      if (detach) unmount();

      expect(() => {
        act(() => jest.advanceTimersToNextFrame());
      }).not.toThrow();

      expect(onChange).toHaveBeenCalledTimes(1);
      if (detach) {
        expect(textareaRef.current).toBeNull();
        expect(focus).not.toHaveBeenCalled();
        expect(setRange).not.toHaveBeenCalled();
        expect(box.selectionStart).toBe(box.value.length);
      } else {
        expect(box).toHaveFocus();
        expect(box.selectionStart).toBe("前 @山田 ".length);
        expect(box.selectionEnd).toBe("前 @山田 ".length);
      }
    });
  });

  it("Ctrl/Cmd+Enter はメンションで消費せず送信側へ落とす", () => {
    const onChange = jest.fn();
    const textareaRef = createRef<HTMLTextAreaElement>();
    const { result, rerender } = renderHook(
      ({ value }: { value: string }) =>
        useShareMentionAutocomplete({
          value,
          onChange,
          mentionDisplayNames: ["山田"],
          textareaRef,
        }),
      { initialProps: { value: "" } },
    );
    act(() => {
      result.current.onValueChange("@山", 2);
    });
    rerender({ value: "@山" });
    expect(result.current.open).toBe(true);

    let handled = true;
    act(() => {
      handled = result.current.handleKeyDown(keyEvent({ key: "Enter", ctrlKey: true }));
    });
    expect(handled).toBe(false);
    expect(onChange).not.toHaveBeenCalledWith(expect.stringContaining("@山田"));
  });

  it("Escape で同じクエリの候補を閉じる", () => {
    const onChange = jest.fn();
    const textareaRef = createRef<HTMLTextAreaElement>();
    const { result, rerender } = renderHook(
      ({ value }: { value: string }) =>
        useShareMentionAutocomplete({
          value,
          onChange,
          mentionDisplayNames: ["山田"],
          textareaRef,
        }),
      { initialProps: { value: "" } },
    );
    act(() => {
      result.current.onValueChange("@山", 2);
    });
    rerender({ value: "@山" });
    expect(result.current.open).toBe(true);

    act(() => {
      result.current.handleKeyDown(keyEvent({ key: "Escape" }));
    });
    rerender({ value: "@山" });
    expect(result.current.open).toBe(false);
  });
});
