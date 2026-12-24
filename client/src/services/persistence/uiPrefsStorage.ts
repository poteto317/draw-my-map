import { decodeUiPrefs, encodeUiPrefs, type UiPrefsV1 } from "@/domain/uiPrefs/uiPrefs";
import {
  isQuotaExceededError,
  type MapLibraryStorage,
} from "./mapLibraryStorage";

export const UI_PREFS_STORAGE_KEY = "draw-my-map.ui-prefs.v1";

export type UiPrefsReadResult = {
  readonly prefs: UiPrefsV1;
  readonly repaired: boolean;
};

export type UiPrefsWriteResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "quota" | "write-error" | "read-error" };

export type UiPrefsPatch = Partial<Omit<UiPrefsV1, "version">>;

/** 無い・壊れている・読めないときは fallback（省略時は既定値）を返す */
export function readUiPrefs(
  storage: MapLibraryStorage,
  fallback?: UiPrefsV1,
): UiPrefsReadResult {
  let raw: string | null = null;
  try {
    raw = storage.getItem(UI_PREFS_STORAGE_KEY);
  } catch {
    // 読めないときは、無いときと同じに扱う
  }
  const { prefs, repaired } = decodeUiPrefs(raw, fallback);
  return { prefs, repaired };
}

export function writeUiPrefs(
  storage: MapLibraryStorage,
  document: Record<string, unknown>,
): UiPrefsWriteResult {
  try {
    storage.setItem(UI_PREFS_STORAGE_KEY, encodeUiPrefs(document));
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: isQuotaExceededError(error) ? "quota" : "write-error",
    };
  }
}

/** 書く直前に最新を読み、patch の項目だけを差し替えて書く。読み取りの例外では書かない */
export function updateUiPrefs(
  storage: MapLibraryStorage,
  patch: UiPrefsPatch,
  fallback: UiPrefsV1,
): UiPrefsWriteResult {
  let raw: string | null;
  try {
    raw = storage.getItem(UI_PREFS_STORAGE_KEY);
  } catch {
    // 中身が分からないまま上書きしない（L-669）
    return { ok: false, reason: "read-error" };
  }
  return writeUiPrefs(storage, { ...decodeUiPrefs(raw, fallback).document, ...patch });
}
