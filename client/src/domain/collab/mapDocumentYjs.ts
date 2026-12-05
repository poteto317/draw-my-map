import { equalityDeep } from "lib0/function";
import * as Y from "yjs";
import { repairMapDocumentGraph } from "@/domain/collab/repairMapDocumentGraph";
import {
  normalizeGroups,
  normalizeRelations,
  projectGroups,
  projectRelations,
} from "@/domain/map/relationGroupModel";
import { validateMapDocumentGraph } from "@/domain/persistence/mapDocumentGraph";
import {
  normalizeMapDocumentLayoutSpacing,
  projectMapDocumentLayoutSpacing,
} from "@/domain/persistence/mapDocumentLayoutSpacing";
import { normalizeMapDocumentNode } from "@/domain/persistence/mapDocumentNode";
import {
  normalizeMapDocumentTreeDirection,
  projectMapDocumentTreeDirection,
} from "@/domain/persistence/mapDocumentTreeDirection";
import { normalizeBranchLayouts, projectBranchLayouts } from "@/types/branchLayout";
import { normalizeLayoutStyle, projectLayoutStyle } from "@/types/layoutStyle";
import { normalizeLearn, projectLearn } from "@/types/mapLearn";
import { normalizeTour, projectTour } from "@/types/mapTour";
import type { MapDocumentV3 } from "@/types/mapDocument";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";

export type CollabCodecResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      reason: "invalid-document" | "id-collision" | "encode-error" | "decode-error";
    };

const NODES_KEY = "nodes";
const META_KEY = "meta";

function cloneJsonValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function initialNextId(nodes: readonly Node[]): number {
  let maxId = 0;
  for (const current of nodes) {
    if (current.id > maxId) maxId = current.id;
  }
  return maxId + 1;
}

function isLayoutMode(value: unknown): value is NodeLayoutMode {
  return value === "manual" || value === "auto";
}

function hasDuplicateNodeIds(nodes: readonly Node[]): boolean {
  const seen = new Set<number>();
  for (const current of nodes) {
    if (seen.has(current.id)) return true;
    seen.add(current.id);
  }
  return false;
}

/**
 * ノードを検証する。repairGraph は Y.Doc から読むときだけ true にする（親子関係の補正。repairMapDocumentGraph）。
 * ローカルの文書を書くときは補正せず、壊れた親子関係は invalid-document で拒む。
 */
function normalizeNodes(
  candidates: readonly unknown[],
  { repairGraph }: { repairGraph: boolean },
): CollabCodecResult<Node[]> {
  const nodes: Node[] = [];
  for (const [index, candidate] of candidates.entries()) {
    const normalized = normalizeMapDocumentNode(candidate, index, 3);
    if (!normalized.ok) {
      return { ok: false, reason: "invalid-document" };
    }
    nodes.push(normalized.value);
  }
  if (hasDuplicateNodeIds(nodes)) {
    return { ok: false, reason: "id-collision" };
  }
  const graph = validateMapDocumentGraph(
    repairGraph ? repairMapDocumentGraph(nodes) : nodes,
  );
  if (!graph.ok) {
    return { ok: false, reason: "invalid-document" };
  }
  return { ok: true, value: graph.value };
}

type OptionalMetaInput = {
  treeDirection: unknown;
  hasTreeDirection: boolean;
  layoutSpacing: unknown;
  hasLayoutSpacing: boolean;
  layoutStyle: unknown;
  hasLayoutStyle: boolean;
  branchLayouts: unknown;
  hasBranchLayouts: boolean;
  relations: unknown;
  hasRelations: boolean;
  groups: unknown;
  hasGroups: boolean;
  tour: unknown;
  hasTour: boolean;
  learn: unknown;
  hasLearn: boolean;
};

function normalizeOptionalMeta(
  input: OptionalMetaInput,
  nodes: readonly Node[],
): CollabCodecResult<Partial<Omit<MapDocumentV3, "version" | "layoutMode" | "nodes">>> {
  const treeDirectionResult = normalizeMapDocumentTreeDirection(
    input.hasTreeDirection ? input.treeDirection : undefined,
    3,
  );
  if (!treeDirectionResult.ok) {
    return { ok: false, reason: "invalid-document" };
  }

  const layoutSpacingResult = normalizeMapDocumentLayoutSpacing(
    input.hasLayoutSpacing ? input.layoutSpacing : undefined,
    3,
  );
  if (!layoutSpacingResult.ok) {
    return { ok: false, reason: "invalid-document" };
  }

  const nodeIdSet = new Set(nodes.map((node) => node.id));
  const layoutStyle = input.hasLayoutStyle
    ? normalizeLayoutStyle(input.layoutStyle)
    : undefined;
  const branchLayouts = input.hasBranchLayouts
    ? normalizeBranchLayouts(input.branchLayouts, nodeIdSet)
    : undefined;
  const relations = input.hasRelations
    ? normalizeRelations(input.relations, nodeIdSet)
    : undefined;
  const reservedEntityIds = new Set(nodeIdSet);
  for (const relation of relations ?? []) reservedEntityIds.add(relation.id);
  const groups = input.hasGroups
    ? normalizeGroups(input.groups, nodeIdSet, reservedEntityIds)
    : undefined;
  const tour = input.hasTour
    ? normalizeTour(input.tour, nodeIdSet, nodes)
    : undefined;
  const learn = input.hasLearn ? normalizeLearn(input.learn) : undefined;

  return {
    ok: true,
    value: {
      ...projectMapDocumentTreeDirection(treeDirectionResult.value),
      ...projectMapDocumentLayoutSpacing(layoutSpacingResult.value),
      ...projectLayoutStyle(layoutStyle),
      ...projectBranchLayouts(branchLayouts),
      ...projectRelations(relations),
      ...projectGroups(groups),
      ...projectTour(tour),
      ...projectLearn(learn),
    },
  };
}

function optionalMetaFromDocument(doc: MapDocumentV3): OptionalMetaInput {
  return {
    treeDirection: doc.treeDirection,
    hasTreeDirection: Object.hasOwn(doc, "treeDirection"),
    layoutSpacing: doc.layoutSpacing,
    hasLayoutSpacing: Object.hasOwn(doc, "layoutSpacing"),
    layoutStyle: doc.layoutStyle,
    hasLayoutStyle: Object.hasOwn(doc, "layoutStyle"),
    branchLayouts: doc.branchLayouts,
    hasBranchLayouts: Object.hasOwn(doc, "branchLayouts"),
    relations: doc.relations,
    hasRelations: Object.hasOwn(doc, "relations"),
    groups: doc.groups,
    hasGroups: Object.hasOwn(doc, "groups"),
    tour: doc.tour,
    hasTour: Object.hasOwn(doc, "tour"),
    learn: doc.learn,
    hasLearn: Object.hasOwn(doc, "learn"),
  };
}

function optionalMetaFromYMeta(meta: Y.Map<unknown>): OptionalMetaInput {
  return {
    treeDirection: meta.get("treeDirection"),
    hasTreeDirection: meta.has("treeDirection"),
    layoutSpacing: meta.get("layoutSpacing"),
    hasLayoutSpacing: meta.has("layoutSpacing"),
    layoutStyle: meta.get("layoutStyle"),
    hasLayoutStyle: meta.has("layoutStyle"),
    branchLayouts: meta.get("branchLayouts"),
    hasBranchLayouts: meta.has("branchLayouts"),
    relations: meta.get("relations"),
    hasRelations: meta.has("relations"),
    groups: meta.get("groups"),
    hasGroups: meta.has("groups"),
    tour: meta.get("tour"),
    hasTour: meta.has("tour"),
    learn: meta.get("learn"),
    hasLearn: meta.has("learn"),
  };
}

/**
 * 値が変わったときだけ set する（深い比較はキーの順序によらない）。
 * 値が undefined なら delete する。保存する値も比べる値も cloneJsonValue を通す。
 */
function setIfChanged(map: Y.Map<unknown>, key: string, value: unknown): void {
  if (value === undefined) {
    if (map.has(key)) map.delete(key);
    return;
  }
  const next = cloneJsonValue(value);
  if (map.has(key) && equalityDeep(map.get(key), next)) return;
  map.set(key, next);
}

/**
 * ノード 1 個のフィールドを差分で書く。node に無いフィールドは delete する。
 * keepParentId が true なら parentId は書かず、Y.Doc の値を残す（keepRepairedParentIds）。
 */
function writeNodeFields(
  yNode: Y.Map<unknown>,
  node: Node,
  { keepParentId }: { keepParentId: boolean },
): void {
  const written = new Set<string>();
  for (const [key, value] of Object.entries(node)) {
    if (value === undefined) continue;
    written.add(key);
    if (key === "parentId" && keepParentId) continue;
    setIfChanged(yNode, key, value);
  }
  for (const key of [...yNode.keys()]) {
    if (!written.has(key)) yNode.delete(key);
  }
}

function normalizeDocument(
  doc: MapDocumentV3,
): CollabCodecResult<MapDocumentV3> {
  if (doc.version !== 3) {
    return { ok: false, reason: "invalid-document" };
  }
  if (!isLayoutMode(doc.layoutMode)) {
    return { ok: false, reason: "invalid-document" };
  }
  if (!Array.isArray(doc.nodes)) {
    return { ok: false, reason: "invalid-document" };
  }

  const nodesResult = normalizeNodes(doc.nodes, { repairGraph: false });
  if (!nodesResult.ok) return nodesResult;

  const metaResult = normalizeOptionalMeta(
    optionalMetaFromDocument(doc),
    nodesResult.value,
  );
  if (!metaResult.ok) return metaResult;

  return {
    ok: true,
    value: {
      version: 3,
      layoutMode: doc.layoutMode,
      nodes: nodesResult.value,
      ...metaResult.value,
    },
  };
}

function sameParents(left: readonly Node[], right: readonly Node[]): boolean {
  return left.every((current, index) => current.parentId === right[index]?.parentId);
}

/**
 * 投影の補正（repairMapDocumentGraph）で null になっただけの parentId を Y.Doc に書き戻さないノードの id を返す。
 * 書き戻すと、他の参加者の Undo（親の削除の取り消しなど）で親子関係が元に戻らなくなるため。
 *
 * 1. ローカルが parentId null で、Y.Doc の生の parentId が数値のノードを候補にする。
 * 2. 候補の parentId を生の値に戻した配列を補正し、それでも null になる候補を残す（書かない）。
 * 3. 残したノードを生の値、ほかをローカルの値にした最終のグラフを補正し、投影がローカルと
 *    一致しなければ何も残さない（全部書く）。循環の片方を明示的にルートへ移した場合などに起きる。
 */
function keepRepairedParentIds(
  nodesMap: Y.Map<unknown>,
  nodes: readonly Node[],
): ReadonlySet<number> {
  const rawParentById = new Map<number, number>();
  for (const current of nodes) {
    if (current.parentId !== null) continue;
    const existing = nodesMap.get(String(current.id));
    if (!(existing instanceof Y.Map)) continue;
    const rawParentId: unknown = existing.get("parentId");
    if (typeof rawParentId === "number") rawParentById.set(current.id, rawParentId);
  }
  if (rawParentById.size === 0) return new Set();

  const withRawParents = (ids: ReadonlySet<number>): Node[] =>
    nodes.map((current) => {
      const rawParentId = rawParentById.get(current.id);
      return ids.has(current.id) && rawParentId !== undefined
        ? { ...current, parentId: rawParentId }
        : current;
    });

  const repaired = repairMapDocumentGraph(
    withRawParents(new Set(rawParentById.keys())),
  );
  const kept = new Set<number>();
  for (const current of repaired) {
    if (rawParentById.has(current.id) && current.parentId === null) kept.add(current.id);
  }
  if (kept.size === 0) return kept;

  return sameParents(repairMapDocumentGraph(withRawParents(kept)), nodes)
    ? kept
    : new Set();
}

/**
 * ノードを id で突き合わせて差分で書く。document に無いノードは delete する。
 * 投影の補正で null になっただけの parentId は書かない（keepRepairedParentIds）。
 */
function writeNodes(nodesMap: Y.Map<unknown>, nodes: readonly Node[]): void {
  const keptParentIds = keepRepairedParentIds(nodesMap, nodes);
  const wanted = new Map(nodes.map((current) => [String(current.id), current]));
  for (const key of [...nodesMap.keys()]) {
    if (!wanted.has(key)) nodesMap.delete(key);
  }
  for (const [key, current] of wanted) {
    const existing = nodesMap.get(key);
    // 無いノード・Y.Map でない値（壊れたリモートの書き込み）は新しい Y.Map で作り直す。
    // 新しい Y.Map は先に文書へ入れてから（統合後に）フィールドを書く。
    const yNode =
      existing instanceof Y.Map
        ? (existing as Y.Map<unknown>)
        : nodesMap.set(key, new Y.Map<unknown>());
    writeNodeFields(yNode, current, { keepParentId: keptParentIds.has(current.id) });
  }
}

/** meta を差分で書く。document に無い任意のキーは delete する */
function writeMeta(meta: Y.Map<unknown>, document: MapDocumentV3): void {
  setIfChanged(meta, "nextId", initialNextId(document.nodes));
  setIfChanged(meta, "version", document.version);
  setIfChanged(meta, "layoutMode", document.layoutMode);

  for (const key of [
    "treeDirection",
    "layoutSpacing",
    "layoutStyle",
    "branchLayouts",
    "relations",
    "groups",
    "tour",
    "learn",
  ] as const) {
    // 無いキーと undefined のキーは delete（setIfChanged が undefined を delete する）
    setIfChanged(meta, key, Object.hasOwn(document, key) ? document[key] : undefined);
  }
}

function writeDocumentIntoYDoc(
  ydoc: Y.Doc,
  document: MapDocumentV3,
  origin: unknown,
): void {
  const nodesMap = ydoc.getMap(NODES_KEY);
  const meta = ydoc.getMap(META_KEY);

  ydoc.transact(() => {
    writeNodes(nodesMap, document.nodes);
    writeMeta(meta, document);
  }, origin);
}

export function mapDocumentToYDoc(doc: MapDocumentV3): CollabCodecResult<Y.Doc> {
  try {
    const normalized = normalizeDocument(doc);
    if (!normalized.ok) return normalized;

    const ydoc = new Y.Doc();
    writeDocumentIntoYDoc(ydoc, normalized.value, null);
    return { ok: true, value: ydoc };
  } catch {
    return { ok: false, reason: "encode-error" };
  }
}

/**
 * 既存 Y.Doc へ MapDocument を書き込む（共同編集中のローカル編集反映）。
 * origin を渡すと UndoManager の trackedOrigins と揃えられる。
 */
export function applyMapDocumentToYDoc(
  ydoc: Y.Doc,
  doc: MapDocumentV3,
  origin: unknown = null,
): CollabCodecResult<void> {
  try {
    const normalized = normalizeDocument(doc);
    if (!normalized.ok) return normalized;
    writeDocumentIntoYDoc(ydoc, normalized.value, origin);
    return { ok: true, value: undefined };
  } catch {
    return { ok: false, reason: "encode-error" };
  }
}

export function yDocToMapDocument(ydoc: Y.Doc): CollabCodecResult<MapDocumentV3> {
  try {
    if (!ydoc.share.has(NODES_KEY) || !ydoc.share.has(META_KEY)) {
      return { ok: false, reason: "decode-error" };
    }

    const nodesMap = ydoc.getMap(NODES_KEY);
    const meta = ydoc.getMap(META_KEY);

    const version = meta.get("version");
    const layoutMode = meta.get("layoutMode");
    const nextId = meta.get("nextId");

    if (version !== 3 || !isLayoutMode(layoutMode)) {
      return { ok: false, reason: "invalid-document" };
    }
    if (typeof nextId !== "number" || !Number.isInteger(nextId) || nextId < 1) {
      return { ok: false, reason: "decode-error" };
    }

    const rawNodes: unknown[] = [];
    for (const [key, value] of nodesMap.entries()) {
      if (!(value instanceof Y.Map)) {
        return { ok: false, reason: "decode-error" };
      }
      const raw = value.toJSON() as Record<string, unknown>;
      if (String(raw.id) !== key) {
        return { ok: false, reason: "decode-error" };
      }
      rawNodes.push(raw);
    }

    // フィールド単位のマージで親子関係が壊れうるので、検証の前に決まった規則で直す（全員が同じ結果を得る）
    const nodesResult = normalizeNodes(rawNodes, { repairGraph: true });
    if (!nodesResult.ok) return nodesResult;

    const metaResult = normalizeOptionalMeta(
      optionalMetaFromYMeta(meta),
      nodesResult.value,
    );
    if (!metaResult.ok) return metaResult;

    return {
      ok: true,
      value: {
        version: 3,
        layoutMode,
        nodes: nodesResult.value,
        ...metaResult.value,
      },
    };
  } catch {
    return { ok: false, reason: "decode-error" };
  }
}
