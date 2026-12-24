"use client";

import { useSyncExternalStore } from "react";
import type { ViewportFrame } from "@/components/map/useViewportFrameNotification";
import { createExternalStore } from "@/hooks/createExternalStore";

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
function isSameFrame(a: ViewportFrame | null, b: ViewportFrame | null): boolean {
  if (a === null || b === null) return a === b;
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
  return createExternalStore<ViewportFrame | null>(null, isSameFrame);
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
