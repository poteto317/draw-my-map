import type { Node } from "@/types/node";

export function buildCommentNodeLabels(nodes: readonly Node[]) {
  return new Map(nodes.map((node) => [node.id, node.label] as const));
}
