import { act, renderHook } from "@testing-library/react";
import { createDefaultDockLayout } from "@/domain/dock/defaultDockLayout";
import { DEFAULT_WHEEL_ZOOM_SENSITIVITY } from "@/domain/uiPrefs/uiPrefsModel";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";
import { resolveLocalPrefsStorage } from "@/services/persistence/localPrefsStorage";
import { UI_PREFS_STORAGE_KEY } from "@/services/persistence/uiPrefsStorage";
import { useUiPrefs } from "@/hooks/useUiPrefs";

describe("useUiPrefs", () => {
  it("初期読込で localStorage から感度を得る", () => {
    const { storage } = createRecordingStorage({
      initial: {
        [UI_PREFS_STORAGE_KEY]: JSON.stringify({
          version: 1,
          wheelZoomSensitivity: 0.004,
        }),
      },
    });
    const { result } = renderHook(() => useUiPrefs(storage));

    expect(result.current.prefs.wheelZoomSensitivity).toBe(0.004);
    expect(result.current.prefs.dockLayout).toEqual(createDefaultDockLayout());
  });

  it("感度変更でストレージへ書き込む", () => {
    const { storage, operations } = createRecordingStorage();
    const { result } = renderHook(() => useUiPrefs(storage));
    const dockLayout = createDefaultDockLayout();

    act(() => {
      result.current.setWheelZoomSensitivity(0.005);
    });

    expect(result.current.prefs.wheelZoomSensitivity).toBe(0.005);
    expect(result.current.prefs.dockLayout).toEqual(dockLayout);
    expect(result.current.prefs.showMinimap).toBe(true);
    expect(operations.at(-1)).toEqual({
      type: "setItem",
      key: UI_PREFS_STORAGE_KEY,
      value: JSON.stringify({
        version: 1,
        wheelZoomSensitivity: 0.005,
        dockLayout,
        showMinimap: true,
      }),
    });
  });

  it("書き込み失敗でもメモリ上の感度は更新する", () => {
    const { storage } = createRecordingStorage({
      failSetItem: () => true,
    });
    const { result } = renderHook(() => useUiPrefs(storage));

    act(() => {
      result.current.setWheelZoomSensitivity(0.0035);
    });

    expect(result.current.prefs.wheelZoomSensitivity).toBe(0.0035);
  });

  it("未保存時は既定感度から始まる", () => {
    const { storage } = createRecordingStorage();
    const { result } = renderHook(() => useUiPrefs(storage));

    expect(result.current.prefs.wheelZoomSensitivity)
      .toBe(DEFAULT_WHEEL_ZOOM_SENSITIVITY);
  });

  it("setDockLayout で visible／並びを保存し prefs を更新する", () => {
    const { storage, operations } = createRecordingStorage();
    const { result } = renderHook(() => useUiPrefs(storage));

    act(() => {
      const write = result.current.setDockLayout({
        visibleSlotIds: ["undoRedo", "voiceInput", "collab"],
      });
      expect(write).toEqual({ ok: true });
    });

    expect(result.current.prefs.dockLayout).toEqual({
      visibleSlotIds: ["undoRedo", "voiceInput", "collab"],
    });
    expect(operations.at(-1)).toEqual({
      type: "setItem",
      key: UI_PREFS_STORAGE_KEY,
      value: JSON.stringify({
        version: 1,
        wheelZoomSensitivity: DEFAULT_WHEEL_ZOOM_SENSITIVITY,
        dockLayout: { visibleSlotIds: ["undoRedo", "voiceInput", "collab"] },
        showMinimap: true,
      }),
    });
  });

  it("setDockLayout の書き込み失敗ではメモリ上の dockLayout を進めない", () => {
    const { storage } = createRecordingStorage({
      failSetItem: () => true,
    });
    const { result } = renderHook(() => useUiPrefs(storage));
    const before = result.current.prefs.dockLayout;

    act(() => {
      const write = result.current.setDockLayout({
        visibleSlotIds: ["commandPalette"],
      });
      expect(write.ok).toBe(false);
    });

    expect(result.current.prefs.dockLayout).toEqual(before);
  });

  it("setShowMinimap(false) で prefs と storage が false になり感度・dock は残る", () => {
    const { storage, operations } = createRecordingStorage({
      initial: {
        [UI_PREFS_STORAGE_KEY]: JSON.stringify({
          version: 1,
          wheelZoomSensitivity: 0.004,
          showMinimap: true,
          dockLayout: { visibleSlotIds: ["undoRedo", "voiceInput"] },
        }),
      },
    });
    const { result } = renderHook(() => useUiPrefs(storage));

    act(() => {
      result.current.setShowMinimap(false);
    });

    expect(result.current.prefs.showMinimap).toBe(false);
    expect(result.current.prefs.wheelZoomSensitivity).toBe(0.004);
    expect(result.current.prefs.dockLayout).toEqual({
      visibleSlotIds: ["undoRedo", "voiceInput"],
    });
    expect(operations.at(-1)).toEqual({
      type: "setItem",
      key: UI_PREFS_STORAGE_KEY,
      value: JSON.stringify({
        version: 1,
        wheelZoomSensitivity: 0.004,
        showMinimap: false,
        dockLayout: { visibleSlotIds: ["undoRedo", "voiceInput"] },
      }),
    });
  });

  it("書き込み失敗でもメモリ上の showMinimap は更新する", () => {
    const { storage } = createRecordingStorage({
      failSetItem: () => true,
    });
    const { result } = renderHook(() => useUiPrefs(storage));

    act(() => {
      result.current.setShowMinimap(false);
    });

    expect(result.current.prefs.showMinimap).toBe(false);
  });

  it("setWheelZoomSensitivity のあと showMinimap が落ちない", () => {
    const { storage, operations } = createRecordingStorage({
      initial: {
        [UI_PREFS_STORAGE_KEY]: JSON.stringify({
          version: 1,
          wheelZoomSensitivity: 0.004,
          showMinimap: false,
          dockLayout: createDefaultDockLayout(),
        }),
      },
    });
    const { result } = renderHook(() => useUiPrefs(storage));

    act(() => {
      result.current.setWheelZoomSensitivity(0.005);
    });

    expect(result.current.prefs.showMinimap).toBe(false);
    expect(operations.at(-1)).toEqual({
      type: "setItem",
      key: UI_PREFS_STORAGE_KEY,
      value: JSON.stringify({
        version: 1,
        wheelZoomSensitivity: 0.005,
        showMinimap: false,
        dockLayout: createDefaultDockLayout(),
      }),
    });
  });

  it("setDockLayout のあと showMinimap が落ちない", () => {
    const { storage, operations } = createRecordingStorage({
      initial: {
        [UI_PREFS_STORAGE_KEY]: JSON.stringify({
          version: 1,
          wheelZoomSensitivity: 0.004,
          showMinimap: false,
          dockLayout: createDefaultDockLayout(),
        }),
      },
    });
    const { result } = renderHook(() => useUiPrefs(storage));

    act(() => {
      result.current.setDockLayout({
        visibleSlotIds: ["undoRedo", "collab"],
      });
    });

    expect(result.current.prefs.showMinimap).toBe(false);
    expect(operations.at(-1)).toEqual({
      type: "setItem",
      key: UI_PREFS_STORAGE_KEY,
      value: JSON.stringify({
        version: 1,
        wheelZoomSensitivity: 0.004,
        showMinimap: false,
        dockLayout: { visibleSlotIds: ["undoRedo", "collab"] },
      }),
    });
  });

  it("localStorage が使えないときも、変えた感度が描画し直した後に残る", () => {
    const getter = jest
      .spyOn(window, "localStorage", "get")
      .mockImplementation(() => {
        throw new DOMException("blocked", "SecurityError");
      });

    try {
      const first = renderHook(() => useUiPrefs());
      act(() => {
        first.result.current.setWheelZoomSensitivity(0.005);
      });
      first.unmount();

      const second = renderHook(() => useUiPrefs());
      expect(second.result.current.prefs.wheelZoomSensitivity).toBe(0.005);
    } finally {
      // 代替はモジュールに残るので、getter を戻す前に消す
      resolveLocalPrefsStorage().removeItem(UI_PREFS_STORAGE_KEY);
      getter.mockRestore();
    }
  });
});