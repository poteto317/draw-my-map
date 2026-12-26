import type {
  CrossMapCorpus,
  UnreadableMapInfo,
} from "@/domain/mapLibrary/crossMapCorpus";
import { getNodeDisplayLabel } from "@/domain/nodes/nodeDisplayLabel";
import {
  normalizeNodeSearchQuery,
  normalizeNodeSearchText,
} from "@/domain/search/nodeLabelSearch";
import { extractNoteSnippet, indexNote } from "@/domain/search/noteSnippet";
import { searchableUrls } from "@/domain/search/searchableUrl";
import type { Node } from "@/types/node";

export const MAX_CROSS_MAP_SEARCH_RESULTS = 100;

export type CrossMapSearchMatchField =
  | "label"
  | "note"
  | "tag"
  | "link"
  | "source";

export type CrossMapSearchMatch = {
  readonly mapId: string;
  readonly mapName: string;
  readonly isCurrentMap: boolean;
  readonly isMapArchived: boolean;
  readonly nodeId: number;
  readonly label: string;
  readonly parentLabel: string | null;
  readonly matchedBy: CrossMapSearchMatchField;
  readonly snippet?: string;
};

export type CrossMapSearchResult = {
  readonly matches: readonly CrossMapSearchMatch[];
  readonly total: number;
  readonly matchedMapCount: number;
  readonly unreadableMaps: readonly UnreadableMapInfo[];
};

type NodeFieldMatch = {
  readonly matchedBy: CrossMapSearchMatchField;
  readonly snippet?: string;
};

function indexUrl(url: string): string[] {
  return searchableUrls(url).map(normalizeNodeSearchText);
}

function indexNode(node: Node) {
  return {
    label: normalizeNodeSearchText(node.label),
    note: node.note ? indexNote(node.note) : undefined,
    tags: node.tags?.map(normalizeNodeSearchText),
    links: node.links?.map(indexUrl),
    sources: node.sources?.map(({ title, page, url }) => [
      normalizeNodeSearchText(title),
      ...(page ? [normalizeNodeSearchText(page)] : []),
      ...(url ? indexUrl(url) : []),
    ]),
  };
}

// ノード編集では新しいオブジェクトが生成される。古い索引はノードとともに解放する。
const indexes = new WeakMap<Node, ReturnType<typeof indexNode>>();

function matchNodeFields(
  node: Node,
  normalizedQuery: string,
  includeSnippet: boolean,
): NodeFieldMatch | null {
  let index = indexes.get(node);
  if (!index) {
    index = indexNode(node);
    indexes.set(node, index);
  }
  if (index.label.includes(normalizedQuery)) {
    return { matchedBy: "label" };
  }

  if (index.note) {
    const normStart = index.note.normalized.indexOf(normalizedQuery);
    if (normStart >= 0) {
      return includeSnippet
        ? {
            matchedBy: "note",
            snippet: extractNoteSnippet(index.note, normalizedQuery, normStart),
          }
        : { matchedBy: "note" };
    }
  }

  const includesQuery = (text: string) => text.includes(normalizedQuery);
  const tag = index.tags?.findIndex(includesQuery) ?? -1;
  if (tag >= 0) {
    return includeSnippet
      ? { matchedBy: "tag", snippet: node.tags?.[tag] }
      : { matchedBy: "tag" };
  }
  const link = index.links?.findIndex(fields => fields.some(includesQuery)) ?? -1;
  if (link >= 0) {
    return includeSnippet
      ? { matchedBy: "link", snippet: node.links?.[link] }
      : { matchedBy: "link" };
  }
  const source = index.sources?.findIndex(fields => fields.some(includesQuery)) ?? -1;
  if (source >= 0) {
    return includeSnippet
      ? { matchedBy: "source", snippet: node.sources?.[source].title }
      : { matchedBy: "source" };
  }

  return null;
}

export function searchCrossMapCorpus(
  corpus: CrossMapCorpus,
  query: string,
  limit: number = MAX_CROSS_MAP_SEARCH_RESULTS,
): CrossMapSearchResult {
  const normalizedQuery = normalizeNodeSearchQuery(query);
  if (normalizedQuery === "") {
    return {
      matches: [],
      total: 0,
      matchedMapCount: 0,
      unreadableMaps: corpus.unreadableMaps,
    };
  }

  const matches: CrossMapSearchMatch[] = [];
  let total = 0;
  let matchedMapCount = 0;

  for (const map of corpus.readableMaps) {
    const displayLabelsById = new Map<number, string>();
    for (const node of map.nodes) {
      displayLabelsById.set(node.id, getNodeDisplayLabel(node.label));
    }

    let mapHasMatch = false;

    for (const node of map.nodes) {
      const includeSnippet = matches.length < limit;
      const fieldMatch = matchNodeFields(node, normalizedQuery, includeSnippet);
      if (fieldMatch === null) continue;

      total += 1;
      mapHasMatch = true;

      if (includeSnippet) {
        const label = displayLabelsById.get(node.id) ?? getNodeDisplayLabel(node.label);
        const parentLabel =
          node.parentId === null
            ? null
            : (displayLabelsById.get(node.parentId) ?? null);
        const baseMatch = {
          mapId: map.mapId,
          mapName: map.mapName,
          isCurrentMap: map.isCurrent,
          isMapArchived: map.isArchived,
          nodeId: node.id,
          label,
          parentLabel,
          matchedBy: fieldMatch.matchedBy,
        };
        matches.push(
          fieldMatch.snippet === undefined
            ? baseMatch
            : { ...baseMatch, snippet: fieldMatch.snippet },
        );
      }
    }

    if (mapHasMatch) {
      matchedMapCount += 1;
    }
  }

  return {
    matches,
    total,
    matchedMapCount,
    unreadableMaps: corpus.unreadableMaps,
  };
}
