"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import {
  normalizeDockLayout,
  type DockLayoutPrefs,
} from "@/domain/dock/defaultDockLayout";
import {
  clampWheelZoomSensitivity,
  resolveShowMinimap,
  type UiPrefsV1,
} from "@/domain/uiPrefs/uiPrefs";
import {
  readUiPrefs,
  writeUiPrefs,
  type UiPrefsWriteResult,
} from "@/services/persistence/uiPrefsStorage";
import type { MapLibraryStorage } from "@/services/persistence/mapLibraryStorage";

function resolveUiPrefsStorage(): MapLibraryStorage {
  try {
    return window.localStorage;
  } catch {
    const memory = new Map<string, string>();
    return {
      get length() {
        return memory.size;
      },
      key(index: number) {
        return [...memory.keys()][index] ?? null;
      },
      getItem(key: string) {
        return memory.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        memory.set(key, value);
      },
      removeItem(key: string) {
        memory.delete(key);
      },
    };
  }
}

export type SetDockLayoutResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

type UseUiPrefsResult = {
  readonly prefs: UiPrefsV1;
  readonly setWheelZoomSensitivity: (value: number) => void;
  readonly setDockLayout: (layout: DockLayoutPrefs) => SetDockLayoutResult;
  readonly setShowMinimap: (value: boolean) => void;
};

type UiPrefsFields = {
  readonly wheelZoomSensitivity: number;
  readonly dockLayout: DockLayoutPrefs;
  readonly showMinimap: boolean;
};

function writeResultToDockResult(result: UiPrefsWriteResult): SetDockLayoutResult {
  if (result.ok) return { ok: true };
  return {
    ok: false,
    message: "Dock の設定を保存できませんでした。",
  };
}

/** document から兄弟フィールドを読み、欠けた値は prefs fallback で補う（L-669） */
function readUiPrefsFieldsFromDocument(
  document: Record<string, unknown>,
  fallback: UiPrefsV1,
): UiPrefsFields {
  return {
    wheelZoomSensitivity: clampWheelZoomSensitivity(
      typeof document.wheelZoomSensitivity === "number"
        ? document.wheelZoomSensitivity
        : fallback.wheelZoomSensitivity,
    ),
    dockLayout: normalizeDockLayout(document.dockLayout),
    showMinimap: resolveShowMinimap(document.showMinimap, fallback.showMinimap),
  };
}

/**
 * prefs / document の組み立てとストレージ反映を一箇所に寄せる。
 * 感度・showMinimap 更新は書き込み失敗でもメモリ上 prefs を進める（既存契約／即時反映）。
 * dockLayout 更新は成功時のみ state を進める。
 */
function buildUiPrefsDocument(input: {
  readonly documentRef: MutableRefObject<Record<string, unknown>>;
  readonly wheelZoomSensitivity: number;
  readonly dockLayout: DockLayoutPrefs;
  readonly showMinimap: boolean;
}): { readonly nextPrefs: UiPrefsV1; readonly nextDocument: Record<string, unknown> } {
  const nextPrefs: UiPrefsV1 = {
    version: 1,
    wheelZoomSensitivity: input.wheelZoomSensitivity,
    dockLayout: input.dockLayout,
    showMinimap: input.showMinimap,
  };
  const nextDocument: Record<string, unknown> = {
    ...input.documentRef.current,
    version: 1,
    wheelZoomSensitivity: input.wheelZoomSensitivity,
    dockLayout: {
      visibleSlotIds: [...input.dockLayout.visibleSlotIds],
    },
    showMinimap: input.showMinimap,
  };
  return { nextPrefs, nextDocument };
}

function commitOptimisticUiPrefs(input: {
  readonly documentRef: MutableRefObject<Record<string, unknown>>;
  readonly storage: MapLibraryStorage;
  readonly setPrefs: (prefs: UiPrefsV1) => void;
  readonly wheelZoomSensitivity: number;
  readonly dockLayout: DockLayoutPrefs;
  readonly showMinimap: boolean;
}): void {
  const { nextPrefs, nextDocument } = buildUiPrefsDocument(input);
  // 感度・ミニマップは書き込み成否に関わらず UI へ即反映する
  input.documentRef.current = nextDocument;
  input.setPrefs(nextPrefs);
  writeUiPrefs(input.storage, nextDocument);
}

function commitDockLayout(input: {
  readonly documentRef: MutableRefObject<Record<string, unknown>>;
  readonly storage: MapLibraryStorage;
  readonly setPrefs: (prefs: UiPrefsV1) => void;
  readonly wheelZoomSensitivity: number;
  readonly dockLayout: DockLayoutPrefs;
  readonly showMinimap: boolean;
}): UiPrefsWriteResult {
  const { nextPrefs, nextDocument } = buildUiPrefsDocument(input);
  const result = writeUiPrefs(input.storage, nextDocument);
  if (!result.ok) return result;
  input.documentRef.current = nextDocument;
  input.setPrefs(nextPrefs);
  return result;
}

export function useUiPrefs(
  storage: MapLibraryStorage = resolveUiPrefsStorage(),
): UseUiPrefsResult {
  const initial = readUiPrefs(storage);
  const [prefs, setPrefs] = useState<UiPrefsV1>(initial.prefs);
  const documentRef = useRef(initial.document);
  /** document 欠落時の prefs フォールバック。setter deps を [storage] に保つ */
  const prefsRef = useRef(prefs);
  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  const setWheelZoomSensitivity = useCallback((value: number) => {
    const fields = readUiPrefsFieldsFromDocument(
      documentRef.current,
      prefsRef.current,
    );
    commitOptimisticUiPrefs({
      documentRef,
      storage,
      setPrefs,
      ...fields,
      wheelZoomSensitivity: clampWheelZoomSensitivity(value),
    });
  }, [storage]);

  const setShowMinimap = useCallback((value: boolean) => {
    const fields = readUiPrefsFieldsFromDocument(
      documentRef.current,
      prefsRef.current,
    );
    commitOptimisticUiPrefs({
      documentRef,
      storage,
      setPrefs,
      ...fields,
      showMinimap: value,
    });
  }, [storage]);

  const setDockLayout = useCallback((layout: DockLayoutPrefs): SetDockLayoutResult => {
    const fields = readUiPrefsFieldsFromDocument(
      documentRef.current,
      prefsRef.current,
    );
    return writeResultToDockResult(
      commitDockLayout({
        documentRef,
        storage,
        setPrefs,
        ...fields,
        dockLayout: normalizeDockLayout(layout),
      }),
    );
  }, [storage]);

  return { prefs, setWheelZoomSensitivity, setDockLayout, setShowMinimap };
}
