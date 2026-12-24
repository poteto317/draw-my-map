import { isPlainRecord } from "@/domain/shared/unknownRecord";
import { normalizeDockLayout } from "@/domain/dock/defaultDockLayout";
import {
  clampWheelZoomSensitivity,
  createDefaultUiPrefs,
  DEFAULT_WHEEL_ZOOM_SENSITIVITY,
  resolveShowMinimap,
  type UiPrefsV1,
} from "./uiPrefsModel";

export type DecodeUiPrefsResult = {
  readonly prefs: UiPrefsV1;
  readonly repaired: boolean;
  readonly document: Record<string, unknown>;
};

function cloneOwnKeys(source: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(source)) {
    copy[key] = source[key];
  }
  return copy;
}

function prefsFromDocument(document: Record<string, unknown>): UiPrefsV1 {
  const sensitivity = clampWheelZoomSensitivity(
    typeof document.wheelZoomSensitivity === "number"
      ? document.wheelZoomSensitivity
      : DEFAULT_WHEEL_ZOOM_SENSITIVITY,
  );
  return {
    version: 1,
    wheelZoomSensitivity: sensitivity,
    dockLayout: normalizeDockLayout(document.dockLayout),
    showMinimap: resolveShowMinimap(document.showMinimap),
  };
}

/** fallback は、raw が無い・壊れているときだけ使う。読めた文書の欠けた項目は既定値で補う */
export function decodeUiPrefs(
  raw: string | null,
  fallback: UiPrefsV1 = createDefaultUiPrefs(),
): DecodeUiPrefsResult {
  if (raw === null) {
    const document = { ...fallback };
    return { prefs: prefsFromDocument(document), repaired: false, document };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const document = { ...fallback };
    return { prefs: prefsFromDocument(document), repaired: true, document };
  }
  if (!isPlainRecord(parsed)) {
    const document = { ...fallback };
    return { prefs: prefsFromDocument(document), repaired: true, document };
  }

  const document = cloneOwnKeys(parsed);
  let repaired = false;
  if (document.version !== 1) {
    document.version = 1;
    repaired = true;
  }
  const rawSensitivity = document.wheelZoomSensitivity;
  if (typeof rawSensitivity !== "number" || !Number.isFinite(rawSensitivity)) {
    document.wheelZoomSensitivity = DEFAULT_WHEEL_ZOOM_SENSITIVITY;
    repaired = true;
  } else {
    const clamped = clampWheelZoomSensitivity(rawSensitivity);
    if (clamped !== rawSensitivity) {
      document.wheelZoomSensitivity = clamped;
      repaired = true;
    }
  }

  const hadDockLayout = Object.prototype.hasOwnProperty.call(document, "dockLayout");
  const rawDockLayout = document.dockLayout;
  const normalizedDock = normalizeDockLayout(rawDockLayout);
  document.dockLayout = {
    visibleSlotIds: [...normalizedDock.visibleSlotIds],
  };
  if (hadDockLayout && JSON.stringify(rawDockLayout) !== JSON.stringify(document.dockLayout)) {
    repaired = true;
  }

  const rawShowMinimap = document.showMinimap;
  if (typeof rawShowMinimap !== "boolean") {
    document.showMinimap = createDefaultUiPrefs().showMinimap;
    repaired = true;
  }

  return {
    prefs: prefsFromDocument(document),
    repaired,
    document,
  };
}

export function encodeUiPrefs(document: Record<string, unknown>): string {
  const prefs = prefsFromDocument(document);
  // prefs.dockLayout は prefsFromDocument 経由で常に normalize 済み（空配列は既定へ）
  return JSON.stringify({
    ...document,
    version: prefs.version,
    wheelZoomSensitivity: prefs.wheelZoomSensitivity,
    dockLayout: {
      visibleSlotIds: [...prefs.dockLayout.visibleSlotIds],
    },
    showMinimap: prefs.showMinimap,
  });
}
