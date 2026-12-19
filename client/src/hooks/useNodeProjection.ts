import { useMemo, useState } from "react";
import type { Node } from "@/types/node";

// 座標を使わない派生値専用。比較対象は配列順と各計算で参照する属性だけ。
// 同一ノードは参照で短絡し、座標変更だけなら前回の計算結果を返す。
export function useNodeProjection<T>(
  nodes: readonly Node[],
  sameInput: (a: Node, b: Node) => boolean,
  project: (nodes: readonly Node[]) => T,
): T {
  const [previous, setPrevious] = useState(nodes);
  const input = useMemo(() => {
    if (nodes === previous) return previous;
    return nodes.length === previous.length && nodes.every((node, i) =>
      node === previous[i] || sameInput(node, previous[i]),
    ) ? previous : nodes;
  }, [nodes, previous, sameInput]);
  if (input !== previous) setPrevious(input);
  return useMemo(() => project(input), [input, project]);
}

export const sameId = (a: Node, b: Node) => a.id === b.id;
export const sameLabel = (a: Node, b: Node) => sameId(a, b) && a.label === b.label;
export const sameSearchInput = (a: Node, b: Node) =>
  sameLabel(a, b) && a.parentId === b.parentId && a.links === b.links;
export const sameTaskInput = (a: Node, b: Node) =>
  sameId(a, b) && a.parentId === b.parentId && a.task?.completed === b.task?.completed;

export const collectNodeIds = (nodes: readonly Node[]) => new Set(nodes.map((node) => node.id));
