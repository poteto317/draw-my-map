import { act, renderHook } from "@testing-library/react";
import { useAppSettingsSession } from "@/hooks/useAppSettingsSession";

describe("useAppSettingsSession", () => {
  it("openSettings / closeSettings で open を切り替える", () => {
    const { result } = renderHook(() => useAppSettingsSession());

    expect(result.current.open).toBe(false);

    act(() => {
      result.current.openSettings();
    });
    expect(result.current.open).toBe(true);

    act(() => {
      result.current.closeSettings();
    });
    expect(result.current.open).toBe(false);
  });

  it("settingsButtonRef を常に返す", () => {
    const { result } = renderHook(() => useAppSettingsSession());
    expect(result.current.settingsButtonRef).toEqual({ current: null });
  });
});
