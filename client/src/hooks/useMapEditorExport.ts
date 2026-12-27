"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  canUseSelectionScope,
  resolveExportFormatControls,
  type ExportFormatControls,
} from "@/domain/exportScope/exportFormatAvailability";
import type { ExportScope } from "@/domain/exportScope/exportScope";
import { normalizeExportForestParents } from "@/domain/exportScope/normalizeExportForestParents";
import { resolveExchangeExportNodes } from "@/domain/exportScope/resolveExchangeExportNodes";
import { resolveExportNodes } from "@/domain/exportScope/resolveExportNodes";
import { selectClosedEntities } from "@/domain/map/nodeMapStateLifecycle";
import { encodeMapDocumentJson } from "@/domain/persistence/mapDocumentCodec";
import { mapDocumentOptionsFromState } from "@/domain/persistence/mapDocumentState";
import { useExchangeExport } from "@/hooks/useExchangeExport";
import { useMapImageExport } from "@/hooks/useMapImageExport";
import { useMapJsonExport } from "@/hooks/useMapJsonExport";
import { useMapPrintExport } from "@/hooks/useMapPrintExport";
import { useOutlineExport } from "@/hooks/useOutlineExport";
import type { BranchLayout } from "@/types/branchLayout";
import type { LayoutSpacing } from "@/types/layoutSpacing";
import type { LayoutStyle } from "@/types/layoutStyle";
import type { MapGroup } from "@/types/mapGroup";
import type { MapRelation } from "@/types/mapRelation";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";
import type { OperationNotice } from "@/types/operationNotice";
import type { TreeDirection } from "@/types/treeDirection";

type UseMapEditorExportInput = {
  nodes: Node[];
  visibleNodeIds: ReadonlySet<number>;
  selectionTargetIds: readonly number[];
  relations: readonly MapRelation[] | undefined;
  groups: readonly MapGroup[] | undefined;
  branchLayouts: readonly BranchLayout[] | undefined;
  layoutMode: NodeLayoutMode;
  treeDirection: TreeDirection | undefined;
  layoutSpacing: LayoutSpacing | undefined;
  layoutStyle: LayoutStyle | undefined;
  mapName: string;
  /** 文書全体の JSON の書き出し（useMapPersistence） */
  exportJsonAll: () => void;
};

type UseMapEditorExportResult = {
  exportScope: ExportScope;
  setExportScope: (scope: ExportScope) => void;
  selectionScopeAvailable: boolean;
  handleExportJson: () => void;
  exportFormatControls: ExportFormatControls;
  imageExport: ReturnType<typeof useMapImageExport>;
  exportNodes: Node[];
  printSettingsOpen: boolean;
  setPrintSettingsOpen: (open: boolean) => void;
  print: ReturnType<typeof useMapPrintExport>;
  outlineExport: ReturnType<typeof useOutlineExport>;
  exchangeExport: ReturnType<typeof useExchangeExport>;
  scopedJsonNotice: OperationNotice | null;
};

/** 書き出す対象（全件・表示中・選択）の規則と、形式ごとの書き出しの配線 */
export function useMapEditorExport({
  nodes,
  visibleNodeIds,
  selectionTargetIds,
  relations,
  groups,
  branchLayouts,
  layoutMode,
  treeDirection,
  layoutSpacing,
  layoutStyle,
  mapName,
  exportJsonAll,
}: UseMapEditorExportInput): UseMapEditorExportResult {
  const [exportScope, setExportScope] = useState<ExportScope>("all");
  const [scopedJsonNotice, setScopedJsonNotice] = useState<OperationNotice | null>(null);
  const selectionScopeAvailable = canUseSelectionScope(selectionTargetIds);
  /* eslint-disable react-hooks/set-state-in-effect -- 選択が外れたときの書き出し対象フォールバック */
  useEffect(() => {
    if (exportScope === "selection" && !selectionScopeAvailable) {
      setExportScope("all");
    }
  }, [exportScope, selectionScopeAvailable]);
  /* eslint-enable react-hooks/set-state-in-effect */
  const exportNodes = useMemo(
    () => resolveExportNodes(exportScope, nodes, visibleNodeIds, selectionTargetIds),
    [exportScope, nodes, visibleNodeIds, selectionTargetIds],
  );
  const exportDocumentNodes = useMemo(
    () => (exportScope === "all"
      ? exportNodes
      : normalizeExportForestParents(exportNodes)),
    [exportScope, exportNodes],
  );
  const imageExport = useMapImageExport({
    nodes: exportNodes,
    mapName,
  });
  const exportFormatControls = useMemo(
    () => resolveExportFormatControls(exportScope, exportNodes.length),
    [exportScope, exportNodes.length],
  );
  const print = useMapPrintExport({
    nodes: exportNodes,
    mapName,
    ...exportFormatControls.print,
  });
  const [printSettingsOpen, setPrintSettingsOpen] = useState(false);
  // 書き出しクリックまで全文 JSON を作らない
  const getScopedSnapshot = useCallback(() => {
    const closed = selectClosedEntities(
      { relations, groups, branchLayouts },
      exportDocumentNodes.map((node) => node.id),
    );
    return encodeMapDocumentJson(exportDocumentNodes, layoutMode, {
      ...mapDocumentOptionsFromState({ treeDirection, layoutSpacing, layoutStyle }),
      relations: closed.relations,
      groups: closed.groups,
      branchLayouts: closed.branchLayouts,
    });
  }, [
    exportDocumentNodes,
    layoutMode,
    treeDirection,
    layoutSpacing,
    layoutStyle,
    branchLayouts,
    relations,
    groups,
  ]);
  const exportScopedJson = useMapJsonExport({
    getSnapshot: getScopedSnapshot,
    mapName,
    publishNotice: setScopedJsonNotice,
  });
  const handleExportJson = useCallback(() => {
    if (exportScope === "all") {
      exportJsonAll();
      return;
    }
    exportScopedJson();
  }, [exportScope, exportJsonAll, exportScopedJson]);
  // 交換形式は祖先まで足した集合を渡す。親を外す exportDocumentNodes とは閉じ方が違う
  const exchangeClosedNodes = useMemo(
    () => resolveExchangeExportNodes(exportScope, nodes, visibleNodeIds, selectionTargetIds),
    [exportScope, nodes, visibleNodeIds, selectionTargetIds],
  );
  const exchangeExport = useExchangeExport({
    closedNodes: exchangeClosedNodes,
    mapName,
  });
  const outlineExport = useOutlineExport({ nodes: exportDocumentNodes, mapName });

  return {
    exportScope,
    setExportScope,
    selectionScopeAvailable,
    handleExportJson,
    exportFormatControls,
    imageExport,
    exportNodes,
    printSettingsOpen,
    setPrintSettingsOpen,
    print,
    outlineExport,
    exchangeExport,
    scopedJsonNotice,
  };
}
