"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  normalizeDockLayout,
  type DockLayoutPrefs,
} from "@/domain/dock/defaultDockLayout";
import {
  clampWheelZoomSensitivity,
  type UiPrefsV1,
} from "@/domain/uiPrefs/uiPrefs";
import { resolveLocalPrefsStorage } from "@/services/persistence/localPrefsStorage";
import type { MapLibraryStorage } from "@/services/persistence/mapLibraryStorage";
import { subscribeStorageEvent } from "@/services/persistence/storageEventHub";
import {
  readUiPrefs,
  UI_PREFS_STORAGE_KEY,
  updateUiPrefs,
} from "@/services/persistence/uiPrefsStorage";

export type SetDockLayoutResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

type UseUiPrefsResult = {
  readonly prefs: UiPrefsV1;
  readonly setWheelZoomSensitivity: (value: number) => void;
  readonly setDockLayout: (layout: DockLayoutPrefs) => SetDockLayoutResult;
  readonly setShowMinimap: (value: boolean) => void;
};

export function useUiPrefs(
  storage: MapLibraryStorage = resolveLocalPrefsStorage(),
): UseUiPrefsResult {
  const [prefs, setPrefs] = useState<UiPrefsV1>(() => readUiPrefs(storage).prefs);
  const prefsRef = useRef(prefs);

  // 再描画の前に続けて変えても前の変更を失わないよう、ref も同時に進める
  const applyPrefs = useCallback((next: UiPrefsV1) => {
    prefsRef.current = next;
    setPrefs(next);
  }, []);

  useEffect(
    () => subscribeStorageEvent((event) => {
      // key が null なのは、別のタブが全消去したとき
      if (event.key !== null && event.key !== UI_PREFS_STORAGE_KEY) return;
      applyPrefs(readUiPrefs(storage, prefsRef.current).prefs);
    }),
    [storage, applyPrefs],
  );

  // 感度とミニマップは、保存に失敗しても画面に反映する
  const setWheelZoomSensitivity = useCallback((value: number) => {
    const wheelZoomSensitivity = clampWheelZoomSensitivity(value);
    applyPrefs({ ...prefsRef.current, wheelZoomSensitivity });
    updateUiPrefs(storage, { wheelZoomSensitivity }, prefsRef.current);
  }, [storage, applyPrefs]);

  const setShowMinimap = useCallback((showMinimap: boolean) => {
    applyPrefs({ ...prefsRef.current, showMinimap });
    updateUiPrefs(storage, { showMinimap }, prefsRef.current);
  }, [storage, applyPrefs]);

  // Dock は、保存に成功したときだけ画面に反映する
  const setDockLayout = useCallback((layout: DockLayoutPrefs): SetDockLayoutResult => {
    const dockLayout = normalizeDockLayout(layout);
    const result = updateUiPrefs(storage, { dockLayout }, prefsRef.current);
    if (!result.ok) {
      return { ok: false, message: "Dock の設定を保存できませんでした。" };
    }
    applyPrefs({ ...prefsRef.current, dockLayout });
    return { ok: true };
  }, [storage, applyPrefs]);

  return { prefs, setWheelZoomSensitivity, setDockLayout, setShowMinimap };
}
