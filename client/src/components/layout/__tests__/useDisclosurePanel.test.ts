import { act, renderHook } from "@testing-library/react";
import { useDisclosurePanel } from "@/components/layout/useDisclosurePanel";

describe("useDisclosurePanel", () => {
  it("toggle で開閉し、close で閉じ、再描画しても関数の参照とパネルの ID を変えない", () => {
    const { result, rerender } = renderHook(() => useDisclosurePanel({ available: true }));
    const first = result.current;
    expect(first.open).toBe(false);

    act(() => first.toggle());
    expect(result.current.open).toBe(true);
    act(() => first.toggle());
    expect(result.current.open).toBe(false);
    act(() => first.toggle());
    act(() => first.close());
    expect(result.current.open).toBe(false);

    rerender();
    expect(result.current.toggle).toBe(first.toggle);
    expect(result.current.close).toBe(first.close);
    expect(result.current.panelId).toBe(first.panelId);
  });

  it("使えないままでも toggle で開き、使えない理由が増えたときに閉じる", () => {
    const { result, rerender } = renderHook(
      (props: { available: boolean; blocked: boolean }) => useDisclosurePanel(props),
      { initialProps: { available: false, blocked: false } },
    );
    act(() => result.current.toggle());
    expect(result.current.open).toBe(true);

    rerender({ available: false, blocked: true });
    expect(result.current.open).toBe(false);
  });
});
