"use client";

import { Minimap, type MinimapProps } from "@/components/map/Minimap";
import {
  useViewportFrame,
  type ViewportFrameStore,
} from "@/components/map/viewportFrameStore";

type ViewportFrameMinimapProps = Omit<MinimapProps, "viewport" | "screenSize"> & {
  viewportFrameStore: ViewportFrameStore;
};

// ストアのフレームを購読し、親（MapEditor）を再レンダーさせずに Minimap だけを更新する。
export function ViewportFrameMinimap({
  viewportFrameStore,
  ...minimapProps
}: ViewportFrameMinimapProps) {
  const frame = useViewportFrame(viewportFrameStore);
  if (frame === null) return null;
  return <Minimap {...minimapProps} viewport={frame.viewport} screenSize={frame.screen} />;
}
