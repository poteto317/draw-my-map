import { useLayoutEffect } from "react";

type CollabEditLockProps = {
  locked: boolean;
  setEditLocked: (locked: boolean) => void;
};

/**
 * 共同編集の編集ロックを反映するだけの部品。
 * MapStage は切断で根が inert になると進行中のドラッグを layout effect で確定する。
 * その前にロックして取り消すため、親の effect ではなく、画面より前に置く兄弟の effect にする。
 */
export function CollabEditLock({ locked, setEditLocked }: CollabEditLockProps) {
  useLayoutEffect(() => {
    setEditLocked(locked);
  }, [locked, setEditLocked]);
  return null;
}
