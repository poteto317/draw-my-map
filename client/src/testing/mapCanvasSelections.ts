import type { MapCanvasSelection } from "@/types/mapCanvasSelection";

export function relationSelection(id: number): MapCanvasSelection {
  return { type: "relation", id };
}

export function groupSelection(id: number): MapCanvasSelection {
  return { type: "group", id };
}
