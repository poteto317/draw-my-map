import { equalityDeep } from "lib0/function";
import * as Y from "yjs";
import {
  isLayoutMode,
  META_KEY,
  NODES_KEY,
  normalizeOptionalMeta,
  validateNodes,
  type CollabCodecResult,
} from "@/domain/collab/mapDocumentYjsShared";
import { selectRawParentIdsToKeep } from "@/domain/collab/repairMapDocumentGraph";
import { normalizeMapDocumentNode } from "@/domain/persistence/mapDocumentNode";
import type { MapDocumentV3 } from "@/types/mapDocument";
import type { Node } from "@/types/node";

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

  const metaResult = normalizeOptionalMeta(doc, nodesResult.value);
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
