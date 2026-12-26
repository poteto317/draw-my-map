import {
  MAP_DOCUMENT_OPTIONAL_KEYS,
  type MapDocumentOptionalFields,
  type MapDocumentOptionalFieldValues,
} from "@/domain/persistence/mapDocumentOptionalFields";
import type { MapDocumentV3 } from "@/types/mapDocument";
import type { NodeMapState } from "@/types/nodeMapState";

// MapDocumentV3 から履歴・UI 用の NodeMapState へ（version は落とす）
export function nodeMapStateFromDocument(document: MapDocumentV3): NodeMapState {
  const presentKeys = MAP_DOCUMENT_OPTIONAL_KEYS.filter((key) => document[key] !== undefined);
  return {
    layoutMode: document.layoutMode,
    nodes: document.nodes,
    ...Object.fromEntries(presentKeys.map((key) => [key, document[key]])),
  };
}

function mapDocumentLayoutOptions(
  state: MapDocumentOptionalFields,
): Omit<MapDocumentOptionalFieldValues, "tour" | "learn"> {
  return {
    treeDirection: state.treeDirection,
    layoutSpacing: state.layoutSpacing,
    layoutStyle: state.layoutStyle,
    branchLayouts: state.branchLayouts,
    relations: state.relations,
    groups: state.groups,
  };
}

export function mapDocumentOptionsFromState(state: MapDocumentOptionalFields): MapDocumentOptionalFieldValues {
  return {
    ...mapDocumentLayoutOptions(state),
    tour: state.tour,
    learn: state.learn,
  };
}

/** §3.2: 別名保存・新規作成・テンプレ新規・枝切り出し先では tour / learn を含めない */
export function mapDocumentOptionsForNewMap(
  state: MapDocumentOptionalFields,
): Omit<MapDocumentOptionalFields, "tour" | "learn"> {
  return mapDocumentLayoutOptions(state);
}

export function omitTourFromMapDocument(document: MapDocumentV3): MapDocumentV3 {
  const rest = { ...document };
  delete rest.tour;
  return rest;
}

export function omitLearnFromMapDocument(document: MapDocumentV3): MapDocumentV3 {
  const rest = { ...document };
  delete rest.learn;
  return rest;
}