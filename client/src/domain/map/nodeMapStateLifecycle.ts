import {
  type AllocateEntityIds,
  copyClosedRelationGroups,
  mergeRelationGroupSlices,
  remapClosedForNodeIdMap,
} from "@/domain/map/relationGroupLifecycle";
import { appendBranchLayouts, remapClosedBranchLayouts } from "@/domain/map/branchLayoutLifecycle";
import type { Node } from "@/types/node";
import type { NodeMapState } from "@/types/nodeMapState";

// ノードに付いて回る 3 つ。呼び出し側の展開で古い配列が残らないよう、返すときはキーを常に書く（空は undefined）
export type RelatedEntities = Pick<NodeMapState, "relations" | "groups" | "branchLayouts">;

// 写した枝に閉じた関連線・グループ・枝の配置を、新しい ID で target に足す。
// nodes は写した枝を足した後の全ノード。関連線・グループの採番で使用中とみなし、そのまま返す状態のノードにする（配置はしない）
export function appendCopiedSubtree(
  target: NodeMapState,
  source: RelatedEntities,
  nodes: Node[],
  nodeIdMapping: ReadonlyMap<number, number>,
  allocateIds: AllocateEntityIds,
): NodeMapState {
  const copied = copyClosedRelationGroups(
    source.relations,
    source.groups,
    nodeIdMapping,
    { nodes, relations: target.relations, groups: target.groups },
    allocateIds,
  );
  const merged = mergeRelationGroupSlices(target, copied);
  return {
    ...target,
    nodes,
    relations: merged.relations,
    groups: merged.groups,
    branchLayouts: appendBranchLayouts(
      target.branchLayouts,
      remapClosedBranchLayouts(source.branchLayouts, nodeIdMapping),
    ),
  };
}

// nodeIds の中だけで閉じたものを、ID を変えずに選ぶ
export function selectClosedEntities(
  state: RelatedEntities,
  nodeIds: Iterable<number>,
): RelatedEntities {
  const identityMap = new Map<number, number>();
  for (const id of nodeIds) identityMap.set(id, id);
  const closed = remapClosedForNodeIdMap(state.relations, state.groups, identityMap);
  return {
    relations: closed.relations,
    groups: closed.groups,
    branchLayouts: remapClosedBranchLayouts(state.branchLayouts, identityMap),
  };
}
