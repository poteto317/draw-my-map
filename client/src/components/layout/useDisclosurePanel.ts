"use client";

import { useCallback, useEffect, useId, useState } from "react";

type UseDisclosurePanelInput = {
  // パネルの対象（選択など）があるか
  available: boolean;
  // 対象とは別の理由で使えないか。available と 1 つの値にまとめると、対象が無いまま開いた後に使えなくなっても
  // 値が変わらず、使えるように戻ったときにパネルが勝手に開く
  blocked?: boolean;
};

type UseDisclosurePanelResult = {
  open: boolean;
  panelId: string;
  toggle: () => void;
  close: () => void;
};

// ドックのボタンで開閉するパネルの状態
export function useDisclosurePanel({
  available,
  blocked = false,
}: UseDisclosurePanelInput): UseDisclosurePanelResult {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  // L-214: 選択消失や無効化で開状態を閉じる
  /* eslint-disable react-hooks/set-state-in-effect -- available・blocked の外部同期 */
  useEffect(() => {
    if (!available || blocked) setOpen(false);
  }, [available, blocked]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const toggle = useCallback(() => setOpen((current) => !current), []);
  const close = useCallback(() => setOpen(false), []);

  return { open, panelId, toggle, close };
}
