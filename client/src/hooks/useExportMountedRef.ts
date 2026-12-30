"use client";

import { useLayoutEffect, useRef } from "react";

/** マップごとに再マウントされるエディターの破棄と同時に、待機中の書き出しを無効にする。 */
export function useExportMountedRef() {
  const mountedRef = useRef(false);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  return mountedRef;
}
