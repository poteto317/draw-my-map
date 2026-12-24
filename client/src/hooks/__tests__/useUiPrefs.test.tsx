import { StrictMode } from "react";
import { act, renderHook } from "@testing-library/react";
import { createDefaultDockLayout } from "@/domain/dock/defaultDockLayout";
import {
  DEFAULT_WHEEL_ZOOM_SENSITIVITY,
  type UiPrefsV1,
} from "@/domain/uiPrefs/uiPrefsModel";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";
import { resolveLocalPrefsStorage } from "@/services/persistence/localPrefsStorage";
import { emitStorageEventForTesting } from "@/services/persistence/storageEventHub";
import { UI_PREFS_STORAGE_KEY } from "@/services/persistence/uiPrefsStorage";
import { useUiPrefs } from "@/hooks/useUiPrefs";

// 既定値に戻ったことを見分けられるよう、3項目とも既定値と違う値にする
const SAVED: UiPrefsV1 = {
  version: 1,
  wheelZoomSensitivity: 0.004,
  dockLayout: { visibleSlotIds: ["undoRedo", "voiceInput"] },
  showMinimap: false,
};
const OTHER_TAB: UiPrefsV1 = {
  version: 1,
  wheelZoomSensitivity: 0.006,
  dockLayout: { visibleSlotIds: ["collab"] },
  showMinimap: true,
};

function savedEntry(prefs: UiPrefsV1): Record<string, string> {
  return { [UI_PREFS_STORAGE_KEY]: JSON.stringify(prefs) };
}

function readSaved(storage: Storage): unknown {
  return JSON.parse(storage.getItem(UI_PREFS_STORAGE_KEY) ?? "null");
}

function emitStorageEvent(key: string | null): void {
  act(() => {
    emitStorageEventForTesting(new StorageEvent("storage", { key }));
  });
}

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

  it("同じ act で続けて変えた2項目が、画面と保存の両方に残る", () => {
    const { storage } = createRecordingStorage({ initial: savedEntry(SAVED) });
    const { result } = renderHook(() => useUiPrefs(storage));

    act(() => {
      result.current.setWheelZoomSensitivity(0.005);
      result.current.setShowMinimap(true);
    });

    const expected = { ...SAVED, wheelZoomSensitivity: 0.005, showMinimap: true };
    expect(result.current.prefs).toEqual(expected);
    expect(readSaved(storage)).toEqual(expected);
  });

  describe("別のタブが保存したとき", () => {
    const changes: [string, Partial<UiPrefsV1>, (hook: ReturnType<typeof useUiPrefs>) => void][] = [
      [
        "感度",
        { wheelZoomSensitivity: 0.005 },
        (hook) => hook.setWheelZoomSensitivity(0.005),
      ],
      [
        "ミニマップ",
        { showMinimap: true },
        (hook) => hook.setShowMinimap(true),
      ],
      [
        "Dock",
        { dockLayout: { visibleSlotIds: ["commandPalette"] } },
        (hook) => hook.setDockLayout({ visibleSlotIds: ["commandPalette"] }),
      ],
    ];

    it.each(changes)("イベントが届く前に%sを変えても、別のタブの変更が残る", (_label, patch, change) => {
      const { storage } = createRecordingStorage({ initial: savedEntry(SAVED) });
      const { result } = renderHook(() => useUiPrefs(storage));
      const other = { ...OTHER_TAB, showMinimap: false, futureFlag: "keep" };
      storage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(other));

      act(() => {
        change(result.current);
      });

      expect(readSaved(storage)).toEqual({ ...other, ...patch });
      expect(result.current.prefs).toEqual({ ...SAVED, ...patch });
    });

    it.each(changes)("保存値が消えた後に%sを変えると、画面の値を土台に保存する", (_label, patch, change) => {
      const { storage } = createRecordingStorage({ initial: savedEntry(SAVED) });
      const { result } = renderHook(() => useUiPrefs(storage));
      storage.removeItem(UI_PREFS_STORAGE_KEY);

      act(() => {
        change(result.current);
      });

      expect(readSaved(storage)).toEqual({ ...SAVED, ...patch });
    });

    it.each([
      ["UI 設定のキー", UI_PREFS_STORAGE_KEY],
      ["key が null", null],
    ])("storage イベント（%s）で画面に反映する", (_label, key) => {
      const { storage } = createRecordingStorage({ initial: savedEntry(SAVED) });
      const { result } = renderHook(() => useUiPrefs(storage));
      storage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(OTHER_TAB));

      emitStorageEvent(key);

      expect(result.current.prefs).toEqual(OTHER_TAB);
    });

    it("関係の無いキーのイベントでは変わらない", () => {
      const { storage } = createRecordingStorage({ initial: savedEntry(SAVED) });
      const { result } = renderHook(() => useUiPrefs(storage));
      storage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(OTHER_TAB));

      emitStorageEvent("other-key");

      expect(result.current.prefs).toEqual(SAVED);
    });

    it.each([
      ["UI 設定のキー", UI_PREFS_STORAGE_KEY],
      ["key が null", null],
    ])("保存値が消えたイベント（%s）では画面の値を保つ", (_label, key) => {
      const { storage } = createRecordingStorage({ initial: savedEntry(SAVED) });
      const { result } = renderHook(() => useUiPrefs(storage));
      storage.removeItem(UI_PREFS_STORAGE_KEY);

      emitStorageEvent(key);

      expect(result.current.prefs).toEqual(SAVED);
    });

    it("保存値が壊れているときは画面の値を保つ", () => {
      const { storage } = createRecordingStorage({ initial: savedEntry(SAVED) });
      const { result } = renderHook(() => useUiPrefs(storage));
      storage.setItem(UI_PREFS_STORAGE_KEY, "{");

      emitStorageEvent(UI_PREFS_STORAGE_KEY);

      expect(result.current.prefs).toEqual(SAVED);
    });

    it("読み取りが例外のときは画面の値を保つ", () => {
      const options = { initial: savedEntry(SAVED), failGetItem: false };
      const { storage } = createRecordingStorage(options);
      const { result } = renderHook(() => useUiPrefs(storage));
      options.failGetItem = true;

      emitStorageEvent(UI_PREFS_STORAGE_KEY);

      expect(result.current.prefs).toEqual(SAVED);
    });

    it("storage が変わったら、新しい storage から読む", () => {
      const first = createRecordingStorage({ initial: savedEntry(SAVED) });
      const second = createRecordingStorage({ initial: savedEntry(OTHER_TAB) });
      const { result, rerender } = renderHook(
        ({ storage }) => useUiPrefs(storage),
        { initialProps: { storage: first.storage } },
      );
      rerender({ storage: second.storage });

      emitStorageEvent(UI_PREFS_STORAGE_KEY);

      expect(result.current.prefs).toEqual(OTHER_TAB);
    });

    it("StrictMode でも、解除後のイベントでは読み直さない", () => {
      const { storage } = createRecordingStorage({ initial: savedEntry(SAVED) });
      const { unmount } = renderHook(() => useUiPrefs(storage), { wrapper: StrictMode });
      unmount();
      const getItem = jest.spyOn(storage, "getItem");

      emitStorageEvent(UI_PREFS_STORAGE_KEY);

      expect(getItem).not.toHaveBeenCalled();
    });
  });

  it("読み取りが例外のときは書き込まず、感度とミニマップだけを画面に反映する", () => {
    const options = { initial: savedEntry(SAVED), failGetItem: false };
    const { storage, operations } = createRecordingStorage(options);
    const { result } = renderHook(() => useUiPrefs(storage));
    options.failGetItem = true;

    act(() => {
      result.current.setWheelZoomSensitivity(0.005);
      result.current.setShowMinimap(true);
      expect(result.current.setDockLayout({ visibleSlotIds: ["commandPalette"] }).ok)
        .toBe(false);
    });

    expect(result.current.prefs).toEqual({
      ...SAVED,
      wheelZoomSensitivity: 0.005,
      showMinimap: true,
    });
    expect(operations).toEqual([]);
  });
});