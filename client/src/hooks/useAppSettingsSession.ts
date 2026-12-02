"use client";

import {
  useCallback,
  useRef,
  useState,
  type RefObject,
} from "react";

export type UseAppSettingsSessionResult = {
  readonly open: boolean;
  readonly settingsButtonRef: RefObject<HTMLButtonElement | null>;
  readonly openSettings: () => void;
  readonly closeSettings: () => void;
};

/**
 * 設定ダイアログの開閉だけを担う。
 * prefs の読み書き・Dock 遷移・ダイアログ本体の描画は持たない。
 */
export function useAppSettingsSession(): UseAppSettingsSessionResult {
  const [open, setOpen] = useState(false);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);

  const openSettings = useCallback(() => {
    setOpen(true);
  }, []);

  const closeSettings = useCallback(() => {
    setOpen(false);
  }, []);

  return {
    open,
    settingsButtonRef,
    openSettings,
    closeSettings,
  };
}
