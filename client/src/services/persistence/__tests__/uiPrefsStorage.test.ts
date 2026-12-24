import { createDefaultDockLayout } from "@/domain/dock/defaultDockLayout";
import { encodeUiPrefs } from "@/domain/uiPrefs/uiPrefs";
import { createDefaultUiPrefs, type UiPrefsV1 } from "@/domain/uiPrefs/uiPrefsModel";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";
import {
  readUiPrefs,
  UI_PREFS_STORAGE_KEY,
  updateUiPrefs,
  writeUiPrefs,
  type UiPrefsPatch,
} from "@/services/persistence/uiPrefsStorage";

describe("uiPrefsStorage", () => {
  it("ストレージキー定数が設計どおりである", () => {
    expect(UI_PREFS_STORAGE_KEY).toBe("draw-my-map.ui-prefs.v1");
  });

  it("未保存時は既定値を返す", () => {
    const { storage } = createRecordingStorage();
    expect(readUiPrefs(storage).prefs).toEqual(createDefaultUiPrefs());
  });

  it("保存と読み取りが往復できる", () => {
    const { storage, operations } = createRecordingStorage();
    const document = { version: 1, wheelZoomSensitivity: 0.004 };
    const dockLayout = createDefaultDockLayout();
    expect(writeUiPrefs(storage, document)).toEqual({ ok: true });
    expect(readUiPrefs(storage).prefs).toEqual({
      version: 1,
      wheelZoomSensitivity: 0.004,
      dockLayout,
      showMinimap: true,
    });
    expect(operations).toEqual([
      {
        type: "setItem",
        key: UI_PREFS_STORAGE_KEY,
        value: encodeUiPrefs(document),
      },
    ]);
  });

  it("書き込み失敗時は ok: false を返す", () => {
    const { storage } = createRecordingStorage({
      failSetItem: () => true,
    });
    expect(writeUiPrefs(storage, createDefaultUiPrefs())).toEqual({
      ok: false,
      reason: "quota",
    });
  });

  describe("updateUiPrefs", () => {
    const fallback: UiPrefsV1 = {
      version: 1,
      wheelZoomSensitivity: 0.004,
      dockLayout: { visibleSlotIds: ["undoRedo", "collab"] },
      showMinimap: false,
    };
    const latest = {
      version: 1,
      wheelZoomSensitivity: 0.006,
      dockLayout: { visibleSlotIds: ["voiceInput"] },
      showMinimap: false,
      futureFlag: "keep",
    };
    const patches: [string, UiPrefsPatch][] = [
      ["感度", { wheelZoomSensitivity: 0.005 }],
      ["Dock", { dockLayout: { visibleSlotIds: ["commandPalette"] } }],
      ["ミニマップ", { showMinimap: true }],
    ];

    function readSaved(entries: Record<string, string>): unknown {
      return JSON.parse(entries[UI_PREFS_STORAGE_KEY]);
    }

    it.each(patches)("%sだけを差し替え、残りの項目と未知のキーを残す", (_label, patch) => {
      const { storage, entries } = createRecordingStorage({
        initial: { [UI_PREFS_STORAGE_KEY]: JSON.stringify(latest) },
      });

      expect(updateUiPrefs(storage, patch, fallback)).toEqual({ ok: true });
      expect(readSaved(entries())).toEqual({ ...latest, ...patch });
    });

    it.each<[string, Record<string, string>]>([
      ["キーが無い", {}],
      ["JSON として壊れている", { [UI_PREFS_STORAGE_KEY]: "{" }],
      ["オブジェクトでない", { [UI_PREFS_STORAGE_KEY]: "[1]" }],
    ])("%sときは fallback を土台に書く", (_label, initial) => {
      const { storage, entries } = createRecordingStorage({ initial });

      expect(updateUiPrefs(storage, { wheelZoomSensitivity: 0.005 }, fallback))
        .toEqual({ ok: true });
      expect(readSaved(entries())).toEqual({ ...fallback, wheelZoomSensitivity: 0.005 });
    });

    it("読み取りの例外では書かずに read-error を返す", () => {
      const { storage, operations } = createRecordingStorage({ failGetItem: true });

      expect(updateUiPrefs(storage, { showMinimap: true }, fallback))
        .toEqual({ ok: false, reason: "read-error" });
      expect(operations).toEqual([]);
    });

    it("容量不足は quota を返す", () => {
      const { storage } = createRecordingStorage({ failSetItem: () => true });

      expect(updateUiPrefs(storage, { showMinimap: true }, fallback))
        .toEqual({ ok: false, reason: "quota" });
    });
  });
});