import type {
  CrossMapCorpus,
  UnreadableMapInfo,
} from "@/domain/mapLibrary/crossMapCorpus";
import { getNodeDisplayLabel } from "@/domain/nodes/nodeDisplayLabel";
import {
  normalizeNodeSearchQuery,
  normalizeNodeSearchText,
} from "@/domain/search/nodeLabelSearch";
import type { Node } from "@/types/node";

export const MAX_CROSS_MAP_SEARCH_RESULTS = 100;

const MAX_NOTE_SNIPPET_LENGTH = 80;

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

function decodeUrlSafely(url: string): string | null {
  try {
    return decodeURI(url);
  } catch {
    return null;
  }
}

function indexUrl(url: string): string[] {
  const decoded = decodeUrlSafely(url);
  return decoded === null || decoded === url
    ? [normalizeNodeSearchText(url)]
    : [normalizeNodeSearchText(url), normalizeNodeSearchText(decoded)];
}

type OffsetChange = {
  normalizedStart: number;
  normalizedEnd: number;
  originalStart: number;
  originalEnd: number;
};

const combiningMark = new RegExp("^\\p{M}", "u");

function indexNote(note: string) {
  const normalized = normalizeNodeSearchText(note);
  const changes: OffsetChange[] = [];
  if (note.length <= MAX_NOTE_SNIPPET_LENGTH ||
      (note.toLowerCase() === normalized && note.length === normalized.length)) {
    return { note, normalized, changes };
  }

  // 互換分解後の結合文字、ハングルの中声・終声は直前の文字とまとめる。
  // 書記素単位で分けると、互換字母「ㄱㅏ」などの合成を見落とす。
  let originalStart = 0;
  let normalizedStart = 0;
  function record(originalEnd: number) {
    const part = note.slice(originalStart, originalEnd);
    const length = normalizeNodeSearchText(part).length;
    const normalizedEnd = normalizedStart + length;
    if (part.length !== length) {
      changes.push({ originalStart, originalEnd, normalizedStart, normalizedEnd });
    }
    originalStart = originalEnd;
    normalizedStart = normalizedEnd;
  }

  let offset = 0;
  let previous = "";
  for (const character of note) {
    const decomposed = character.normalize("NFKD");
    const joinsHangul =
      (/[\u1100-\u1112]$/.test(previous) && /^[\u1161-\u1175]/.test(decomposed)) ||
      (/[\u1161-\u1175]$/.test(previous) && /^[\u11a8-\u11c2]/.test(decomposed));
    if (offset > 0 && !combiningMark.test(decomposed) && !joinsHangul) {
      record(offset);
    }
    previous = decomposed;
    offset += character.length;
  }
  record(offset);
  return { note, normalized, changes };
}

function originalOffset(changes: OffsetChange[], position: number, isEnd: boolean) {
  let delta = 0;
  for (const change of changes) {
    if (position <= change.normalizedStart) break;
    if (position < change.normalizedEnd) {
      return isEnd ? change.originalEnd : change.originalStart;
    }
    delta = change.originalEnd - change.normalizedEnd;
  }
  return position + delta;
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

function formatSnippetText(text: string): string {
  return text.replace(/\r\n|\r|\n/g, " ");
}

function extractNoteSnippet(
  { note, changes }: ReturnType<typeof indexNote>,
  normalizedQuery: string,
  normStart: number,
): string {
  const codePoints = Array.from(note);
  const total = codePoints.length;
  if (total <= MAX_NOTE_SNIPPET_LENGTH) {
    return formatSnippetText(note);
  }

  const normEnd = normStart + normalizedQuery.length;
  const start = originalOffset(changes, normStart, false);
  const end = originalOffset(changes, normEnd, true);
  const matchStart = Array.from(note.slice(0, start)).length;
  const matchEnd = matchStart + Array.from(note.slice(start, end)).length;

  const matchLength = matchEnd - matchStart;
  const bothEllipsisBudget = MAX_NOTE_SNIPPET_LENGTH - 2;
  const singleEllipsisBudget = MAX_NOTE_SNIPPET_LENGTH - 1;

  const contextBefore = Math.floor(
    Math.max(0, bothEllipsisBudget - matchLength) / 2,
  );
  let windowStart = Math.max(0, matchStart - contextBefore);
  let windowEnd: number;

  if (windowStart === 0) {
    windowEnd = Math.min(total, singleEllipsisBudget);
  } else {
    windowEnd = Math.min(total, windowStart + bothEllipsisBudget);
    if (windowEnd === total) {
      windowStart = Math.max(0, total - singleEllipsisBudget);
    }
  }

  const prefix = windowStart > 0 ? "…" : "";
  const suffix = windowEnd < total ? "…" : "";
  const body = formatSnippetText(
    codePoints.slice(windowStart, windowEnd).join(""),
  );
  return `${prefix}${body}${suffix}`;
}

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
