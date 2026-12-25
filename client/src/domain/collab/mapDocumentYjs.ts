import { equalityDeep } from "lib0/function";
import * as Y from "yjs";
import { fillMissingCollabNodeFields } from "@/domain/collab/fillMissingCollabNodeFields";
import {
  repairMapDocumentGraph,
  selectRawParentIdsToKeep,
} from "@/domain/collab/repairMapDocumentGraph";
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
import { normalizeLearn, projectLearn } from "@/domain/map/mapLearn";
import { normalizeTour, projectTour } from "@/domain/map/mapTour";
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

function normalizeLocalNodes(candidates: readonly unknown[]): CollabCodecResult<Node[]> {
  const nodes: Node[] = [];
  for (const [index, candidate] of candidates.entries()) {
    const normalized = normalizeMapDocumentNode(candidate, index, 3);
    if (!normalized.ok) {
      return { ok: false, reason: "invalid-document" };
    }
    nodes.push(normalized.value);
  }
  return validateNodes(nodes, false);
}

function validateNodes(
  nodes: Node[],
  repairGraph: boolean,
  detachedCache?: WeakMap<Node, Node>,
): CollabCodecResult<Node[]> {
  if (hasDuplicateNodeIds(nodes)) {
    return { ok: false, reason: "id-collision" };
  }
  const graph = validateMapDocumentGraph(
    repairGraph ? repairMapDocumentGraph(nodes, detachedCache) : nodes,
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

/** JSON を通しても変わらない値か（-0 だけは 0 になる） */
function isJsonPrimitive(value: unknown): boolean {
  return value === null || typeof value === "string" || typeof value === "boolean"
    || (typeof value === "number" && Number.isFinite(value));
}

/**
 * 値が変わったときだけ set する（深い比較はキーの順序によらない）。
 * 値が undefined なら delete する。文字列・真偽値・null・有限の数は複製せずに比べ、
 * ほかの値は、保存する値も比べる値も cloneJsonValue を通す。
 */
function setIfChanged(map: Y.Map<unknown>, key: string, value: unknown): void {
  if (value === undefined) {
    if (map.has(key)) map.delete(key);
    return;
  }
  if (isJsonPrimitive(value)) {
    if (map.get(key) === value) return;
    // -0 は、JSON を通したときと同じく 0 として書く
    map.set(key, value === 0 ? 0 : value);
    return;
  }
  const next = cloneJsonValue(value);
  if (map.has(key) && equalityDeep(map.get(key), next)) return;
  map.set(key, next);
}

/**
 * ノード 1 個のフィールドを差分で書く。node に無いフィールドは delete する。
 * keepParentId が true なら parentId は書かず、Y.Doc の値を残す（selectRawParentIdsToKeep）。
 */
function writeNodeFields(
  yNode: Y.Map<unknown>,
  node: Node,
  { keepParentId }: { keepParentId: boolean },
  previous?: Node,
): void {
  const written = new Set<string>();
  for (const [key, value] of Object.entries(node)) {
    if (value === undefined) continue;
    written.add(key);
    if (key === "parentId" && keepParentId) continue;
    if (previous && equalityDeep(previous[key as keyof Node], value)) continue;
    setIfChanged(yNode, key, value);
  }
  for (const key of [...yNode.keys()]) {
    if (!written.has(key) && (!previous || Object.hasOwn(previous, key))) yNode.delete(key);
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

  const nodesResult = normalizeLocalNodes(doc.nodes);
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

/**
 * ローカルで parentId が null のノードについて、Y.Doc の生の parentId（数値）を集める（selectRawParentIdsToKeep に渡す）。
 */
function collectRawParentIds(
  nodesMap: Y.Map<unknown>,
  nodes: readonly Node[],
): Map<number, number> {
  const rawParentById = new Map<number, number>();
  for (const current of nodes) {
    if (current.parentId !== null) continue;
    const existing = nodesMap.get(String(current.id));
    if (!(existing instanceof Y.Map)) continue;
    const rawParentId: unknown = existing.get("parentId");
    if (typeof rawParentId === "number") rawParentById.set(current.id, rawParentId);
  }
  return rawParentById;
}

/**
 * ノードを id で突き合わせて差分で書く。document に無いノードは delete する。
 * 投影の補正で null になっただけの parentId は書かない（selectRawParentIdsToKeep）。
 */
function writeNodes(
  nodesMap: Y.Map<unknown>,
  nodes: readonly Node[],
  baseline?: MapDocumentV3,
): void {
  const before = baseline && new Map(baseline.nodes.map(n => [String(n.id), n]));
  const keptParentIds = selectRawParentIdsToKeep(
    nodes,
    collectRawParentIds(nodesMap, nodes),
  );
  const wanted = new Map(nodes.map((current) => [String(current.id), current]));
  for (const key of [...nodesMap.keys()]) {
    if (!wanted.has(key) && (!before || before.has(key))) nodesMap.delete(key);
  }
  for (const [key, current] of wanted) {
    const existing = nodesMap.get(key);
    const previous = before?.get(key);
    // 画面に残っていても、受信済みの削除を取り消さない。
    if (previous && !(existing instanceof Y.Map)) continue;
    // 無いノード・Y.Map でない値（壊れたリモートの書き込み）は新しい Y.Map で作り直す。
    // 新しい Y.Map は先に文書へ入れてから（統合後に）フィールドを書く。
    const yNode =
      existing instanceof Y.Map
        ? (existing as Y.Map<unknown>)
        : nodesMap.set(key, new Y.Map<unknown>());
    writeNodeFields(yNode, current, { keepParentId: keptParentIds.has(current.id) }, previous);
  }
}

/** meta を差分で書く。document に無い任意のキーは delete する */
function writeMeta(meta: Y.Map<unknown>, document: MapDocumentV3, baseline?: MapDocumentV3): void {
  setIfChanged(meta, "nextId", initialNextId(document.nodes));
  setIfChanged(meta, "version", document.version);
  if (baseline?.layoutMode !== document.layoutMode) setIfChanged(meta, "layoutMode", document.layoutMode);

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
    if (baseline && equalityDeep(baseline[key], document[key])) continue;
    // 無いキーと undefined のキーは delete（setIfChanged が undefined を delete する）
    setIfChanged(meta, key, Object.hasOwn(document, key) ? document[key] : undefined);
  }
}

function writeDocumentIntoYDoc(
  ydoc: Y.Doc,
  document: MapDocumentV3,
  origin: unknown,
  baseline?: MapDocumentV3,
): void {
  const nodesMap = ydoc.getMap(NODES_KEY);
  const meta = ydoc.getMap(META_KEY);

  ydoc.transact(() => {
    writeNodes(nodesMap, document.nodes, baseline);
    writeMeta(meta, document, baseline);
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
  baseline?: MapDocumentV3,
): CollabCodecResult<void> {
  try {
    const normalized = normalizeDocument(doc);
    if (!normalized.ok) return normalized;
    writeDocumentIntoYDoc(ydoc, normalized.value, origin, baseline);
    return { ok: true, value: undefined };
  } catch {
    return { ok: false, reason: "encode-error" };
  }
}

export function yDocToMapDocument(ydoc: Y.Doc): CollabCodecResult<MapDocumentV3> {
  return readYDoc(ydoc, "strict");
}

export function recoverArtifactDocument(ydoc: Y.Doc): CollabCodecResult<MapDocumentV3> {
  return readYDoc(ydoc, "artifact");
}

function readYNode(key: string, value: unknown, index: number): CollabCodecResult<Node> {
  try {
    if (!(value instanceof Y.Map)) return { ok: false, reason: "decode-error" };
    const raw = value.toJSON() as Record<string, unknown>;
    if (String(raw.id) !== key) return { ok: false, reason: "decode-error" };
    const normalized = normalizeMapDocumentNode(fillMissingCollabNodeFields(raw), index, 3);
    return normalized.ok ? normalized : { ok: false, reason: "invalid-document" };
  } catch {
    return { ok: false, reason: "decode-error" };
  }
}

/** 修復前の値だけを保持し、親の追加・削除による修復結果の変化は毎回計算する。 */
export function createMapDocumentProjection(ydoc: Y.Doc) {
  const nodes = ydoc.getMap(NODES_KEY);
  const cache = new Map<string, Node>();
  const detachedCache = new WeakMap<Node, Node>();
  const invalidate: Parameters<typeof nodes.observeDeep>[0] = (events) => {
    for (const event of events) {
      if (event.target === nodes) {
        for (const key of event.changes.keys.keys()) cache.delete(key);
      } else {
        cache.delete(String(event.path[0]));
      }
    }
  };
  nodes.observeDeep(invalidate);
  return {
    read: () => readYDoc(ydoc, "strict", cache, detachedCache),
    dispose: () => nodes.unobserveDeep(invalidate),
  };
}

function readYDoc(
  ydoc: Y.Doc,
  mode: "strict" | "artifact",
  cache?: Map<string, Node>,
  detachedCache?: WeakMap<Node, Node>,
): CollabCodecResult<MapDocumentV3> {
  try {
    if (!ydoc.share.has(NODES_KEY) || !ydoc.share.has(META_KEY)) {
      return { ok: false, reason: "decode-error" };
    }

    const nodesMap = ydoc.getMap(NODES_KEY);
    const meta = ydoc.getMap(META_KEY);

    const version = meta.get("version");
    // 必須キーは Undo / Redo で欠けうる。欠けたときだけ補い、値が不正なら失敗にする（Y.Doc へは書き戻さない）
    const layoutMode = meta.has("layoutMode") ? meta.get("layoutMode") : "manual";
    const nextId = meta.get("nextId");

    if (version !== 3 || !isLayoutMode(layoutMode)) {
      return { ok: false, reason: "invalid-document" };
    }
    // nextId は投影に出ず、次の書き込みが入れ直す
    if (
      meta.has("nextId") &&
      (typeof nextId !== "number" || !Number.isInteger(nextId) || nextId < 1)
    ) {
      return { ok: false, reason: "decode-error" };
    }

    const nodes: Node[] = [];
    for (const [key, value] of nodesMap.entries()) {
      const cached = cache?.get(key);
      if (cached) {
        nodes.push(cached);
        continue;
      }
      const result = readYNode(key, value, nodes.length);
      if (result.ok) {
        nodes.push(result.value);
        cache?.set(key, result.value);
      } else if (mode === "strict") return result;
    }

    // フィールド単位のマージで親子関係が壊れうるので、検証の前に決まった規則で直す（全員が同じ結果を得る）
    const nodesResult = validateNodes(nodes, true, detachedCache);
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
