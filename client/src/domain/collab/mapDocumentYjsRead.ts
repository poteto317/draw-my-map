import * as Y from "yjs";
import { fillMissingCollabNodeFields } from "@/domain/collab/fillMissingCollabNodeFields";
import {
  isLayoutMode,
  META_KEY,
  NODES_KEY,
  normalizeOptionalMeta,
  validateNodes,
  type CollabCodecResult,
} from "@/domain/collab/mapDocumentYjsShared";
import { normalizeMapDocumentNode } from "@/domain/persistence/mapDocumentNode";
import type { MapDocumentV3 } from "@/types/mapDocument";
import type { Node } from "@/types/node";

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
      {
        treeDirection: meta.get("treeDirection"),
        layoutSpacing: meta.get("layoutSpacing"),
        layoutStyle: meta.get("layoutStyle"),
        branchLayouts: meta.get("branchLayouts"),
        relations: meta.get("relations"),
        groups: meta.get("groups"),
        tour: meta.get("tour"),
        learn: meta.get("learn"),
      },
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
