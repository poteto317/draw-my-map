"use client";

import { useCallback, useMemo, useState } from "react";
import {
  createNodeCollapseIndex,
  deriveNodeCollapse,
  toggleCollapsedNode,
} from "@/domain/nodes/nodeCollapse";
import type { Node } from "@/types/node";

type UseShareNodeCollapseResult = {
  index: ReturnType<typeof createNodeCollapseIndex>;
  derived: {
    collapsedNodeIds: ReadonlySet<number>;
    visibleNodeIds: ReadonlySet<number>;
    hiddenCountById: ReadonlyMap<number, number>;
  };
  toggle: (nodeId: number) => void;
};

// 共有ビューの折りたたみ。親子の関係が壊れた文書（index が null）では、全部を表示し、切り替えない
export function useShareNodeCollapse(nodes: readonly Node[]): UseShareNodeCollapseResult {
  const index = useMemo(() => createNodeCollapseIndex(nodes), [nodes]);
  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<number>>(() => new Set());

  const derived = useMemo(() => {
    if (!index) {
      return {
        collapsedNodeIds: collapsedIds,
        visibleNodeIds: new Set(nodes.map((n) => n.id)),
        hiddenCountById: new Map<number, number>(),
      };
    }
    return deriveNodeCollapse(index, collapsedIds);
  }, [index, collapsedIds, nodes]);

  const toggle = useCallback((nodeId: number) => {
    if (!index) return;
    setCollapsedIds((current) => toggleCollapsedNode(index, current, nodeId));
  }, [index]);

  return { index, derived, toggle };
}
