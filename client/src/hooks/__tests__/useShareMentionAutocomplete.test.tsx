import { act, renderHook } from "@testing-library/react";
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
