import type { MapViewSnapshot } from "@/types/mapViewSnapshot";

export const MAP_TOUR_VERSION = 1 as const;
export const MAP_TOUR_TITLE_MAX_CODEPOINTS = 80;
export const MAP_TOUR_CAPTION_MAX_CODEPOINTS = 500;
export const MAP_TOUR_STEP_MAX = 50;

export type MapTourStep = {
  id: string;
  snapshot: MapViewSnapshot;
  caption?: string;
};

export type MapTour = {
  version: typeof MAP_TOUR_VERSION;
  title: string;
  steps: readonly MapTourStep[];
};
