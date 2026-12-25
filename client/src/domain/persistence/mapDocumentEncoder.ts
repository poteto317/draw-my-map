import {
  projectGroups,
  projectRelations,
} from "@/domain/map/relationGroupModel";
import { projectMapDocumentLayoutSpacing } from "@/domain/persistence/mapDocumentLayoutSpacing";
import { projectMapDocumentNode } from "@/domain/persistence/mapDocumentNodeProjection";
import { projectMapDocumentTreeDirection } from "@/domain/persistence/mapDocumentTreeDirection";
import { projectBranchLayouts, type BranchLayout } from "@/types/branchLayout";
import { projectLayoutStyle, type LayoutStyle } from "@/types/layoutStyle";
import type { MapDocument, MapDocumentV3 } from "@/types/mapDocument";
import type { MapGroup } from "@/types/mapGroup";
import type { MapRelation } from "@/types/mapRelation";
import { projectLearn } from "@/domain/map/mapLearn";
import { type MapLearnState } from "@/types/mapLearn";
import { projectTour } from "@/domain/map/mapTour";
import { type MapTour } from "@/types/mapTour";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";
import type { LayoutSpacing } from "@/types/layoutSpacing";
import type { TreeDirection } from "@/types/treeDirection";

function projectMapDocument(
  nodes: readonly Node[],
  layoutMode: NodeLayoutMode,
  treeDirection?: TreeDirection,
  layoutSpacing?: LayoutSpacing,
  layoutStyle?: LayoutStyle,
  branchLayouts?: readonly BranchLayout[],
  relations?: readonly MapRelation[],
  groups?: readonly MapGroup[],
  tour?: MapTour,
  learn?: MapLearnState,
): MapDocumentV3 {
  return {
    version: 3,
    layoutMode,
    nodes: nodes.map(projectMapDocumentNode),
    ...projectMapDocumentTreeDirection(treeDirection),
    ...projectMapDocumentLayoutSpacing(layoutSpacing),
    ...projectLayoutStyle(layoutStyle),
    ...projectBranchLayouts(branchLayouts),
    ...projectRelations(relations),
    ...projectGroups(groups),
    ...projectTour(tour),
    ...projectLearn(learn),
  };
}

type MapDocumentOptions = Pick<
  MapDocumentV3,
  "treeDirection" | "layoutSpacing" | "layoutStyle" | "branchLayouts" | "relations" | "groups" | "tour" | "learn"
>;

export function createMapDocument(
  nodes: readonly Node[],
  layoutMode: NodeLayoutMode,
  options?: MapDocumentOptions,
): MapDocumentV3 {
  return projectMapDocument(
    nodes,
    layoutMode,
    options?.treeDirection,
    options?.layoutSpacing,
    options?.layoutStyle,
    options?.branchLayouts,
    options?.relations,
    options?.groups,
    options?.tour,
    options?.learn,
  );
}

export function encodeMapDocumentJson(
  nodes: readonly Node[],
  layoutMode: NodeLayoutMode,
  options?: MapDocumentOptions,
): string {
  return `${JSON.stringify(createMapDocument(nodes, layoutMode, options), null, 2)}\n`;
}

export function serializeMapDocument(document: MapDocument): string {
  return `${JSON.stringify(
    projectMapDocument(
      document.nodes,
      document.layoutMode,
      document.treeDirection,
      document.layoutSpacing,
      document.layoutStyle,
      document.branchLayouts,
      document.relations,
      document.groups,
      document.tour,
      document.learn,
    ),
    null,
    2,
  )}\n`;
}
