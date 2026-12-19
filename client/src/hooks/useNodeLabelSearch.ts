import { useMemo, useState } from "react";
import * as nodeLabelSearch from "@/domain/search/nodeLabelSearch";
import type { Node } from "@/types/node";
import type { NodeSearchListItem } from "@/types/nodeSearch";
import { useNodeProjection, sameSearchInput } from "@/hooks/useNodeProjection";

const emptyIndex = () => [] as const;
const emptyNodes = [] as const;

type UseNodeLabelSearchOptions = {
  nodes: readonly Node[];
  visibleNodeIds: ReadonlySet<number>;
};

export function useNodeLabelSearch({
  nodes,
  visibleNodeIds,
}: UseNodeLabelSearchOptions) {
  const [query, setQuery] = useState("");
  const hasQuery = nodeLabelSearch.normalizeNodeSearchQuery(query) !== "";
  const index = useNodeProjection(
    hasQuery ? nodes : emptyNodes,
    sameSearchInput,
    hasQuery ? nodeLabelSearch.createNodeSearchIndex : emptyIndex,
  );
  const result = useMemo(
    () => nodeLabelSearch.searchNodeLabels(index, query),
    [index, query],
  );
  const matches = useMemo<NodeSearchListItem[]>(
    () => result.matches.map((match) => ({
      ...match,
      hidden: !visibleNodeIds.has(match.nodeId),
    })),
    [result.matches, visibleNodeIds],
  );

  return {
    query,
    setQuery,
    hasQuery,
    matches,
    total: result.total,
  };
}
