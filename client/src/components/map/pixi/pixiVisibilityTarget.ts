import type { MapVisibilityTarget } from "@/components/map/pixi/mapVisibilityAnimator";
import type { Container, Graphics } from "pixi.js";

export function createNodeVisibilityTarget(
  key: string,
  container: Container,
): MapVisibilityTarget {
  return {
    key,
    setOpacity: (value) => {
      if (container.destroyed) return;
      container.alpha = value;
    },
    setInteractive: (enabled) => {
      if (container.destroyed) return;
      container.eventMode = enabled ? "static" : "none";
      container.cursor = enabled ? "pointer" : "default";
    },
    setRendered: (rendered) => {
      if (container.destroyed) return;
      container.visible = rendered;
    },
  };
}

export function createEdgeVisibilityTarget(
  key: string,
  edge: Graphics,
): MapVisibilityTarget {
  return {
    key,
    setOpacity: (value) => {
      if (edge.destroyed) return;
      edge.alpha = value;
    },
    setInteractive: () => {
      if (edge.destroyed) return;
      edge.eventMode = "none";
    },
    setRendered: (rendered) => {
      if (edge.destroyed) return;
      edge.visible = rendered;
    },
  };
}
