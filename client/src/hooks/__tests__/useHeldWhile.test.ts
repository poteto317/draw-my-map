import { renderHook } from "@testing-library/react";
import { useHeldWhile } from "@/hooks/useHeldWhile";

type Props = { value: string; held: boolean };

function renderHeld(initialProps: Props) {
  return renderHook(({ value, held }: Props) => useHeldWhile(value, held), { initialProps });
}

describe("useHeldWhile", () => {
  it("held でなければ最新の値を返す", () => {
    const { result, rerender } = renderHeld({ value: "a", held: false });
    expect(result.current).toBe("a");
    rerender({ value: "b", held: false });
    expect(result.current).toBe("b");
  });

  it("held の間は直前の値を返し、終わると最新の値を返す", () => {
    const { result, rerender } = renderHeld({ value: "a", held: false });
    rerender({ value: "b", held: false });
    rerender({ value: "b", held: true });
    rerender({ value: "c", held: true });
    expect(result.current).toBe("b");
    rerender({ value: "d", held: true });
    expect(result.current).toBe("b");
    rerender({ value: "d", held: false });
    expect(result.current).toBe("d");
  });

  it("held になるのと同時に値が変わっても、直前の値を返す", () => {
    const { result, rerender } = renderHeld({ value: "a", held: false });
    rerender({ value: "b", held: true });
    expect(result.current).toBe("a");
  });

  it("もう一度 held になると、その直前の値を保つ", () => {
    const { result, rerender } = renderHeld({ value: "a", held: true });
    rerender({ value: "b", held: false });
    rerender({ value: "b", held: true });
    rerender({ value: "c", held: true });
    expect(result.current).toBe("b");
  });

  it("held で始まったときは最初の値を保つ", () => {
    const { result, rerender } = renderHeld({ value: "a", held: true });
    rerender({ value: "b", held: true });
    expect(result.current).toBe("a");
  });
});
