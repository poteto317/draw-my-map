import type { MarqueeRect } from "@/components/map/pixi/marqueeSelectGesture";
import type { Graphics } from "pixi.js";

const MARQUEE_COLOR = 0x2563eb;
const MARQUEE_FILL_ALPHA = 0.15;
const MARQUEE_STROKE_ALPHA = 0.9;

export function isDrawableMarquee(rect: MarqueeRect | null): rect is MarqueeRect {
  return rect !== null && [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite);
}

export function drawMarquee(graphics: Graphics, { x, y, width, height }: MarqueeRect): void {
  graphics.rect(x, y, width, height)
    .fill({ color: MARQUEE_COLOR, alpha: MARQUEE_FILL_ALPHA })
    .stroke({ width: 1, color: MARQUEE_COLOR, alpha: MARQUEE_STROKE_ALPHA });
  graphics.eventMode = "none";
}
