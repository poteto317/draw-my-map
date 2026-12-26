import { areMapLearnsEqual, normalizeLearn, projectLearn } from "@/domain/map/mapLearn";
import { areMapToursEqual, normalizeTour, projectTour } from "@/domain/map/mapTour";
import {
  areGroupsEqual,
  areRelationsEqual,
  projectGroups,
  projectRelations,
} from "@/domain/map/relationGroupModel";
import {
  areLayoutSpacingEqual,
  normalizeMapDocumentLayoutSpacing,
  projectMapDocumentLayoutSpacing,
} from "@/domain/persistence/mapDocumentLayoutSpacing";
import { normalizeMapDocumentRelatedEntities } from "@/domain/persistence/mapDocumentRelatedEntities";
import {
  normalizeMapDocumentTreeDirection,
  projectMapDocumentTreeDirection,
} from "@/domain/persistence/mapDocumentTreeDirection";
import { areBranchLayoutsEqual, projectBranchLayouts } from "@/types/branchLayout";
import { areLayoutStylesEqual, normalizeLayoutStyle, projectLayoutStyle } from "@/types/layoutStyle";
import type { MapDocumentResult } from "@/types/mapDocument";
import type { Node } from "@/types/node";
import type { NodeMapState } from "@/types/nodeMapState";

export type MapDocumentOptionalFields = Omit<NodeMapState, "layoutMode" | "nodes">;

/** 値が無い項目も undefined で必ず書かせ、項目の書き忘れを型の誤りにする */
export type MapDocumentOptionalFieldValues = {
  [K in keyof Required<MapDocumentOptionalFields>]: MapDocumentOptionalFields[K];
};

// 並べた順が MAP_DOCUMENT_OPTIONAL_KEYS の順（Yjs へ書く順）になる
const equalityByField: Record<
  keyof MapDocumentOptionalFields,
  (a: MapDocumentOptionalFields, b: MapDocumentOptionalFields) => boolean
> = {
  treeDirection: (a, b) => (a.treeDirection ?? "lr") === (b.treeDirection ?? "lr"),
  layoutSpacing: (a, b) => areLayoutSpacingEqual(a.layoutSpacing, b.layoutSpacing),
  layoutStyle: (a, b) => areLayoutStylesEqual(a.layoutStyle, b.layoutStyle),
  branchLayouts: (a, b) => areBranchLayoutsEqual(a.branchLayouts, b.branchLayouts),
  relations: (a, b) => areRelationsEqual(a.relations, b.relations),
  groups: (a, b) => areGroupsEqual(a.groups, b.groups),
  tour: (a, b) => areMapToursEqual(a.tour, b.tour),
  learn: (a, b) => areMapLearnsEqual(a.learn, b.learn),
};

export const MAP_DOCUMENT_OPTIONAL_KEYS = Object.keys(equalityByField) as readonly (keyof MapDocumentOptionalFields)[];

const equalities = Object.values(equalityByField);

/** 無い項目は、既定値・空の配列と等しいとみなす */
export function areMapDocumentOptionalFieldsEqual(
  a: MapDocumentOptionalFields,
  b: MapDocumentOptionalFields,
): boolean {
  return equalities.every((equal) => equal(a, b));
}

/** version 3 の規則で正規化する。nodes は検証済みのもの */
export function normalizeMapDocumentOptionalFields(
  raw: { readonly [K in keyof MapDocumentOptionalFields]?: unknown },
  nodes: readonly Node[],
): MapDocumentResult<MapDocumentOptionalFieldValues> {
  const treeDirection = normalizeMapDocumentTreeDirection(raw.treeDirection, 3);
  if (!treeDirection.ok) return treeDirection;
  const layoutSpacing = normalizeMapDocumentLayoutSpacing(raw.layoutSpacing, 3);
  if (!layoutSpacing.ok) return layoutSpacing;

  const nodeIdSet = new Set(nodes.map((node) => node.id));
  return {
    ok: true,
    value: {
      treeDirection: treeDirection.value,
      layoutSpacing: layoutSpacing.value,
      layoutStyle: normalizeLayoutStyle(raw.layoutStyle),
      ...normalizeMapDocumentRelatedEntities(raw, nodeIdSet),
      tour: normalizeTour(raw.tour, nodeIdSet, nodes),
      learn: normalizeLearn(raw.learn),
    },
  };
}

/** 既定値と同じ項目と空の項目は、キーごと省く。並べた順が JSON のキーの順になる */
export function projectMapDocumentOptionalFields(
  fields: MapDocumentOptionalFields,
): MapDocumentOptionalFields {
  return {
    ...projectMapDocumentTreeDirection(fields.treeDirection),
    ...projectMapDocumentLayoutSpacing(fields.layoutSpacing),
    ...projectLayoutStyle(fields.layoutStyle),
    ...projectBranchLayouts(fields.branchLayouts),
    ...projectRelations(fields.relations),
    ...projectGroups(fields.groups),
    ...projectTour(fields.tour),
    ...projectLearn(fields.learn),
  };
}
