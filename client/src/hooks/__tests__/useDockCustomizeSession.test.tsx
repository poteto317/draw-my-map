import { act, renderHook } from "@testing-library/react";
import { createDefaultDockVisibleSlotIds } from "@/domain/dock/defaultDockLayout";
import type { DockLayoutPrefs } from "@/domain/dock/defaultDockLayout";
import type { SetDockLayoutResult } from "@/hooks/useUiPrefs";
import { useDockCustomizeSession } from "@/hooks/useDockCustomizeSession";

describe("useDockCustomizeSession", () => {
  it("openCustomize で現在の visible を下書きに載せ、open にする", () => {
    const setDockLayout = jest.fn((): SetDockLayoutResult => ({ ok: true }));
    const { result } = renderHook(() =>
      useDockCustomizeSession({
        visibleSlotIds: ["undoRedo", "collab"],
        setDockLayout,
      }),
    );

    expect(result.current.open).toBe(false);

    act(() => {
      result.current.openCustomize();
    });

    expect(result.current.open).toBe(true);
    expect(result.current.draftVisibleSlotIds).toEqual(["undoRedo", "collab"]);
  });

  it("apply 成功で setDockLayout を呼び閉じる", () => {
    const setDockLayout = jest.fn(
      (layout: DockLayoutPrefs): SetDockLayoutResult => {
        expect(layout.visibleSlotIds).toEqual(["commandPalette"]);
        return { ok: true };
      },
    );
    const { result } = renderHook(() =>
      useDockCustomizeSession({
        visibleSlotIds: ["undoRedo"],
        setDockLayout,
      }),
    );

    act(() => {
      result.current.openCustomize();
      result.current.setDraftVisibleSlotIds(["commandPalette"]);
    });

    let applyResult: SetDockLayoutResult | undefined;
    act(() => {
      applyResult = result.current.applyCustomize();
    });

    expect(applyResult).toEqual({ ok: true });
    expect(setDockLayout).toHaveBeenCalledTimes(1);
    expect(result.current.open).toBe(false);
  });

  it("apply 失敗では閉じず、setDockLayout のロールバックに委ねる", () => {
    const setDockLayout = jest.fn(
      (): SetDockLayoutResult => ({ ok: false, message: "失敗" }),
    );
    const { result } = renderHook(() =>
      useDockCustomizeSession({
        visibleSlotIds: ["undoRedo"],
        setDockLayout,
      }),
    );

    act(() => {
      result.current.openCustomize();
      result.current.setDraftVisibleSlotIds(["commandPalette"]);
    });
    act(() => {
      expect(result.current.applyCustomize()).toEqual({
        ok: false,
        message: "失敗",
      });
    });

    expect(result.current.open).toBe(true);
    expect(setDockLayout).toHaveBeenCalledTimes(1);
    expect(setDockLayout).toHaveBeenCalledWith({
      visibleSlotIds: ["commandPalette"],
    });
  });

  it("resetDraftToDefault は既定 visible を下書きへ入れる", () => {
    const { result } = renderHook(() =>
      useDockCustomizeSession({
        visibleSlotIds: ["collab"],
        setDockLayout: () => ({ ok: true }),
      }),
    );

    act(() => {
      result.current.openCustomize();
      result.current.resetDraftToDefault();
    });

    expect(result.current.draftVisibleSlotIds).toEqual(
      createDefaultDockVisibleSlotIds(),
    );
  });

  it("cancelCustomize は保存せずに閉じる", () => {
    const setDockLayout = jest.fn((): SetDockLayoutResult => ({ ok: true }));
    const initialProps: DockLayoutPrefs = { visibleSlotIds: ["undoRedo"] };
    const { result, rerender } = renderHook(
      ({ visibleSlotIds }: DockLayoutPrefs) =>
        useDockCustomizeSession({ visibleSlotIds, setDockLayout }),
      { initialProps },
    );

    act(() => {
      result.current.openCustomize();
      result.current.setDraftVisibleSlotIds(["commandPalette"]);
    });

    // 開いている間に、別のタブの変更が届いた状態
    rerender({ visibleSlotIds: ["collab"] });
    expect(result.current.draftVisibleSlotIds).toEqual(["commandPalette"]);

    act(() => {
      result.current.cancelCustomize();
    });

    expect(setDockLayout).not.toHaveBeenCalled();
    expect(result.current.open).toBe(false);

    act(() => {
      result.current.openCustomize();
    });

    expect(result.current.draftVisibleSlotIds).toEqual(["collab"]);
  });
});
