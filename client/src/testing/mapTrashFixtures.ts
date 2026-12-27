// テスト専用。本体のコードから import しない。
import type { MapIndexEntry, MapIndexV1 } from "@/domain/mapLibrary/mapIndex";
import type { MapTrashEntry } from "@/domain/mapLibrary/mapTrash";

export const NOW = new Date("2026-11-15T00:00:00.000Z");
export const EMPTY_V3 = '{"version":3,"layoutMode":"manual","nodes":[]}';

export function entry(id: string, name: string, updatedAt = "2026-10-01T00:00:00.000Z"): MapIndexEntry {
  return {
    id,
    name,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt,
  };
}

export function trashEntry(overrides: Partial<MapTrashEntry> & { id: string }): MapTrashEntry {
  return {
    id: overrides.id,
    originalMapId: overrides.originalMapId ?? overrides.id,
    name: overrides.name ?? `ゴミ箱 ${overrides.id}`,
    createdAt: overrides.createdAt ?? "2026-09-01T00:00:00.000Z",
    updatedAt: overrides.updatedAt ?? "2026-10-01T00:00:00.000Z",
    deletedAt: overrides.deletedAt ?? "2026-11-10T00:00:00.000Z",
    expiresAt: overrides.expiresAt ?? "2026-12-10T00:00:00.000Z",
    hasBody: overrides.hasBody ?? true,
  };
}

export function singleMapIndex(): MapIndexV1 {
  return {
    version: 1,
    currentMapId: "only",
    maps: [entry("only", "唯一")],
    legacyCleanupPending: false,
  };
}

export function idSequence(ids: readonly string[]): () => string {
  let i = 0;
  return () => ids[i++] ?? `gen-${i}`;
}

export const TRASH_BOOKMARKS_RAW = JSON.stringify({ version: 1, bookmarks: [{
  name: "遠景",
  snapshot: {
    viewport: { offsetX: 10, offsetY: 20, scale: 1 },
    selectedNodeId: null, selectedNodeIds: [], collapsedNodeIds: [], focusRootId: null,
    resolutionMode: "auto", autoResolutionLevel: "all",
  },
}] });

export const trashBookmarkKey = (id: string) => `draw-my-map:view-bookmarks:${id}:2026-09-01T00:00:00.000Z`;
