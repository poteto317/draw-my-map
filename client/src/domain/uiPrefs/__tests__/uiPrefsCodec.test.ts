import { createDefaultDockLayout } from "@/domain/dock/defaultDockLayout";
import {
  createDefaultUiPrefs,
  DEFAULT_WHEEL_ZOOM_SENSITIVITY,
  MAX_WHEEL_ZOOM_SENSITIVITY,
  type UiPrefsV1,
} from "@/domain/uiPrefs/uiPrefsModel";
import { decodeUiPrefs, encodeUiPrefs } from "@/domain/uiPrefs/uiPrefsCodec";

describe("decodeUiPrefs", () => {
  it("nullのときは既定値を repaired: false で返す", () => {
    expect(decodeUiPrefs(null)).toEqual({
      prefs: createDefaultUiPrefs(),
      repaired: false,
      document: createDefaultUiPrefs(),
    });
  });

  it("正常なJSONを読み取れる", () => {
    const raw = JSON.stringify({
      version: 1,
      wheelZoomSensitivity: 0.004,
      showMinimap: true,
    });
    const dockLayout = createDefaultDockLayout();
    expect(decodeUiPrefs(raw)).toEqual({
      prefs: {
        version: 1,
        wheelZoomSensitivity: 0.004,
        dockLayout,
        showMinimap: true,
      },
      repaired: false,
      document: {
        version: 1,
        wheelZoomSensitivity: 0.004,
        showMinimap: true,
        dockLayout,
      },
    });
  });

  it("showMinimap 欠落は true に補完し repaired: true", () => {
    const raw = JSON.stringify({
      version: 1,
      wheelZoomSensitivity: 0.004,
    });
    const result = decodeUiPrefs(raw);
    expect(result.repaired).toBe(true);
    expect(result.prefs.showMinimap).toBe(true);
    expect(result.document.showMinimap).toBe(true);
  });

  it("showMinimap: false は保持する", () => {
    const raw = JSON.stringify({
      version: 1,
      wheelZoomSensitivity: 0.004,
      showMinimap: false,
    });
    const result = decodeUiPrefs(raw);
    expect(result.repaired).toBe(false);
    expect(result.prefs.showMinimap).toBe(false);
    expect(result.document.showMinimap).toBe(false);
  });

  it('showMinimap が非 boolean（"no"）のときは true に補完し repaired: true', () => {
    const raw = JSON.stringify({
      version: 1,
      wheelZoomSensitivity: 0.004,
      showMinimap: "no",
    });
    const result = decodeUiPrefs(raw);
    expect(result.repaired).toBe(true);
    expect(result.prefs.showMinimap).toBe(true);
    expect(result.document.showMinimap).toBe(true);
  });

  it("showMinimap は encode / decode 往復で復元される", () => {
    const document = {
      version: 1,
      wheelZoomSensitivity: 0.004,
      showMinimap: false,
      dockLayout: createDefaultDockLayout(),
    };
    const encoded = encodeUiPrefs(document);
    const result = decodeUiPrefs(encoded);
    expect(result.prefs.showMinimap).toBe(false);
    expect(result.document.showMinimap).toBe(false);
    expect(result.repaired).toBe(false);
  });

  it("破損JSONは既定値へ repaired: true", () => {
    expect(decodeUiPrefs("{")).toEqual({
      prefs: createDefaultUiPrefs(),
      repaired: true,
      document: createDefaultUiPrefs(),
    });
  });

  it("未知のキーを保持する", () => {
    const dockLayout = createDefaultDockLayout();
    const raw = JSON.stringify({
      version: 1,
      wheelZoomSensitivity: 0.003,
      showMinimap: true,
      futureFlag: true,
    });
    const result = decodeUiPrefs(raw);
    expect(result.document).toEqual({
      version: 1,
      wheelZoomSensitivity: 0.003,
      showMinimap: true,
      futureFlag: true,
      dockLayout,
    });
    expect(encodeUiPrefs(result.document)).toBe(JSON.stringify({
      version: 1,
      wheelZoomSensitivity: 0.003,
      showMinimap: true,
      futureFlag: true,
      dockLayout,
    }));
  });

  it("不正な感度は修復する", () => {
    const raw = JSON.stringify({
      version: 1,
      wheelZoomSensitivity: "fast",
      futureFlag: 1,
    });
    const result = decodeUiPrefs(raw);
    expect(result.repaired).toBe(true);
    expect(result.prefs.wheelZoomSensitivity).toBe(DEFAULT_WHEEL_ZOOM_SENSITIVITY);
    expect(result.document.futureFlag).toBe(1);
  });

  it("範囲外の有限値は clamp して repaired: true", () => {
    const raw = JSON.stringify({
      version: 1,
      wheelZoomSensitivity: 0.02,
    });
    const result = decodeUiPrefs(raw);
    expect(result.repaired).toBe(true);
    expect(result.prefs.wheelZoomSensitivity).toBe(MAX_WHEEL_ZOOM_SENSITIVITY);
    expect(result.document.wheelZoomSensitivity).toBe(MAX_WHEEL_ZOOM_SENSITIVITY);
  });

  it("保存済み旧上限 0.006 は repaired せず値を維持する", () => {
    const raw = JSON.stringify({
      version: 1,
      wheelZoomSensitivity: 0.006,
      showMinimap: true,
    });
    const result = decodeUiPrefs(raw);
    expect(result.repaired).toBe(false);
    expect(result.prefs.wheelZoomSensitivity).toBe(0.006);
    expect(result.document.wheelZoomSensitivity).toBe(0.006);
  });

  it("新上限帯の感度 0.01 は repaired せず値を維持する", () => {
    const raw = JSON.stringify({
      version: 1,
      wheelZoomSensitivity: 0.01,
      showMinimap: true,
    });
    const result = decodeUiPrefs(raw);
    expect(result.repaired).toBe(false);
    expect(result.prefs.wheelZoomSensitivity).toBe(0.01);
    expect(result.document.wheelZoomSensitivity).toBe(0.01);
  });

  describe("fallback を渡したとき", () => {
    const fallback: UiPrefsV1 = {
      version: 1,
      wheelZoomSensitivity: 0.004,
      dockLayout: { visibleSlotIds: ["undoRedo", "collab"] },
      showMinimap: false,
    };

    it.each([
      ["null", null, false],
      ["壊れた JSON", "{", true],
      ["オブジェクトでない JSON", "[1]", true],
    ])("%s では fallback の値になる", (_label, raw, repaired) => {
      expect(decodeUiPrefs(raw, fallback)).toEqual({
        prefs: fallback,
        repaired,
        document: fallback,
      });
    });

    it("読めた文書では、欠けた項目にも fallback を使わない", () => {
      const raw = JSON.stringify({ version: 1 });
      expect(decodeUiPrefs(raw, fallback).prefs).toEqual(createDefaultUiPrefs());
    });
  });
});
