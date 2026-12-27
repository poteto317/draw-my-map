import { act, renderHook } from "@testing-library/react";
import { DEFAULT_LAYOUT_SNAP_PREFS } from "@/domain/nodes/snapGrid";
import {
  encodeLayoutSnapPrefs,
  LAYOUT_SNAP_STORAGE_KEY,
  readSnapPrefs,
} from "@/services/layoutSnapStorage";
import { resolveLocalPrefsStorage } from "@/services/persistence/localPrefsStorage";
import { emitStorageEventForTesting } from "@/services/persistence/storageEventHub";
import { useLayoutSnapPrefs } from "@/hooks/useLayoutSnapPrefs";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";

function createStoredPrefs(prefs: Parameters<typeof encodeLayoutSnapPrefs>[0]) {
  return createRecordingStorage({
    initial: { [LAYOUT_SNAP_STORAGE_KEY]: encodeLayoutSnapPrefs(prefs) },
  });
}

function emitStorageEvent(key: string | null) {
  act(() => {
    emitStorageEventForTesting(new StorageEvent("storage", { key }));
  });
}

describe("useLayoutSnapPrefs", () => {
  it("初期読込で localStorage から設定を得る", () => {
    const stored = { enabled: false, showGrid: true, gridStep: 16 };
    const { storage } = createStoredPrefs(stored);
    const { result } = renderHook(() => useLayoutSnapPrefs(storage));

    expect(result.current.prefs).toEqual(stored);
  });

  it("変更時に read→merge→write する（L-921）", () => {
    const { storage, operations } = createRecordingStorage();
    const { result } = renderHook(() => useLayoutSnapPrefs(storage));

    act(() => {
      result.current.setShowGrid(true);
    });

    expect(result.current.prefs.showGrid).toBe(true);
    expect(readSnapPrefs(storage)).toEqual({
      status: "ok",
      prefs: { ...DEFAULT_LAYOUT_SNAP_PREFS, showGrid: true },
    });
    expect(operations.at(-1)?.type).toBe("setItem");
  });

  it("storage イベントで別タブの変更を再読取する", () => {
    const { storage } = createRecordingStorage();
    const { result } = renderHook(() => useLayoutSnapPrefs(storage));

    storage.setItem(
      LAYOUT_SNAP_STORAGE_KEY,
      encodeLayoutSnapPrefs({ enabled: false, showGrid: true, gridStep: 20 }),
    );

    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: LAYOUT_SNAP_STORAGE_KEY,
          newValue: storage.getItem(LAYOUT_SNAP_STORAGE_KEY),
        }),
      );
    });

    expect(result.current.prefs).toEqual({
      enabled: false,
      showGrid: true,
      gridStep: 20,
    });
  });

  it("全消去のイベントで読み直す", () => {
    const { storage } = createRecordingStorage();
    const { result } = renderHook(() => useLayoutSnapPrefs(storage));
    const changed = { enabled: false, showGrid: true, gridStep: 20 };
    storage.setItem(LAYOUT_SNAP_STORAGE_KEY, encodeLayoutSnapPrefs(changed));

    emitStorageEvent(null);

    expect(result.current.prefs).toEqual(changed);
  });

  it("ほかのキーのイベントでは読み直さない", () => {
    const { storage } = createRecordingStorage();
    const { result } = renderHook(() => useLayoutSnapPrefs(storage));
    storage.setItem(
      LAYOUT_SNAP_STORAGE_KEY,
      encodeLayoutSnapPrefs({ enabled: false, showGrid: true, gridStep: 20 }),
    );

    emitStorageEvent("other");

    expect(result.current.prefs).toEqual(DEFAULT_LAYOUT_SNAP_PREFS);
  });

  it("保存値が壊れた後のイベントでは、画面の値を保つ", () => {
    const stored = { enabled: false, showGrid: true, gridStep: 16 };
    const { storage } = createStoredPrefs(stored);
    const { result } = renderHook(() => useLayoutSnapPrefs(storage));
    storage.setItem(LAYOUT_SNAP_STORAGE_KEY, "{broken");

    emitStorageEvent(LAYOUT_SNAP_STORAGE_KEY);

    expect(result.current.prefs).toEqual(stored);
  });

  it("渡すストレージを替えると、その値になる", () => {
    const { storage: first } = createRecordingStorage();
    const stored = { enabled: false, showGrid: true, gridStep: 16 };
    const { storage: second } = createStoredPrefs(stored);
    const { result, rerender } = renderHook(
      ({ storage }) => useLayoutSnapPrefs(storage),
      { initialProps: { storage: first } },
    );
    expect(result.current.prefs).toEqual(DEFAULT_LAYOUT_SNAP_PREFS);

    rerender({ storage: second });

    expect(result.current.prefs).toEqual(stored);
  });

  it("再描画ではストレージを読まない", () => {
    const { storage } = createRecordingStorage();
    const { rerender } = renderHook(() => useLayoutSnapPrefs(storage));
    const getItem = jest.spyOn(storage, "getItem");

    rerender();

    expect(getItem).not.toHaveBeenCalled();
  });

  it("破損時はメモリ上は既定値で開始する", () => {
    const { storage } = createRecordingStorage({
      initial: { [LAYOUT_SNAP_STORAGE_KEY]: "{broken" },
    });
    const { result } = renderHook(() => useLayoutSnapPrefs(storage));

    expect(result.current.prefs).toEqual(DEFAULT_LAYOUT_SNAP_PREFS);
  });

  it("localStorage が使えないときも、変えた値が画面に残る", () => {
    const getter = jest
      .spyOn(window, "localStorage", "get")
      .mockImplementation(() => {
        throw new DOMException("blocked", "SecurityError");
      });

    try {
      const { result } = renderHook(() => useLayoutSnapPrefs());

      act(() => {
        result.current.setShowGrid(true);
      });

      expect(result.current.prefs.showGrid).toBe(true);
    } finally {
      // 代替はモジュールに残るので、getter を戻す前に消す
      resolveLocalPrefsStorage().removeItem(LAYOUT_SNAP_STORAGE_KEY);
      getter.mockRestore();
    }
  });
});