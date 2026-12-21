"use client";

import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import type { Application } from "pixi.js";
import type { ScreenSize } from "@/domain/map/mapViewport";
import {
  resetFederatedPointerTypeForHitTest,
  setFederatedPointerTypeForHitTest,
} from "@/services/pixi/federatedPointerTypeScope";
import { preloadPixi } from "@/services/pixi/preloadPixi";
import type { PixiRuntime } from "@/services/pixi/pixiTypes";

export type { PixiRuntime } from "@/services/pixi/pixiTypes";

export function usePixiApplication(
  containerRef: RefObject<HTMLDivElement | null>,
  onScreenResize?: (screen: ScreenSize) => void,
): PixiRuntime | null {
  const [runtime, setRuntime] = useState<PixiRuntime | null>(null);

  // レンダー中ではなく layout で先に読む（init の useEffect より前のフェーズ）。
  useLayoutEffect(() => {
    void preloadPixi().catch(() => undefined);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let initialized = false;
    let destroyed = false;
    let app: Application | null = null;
    let canvasPointerTypeListener: ((event: PointerEvent) => void) | null = null;
    let attachedCanvas: HTMLCanvasElement | null = null;
    const notifyScreenResize = (width: number, height: number) => onScreenResize?.({ width, height });
    const destroy = () => {
      if (app && !destroyed) {
        destroyed = true;
        app.destroy(true, { children: true, context: true });
      }
    };

    void (async () => {
      let pixi: Awaited<ReturnType<typeof preloadPixi>>;
      try {
        pixi = await preloadPixi();
      } catch {
        return;
      }
      if (cancelled) return;

      const createdApp = new pixi.Application();
      app = createdApp;
      await createdApp.init({
        backgroundAlpha: 0,
        resizeTo: container,
        antialias: true,
        resolution: window.devicePixelRatio || 1,
        autoDensity: true,
      });
      initialized = true;

      if (cancelled) {
        destroy();
        return;
      }

      createdApp.canvas.style.position = "absolute";
      createdApp.canvas.style.inset = "0px";
      createdApp.canvas.style.touchAction = "none";
      canvasPointerTypeListener = (event: PointerEvent) => {
        setFederatedPointerTypeForHitTest(event.pointerType);
      };
      attachedCanvas = createdApp.canvas;
      attachedCanvas.addEventListener("pointerdown", canvasPointerTypeListener, { capture: true });
      attachedCanvas.addEventListener("pointerup", canvasPointerTypeListener, { capture: true });
      attachedCanvas.addEventListener("pointercancel", canvasPointerTypeListener, { capture: true });
      container.appendChild(attachedCanvas);
      if (onScreenResize) {
        createdApp.renderer.on("resize", notifyScreenResize);
        notifyScreenResize(createdApp.screen.width, createdApp.screen.height);
      }
      setRuntime({
        app: createdApp,
        constructors: {
          Graphics: pixi.Graphics,
          Text: pixi.Text,
          Container: pixi.Container,
          Sprite: pixi.Sprite,
          Texture: pixi.Texture,
        },
      });
    })();

    return () => {
      cancelled = true;
      resetFederatedPointerTypeForHitTest();
      if (initialized && app && !destroyed) {
        if (attachedCanvas && canvasPointerTypeListener) {
          attachedCanvas.removeEventListener("pointerdown", canvasPointerTypeListener, { capture: true });
          attachedCanvas.removeEventListener("pointerup", canvasPointerTypeListener, { capture: true });
          attachedCanvas.removeEventListener("pointercancel", canvasPointerTypeListener, { capture: true });
        }
        if (onScreenResize) app.renderer.off("resize", notifyScreenResize);
        destroy();
      }
    };
  }, [containerRef, onScreenResize]);

  return runtime;
}
