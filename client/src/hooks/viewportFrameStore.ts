"use client";

import { useSyncExternalStore } from "react";
import type { ViewportFrame } from "@/components/map/useViewportFrameNotification";

export type ViewportFrameStore = {
  getSnapshot: () => ViewportFrame | null;
  subscribe: (listener: () => void) => () => void;
  publish: (frame: ViewportFrame) => void;
  // MapStage が外れたときに古いフレームを捨てる。
  clear: () => void;
};

// useViewportFrameNotification のキーと同じ 5 つの値で同一性を判定する。
// NaN を含むフレームでも「同じ」と判定して通知し続けないよう、=== ではなく Object.is で比べる
// （Object.is(0, -0) は false だが、再通知が増えるだけで害はない）。
function isSameFrame(a: ViewportFrame, b: ViewportFrame): boolean {
  return (
    Object.is(a.viewport.offsetX, b.viewport.offsetX) &&
    Object.is(a.viewport.offsetY, b.viewport.offsetY) &&
    Object.is(a.viewport.scale, b.viewport.scale) &&
    Object.is(a.screen.width, b.screen.width) &&
    Object.is(a.screen.height, b.screen.height)
  );
}

// ビューポートのフレームを React の state 外で保持し、購読者だけを再レンダーさせる。
export function createViewportFrameStore(): ViewportFrameStore {
  let current: ViewportFrame | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    // 開始時点の写しに対して通知し、通知中の登録・解除をその回に反映しない。
    for (const listener of Array.from(listeners)) {
      try {
        listener();
      } catch (error) {
        // リスナーの例外で残りの通知を止めない。
        console.error(error);
      }
    }
  };

  return {
    getSnapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish: (frame) => {
      if (current !== null && isSameFrame(current, frame)) return;
      current = frame;
      notify();
    },
    clear: () => {
      if (current === null) return;
      current = null;
      notify();
    },
  };
}

export function useViewportFrame(store: ViewportFrameStore): ViewportFrame | null {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, () => null);
}

export function useHasViewportFrame(store: ViewportFrameStore): boolean {
  return useSyncExternalStore(
    store.subscribe,
    () => store.getSnapshot() !== null,
    () => false,
  );
}
