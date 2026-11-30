import { act, renderHook } from "@testing-library/react";
import { pointerCoarseMediaQuery } from "@/domain/view/pointerCoarse";
import { usePointerCoarse } from "@/hooks/usePointerCoarse";
import { installPointerCoarseMatchMedia } from "@/testing/mockPointerCoarseMatchMedia";

describe("usePointerCoarse", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("matchMedia クエリに (pointer: coarse) を使う", () => {
    const matchMedia = jest.fn(() => ({
      matches: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));
    Object.defineProperty(window, "matchMedia", { configurable: true, value: matchMedia });
    renderHook(() => usePointerCoarse());
    expect(matchMedia).toHaveBeenCalledWith(pointerCoarseMediaQuery());
  });

  it("初回 matches を反映する", () => {
    installPointerCoarseMatchMedia(true);
    const { result } = renderHook(() => usePointerCoarse());
    expect(result.current).toBe(true);
  });

  it("matchMedia の change で更新する", () => {
    const media = installPointerCoarseMatchMedia(false);
    const { result } = renderHook(() => usePointerCoarse());
    expect(result.current).toBe(false);
    act(() => {
      media.setMatches(true);
    });
    expect(result.current).toBe(true);
  });

  it("unmount で removeEventListener する", () => {
    const removeEventListener = jest.fn();
    const addEventListener = jest.fn();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: jest.fn(() => ({
        matches: false,
        addEventListener,
        removeEventListener,
      })),
    });
    const { unmount } = renderHook(() => usePointerCoarse());
    expect(addEventListener).toHaveBeenCalledWith("change", expect.any(Function));
    unmount();
    expect(removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
  });
});