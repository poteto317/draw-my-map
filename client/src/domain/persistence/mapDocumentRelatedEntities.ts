import { normalizeGroups, normalizeRelations } from "@/domain/map/relationGroupModel";
import { normalizeBranchLayouts, type BranchLayout } from "@/types/branchLayout";
import type { MapGroup } from "@/types/mapGroup";
import type { MapRelation } from "@/types/mapRelation";

type MapDocumentRelatedEntities = {
  relations: readonly MapRelation[] | undefined;
  groups: readonly MapGroup[] | undefined;
  branchLayouts: readonly BranchLayout[] | undefined;
};

export function normalizeMapDocumentRelatedEntities(
  raw: { relations?: unknown; groups?: unknown; branchLayouts?: unknown },
  nodeIdSet: ReadonlySet<number>,
): MapDocumentRelatedEntities {
  const relations = normalizeRelations(raw.relations, nodeIdSet);
  // ノード・relation・group は ID の空間を共有するので、残った relation の ID を group に使わせない
  const reservedEntityIds = new Set(nodeIdSet);
  for (const relation of relations ?? []) reservedEntityIds.add(relation.id);
  return {
    relations,
    groups: normalizeGroups(raw.groups, nodeIdSet, reservedEntityIds),
    branchLayouts: normalizeBranchLayouts(raw.branchLayouts, nodeIdSet),
  };
}
