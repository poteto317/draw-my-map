import { isSameMapView, resolveRestoredMapView } from "@/domain/nodes/mapViewSnapshot";
import { isMapViewSnapshot } from "@/domain/nodes/mapViewSnapshotShape";
import { createNodeCollapseIndex } from "@/domain/nodes/nodeCollapse";
import { codePointLength } from "@/domain/shared/codePointLength";
import { isRecord } from "@/domain/shared/unknownRecord";
import type { MapViewSnapshot } from "@/types/mapViewSnapshot";
import type { Node } from "@/types/node";
import {
  MAP_TOUR_VERSION,
  MAP_TOUR_TITLE_MAX_CODEPOINTS,
  MAP_TOUR_CAPTION_MAX_CODEPOINTS,
  MAP_TOUR_STEP_MAX,
  type MapTourStep,
  type MapTour,
} from "@/types/mapTour";

// 保存した値から、決まった項目だけを写した値を作る（余分な項目を保存しない）
function parseSnapshotShape(raw: unknown): MapViewSnapshot | null {
  if (!isMapViewSnapshot(raw)) return null;
  const { offsetX, offsetY, scale } = raw.viewport;
  return {
    viewport: { offsetX, offsetY, scale },
    selectedNodeId: raw.selectedNodeId,
    selectedNodeIds: raw.selectedNodeIds,
    focusRootId: raw.focusRootId,
    collapsedNodeIds: raw.collapsedNodeIds,
    resolutionMode: raw.resolutionMode,
    autoResolutionLevel: raw.autoResolutionLevel,
  };
}

function normalizeTourTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const title = raw.trim();
  if (title.length === 0 || codePointLength(title) > MAP_TOUR_TITLE_MAX_CODEPOINTS) return null;
  return title;
}

function normalizeTourCaption(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") return undefined;
  const caption = raw.trim();
  if (caption.length === 0 || codePointLength(caption) > MAP_TOUR_CAPTION_MAX_CODEPOINTS) return undefined;
  return caption;
}

function normalizeStepId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const id = raw.trim();
  return id.length > 0 ? id : null;
}

// 今のノードに合わせて正規化する。形の検証はしない（保存した値は、先に parseSnapshotShape を通す）
export function normalizeTourSnapshot(
  snapshot: MapViewSnapshot,
  nodes: readonly Node[],
  nodeIdSet: ReadonlySet<number>,
): MapViewSnapshot | null {
  const index = createNodeCollapseIndex(nodes);
  const { normalized } = resolveRestoredMapView(snapshot, nodes, index);
  for (const id of normalized.selectedNodeIds) {
    if (!nodeIdSet.has(id)) return null;
  }
  if (normalized.selectedNodeId !== null && !nodeIdSet.has(normalized.selectedNodeId)) return null;
  for (const id of normalized.collapsedNodeIds) {
    if (!nodeIdSet.has(id)) return null;
  }
  if (normalized.focusRootId !== null && !nodeIdSet.has(normalized.focusRootId)) return null;
  return normalized;
}

function parseTourStep(
  raw: unknown,
  nodes: readonly Node[],
  nodeIdSet: ReadonlySet<number>,
): MapTourStep | null {
  if (!isRecord(raw)) return null;
  const id = normalizeStepId(raw.id);
  if (id === null) return null;
  const shape = parseSnapshotShape(raw.snapshot);
  if (shape === null) return null;
  const snapshot = normalizeTourSnapshot(shape, nodes, nodeIdSet);
  if (snapshot === null) return null;
  const caption = normalizeTourCaption(raw.caption);
  return caption === undefined ? { id, snapshot } : { id, snapshot, caption };
}

export function normalizeTour(
  raw: unknown,
  nodeIdSet: ReadonlySet<number>,
  nodes: readonly Node[],
): MapTour | undefined {
  if (!isRecord(raw)) return undefined;
  if (raw.version !== MAP_TOUR_VERSION) return undefined;
  const title = normalizeTourTitle(raw.title);
  if (title === null) return undefined;
  if (!Array.isArray(raw.steps)) return undefined;

  const steps: MapTourStep[] = [];
  const seenIds = new Set<string>();
  for (const entry of raw.steps) {
    if (steps.length >= MAP_TOUR_STEP_MAX) break;
    const step = parseTourStep(entry, nodes, nodeIdSet);
    if (step === null) continue;
    if (seenIds.has(step.id)) continue;
    seenIds.add(step.id);
    steps.push(step);
  }
  if (steps.length === 0) return undefined;
  return { version: MAP_TOUR_VERSION, title, steps };
}

export function projectTour(
  tour: MapTour | undefined,
): { tour?: MapTour } {
  if (tour === undefined || tour.steps.length === 0) return {};
  return { tour };
}

function stepFieldsEqual(left: MapTourStep, right: MapTourStep): boolean {
  return (
    left.id === right.id
    && (left.caption ?? "") === (right.caption ?? "")
    && isSameMapView(left.snapshot, right.snapshot)
  );
}

export function areMapToursEqual(
  a: MapTour | undefined,
  b: MapTour | undefined,
): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  if (a.version !== b.version || a.title !== b.title || a.steps.length !== b.steps.length) return false;
  return a.steps.every((step, index) => stepFieldsEqual(step, b.steps[index]!));
}