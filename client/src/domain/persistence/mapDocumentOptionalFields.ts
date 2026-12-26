import { normalizeLearn, projectLearn } from "@/domain/map/mapLearn";
import { normalizeTour, projectTour } from "@/domain/map/mapTour";
import { projectGroups, projectRelations } from "@/domain/map/relationGroupModel";
import {
  normalizeMapDocumentLayoutSpacing,
  projectMapDocumentLayoutSpacing,
} from "@/domain/persistence/mapDocumentLayoutSpacing";
import { normalizeMapDocumentRelatedEntities } from "@/domain/persistence/mapDocumentRelatedEntities";
import {
  normalizeMapDocumentTreeDirection,
  projectMapDocumentTreeDirection,
} from "@/domain/persistence/mapDocumentTreeDirection";
import { projectBranchLayouts } from "@/types/branchLayout";
import { normalizeLayoutStyle, projectLayoutStyle } from "@/types/layoutStyle";
import type { MapDocumentResult } from "@/types/mapDocument";
import type { Node } from "@/types/node";
import type { NodeMapState } from "@/types/nodeMapState";

export type MapDocumentOptionalFields = Pick<
  NodeMapState,
  "treeDirection" | "layoutSpacing" | "layoutStyle" | "branchLayouts" | "relations" | "groups" | "tour" | "learn"
>;

/** version 3 の規則で正規化する。nodes は検証済みのもの */
export function normalizeMapDocumentOptionalFields(
  raw: { readonly [K in keyof MapDocumentOptionalFields]?: unknown },
  nodes: readonly Node[],
): MapDocumentResult<MapDocumentOptionalFields> {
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
