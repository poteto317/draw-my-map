import type { StructureAiProposal } from "@/domain/aiAssist/aiStructureProposal";
import type { Node } from "@/types/node";

function nodeLabel(nodes: readonly Node[], nodeId: number): string {
  return nodes.find((node) => node.id === nodeId)?.label ?? "";
}

export const AI_MERGE_ATTRIBUTES_HINT =
  "ラベル以外の属性は既存の統合規則に従います。";

export function describeStructureProposal(nodes: readonly Node[], proposal: StructureAiProposal): string {
  switch (proposal.kind) {
    case "add-child": {
      const parentLabel = formatPreviewStructureLabel(nodeLabel(nodes, proposal.parentId));
      return `「${parentLabel}」の下に子「${formatPreviewStructureLabel(proposal.label)}」を追加`;
    }
    case "add-sibling": {
      const anchorLabel = formatPreviewStructureLabel(nodeLabel(nodes, proposal.anchorId));
      return `「${anchorLabel}」の直後に兄弟「${formatPreviewStructureLabel(proposal.label)}」を追加`;
    }
    case "reparent": {
      const oldParent = proposal.baseline.oldParentId === null
        ? "（ルート）"
        : formatPreviewStructureLabel(nodeLabel(nodes, proposal.baseline.oldParentId));
      const newParent = formatPreviewStructureLabel(nodeLabel(nodes, proposal.newParentId));
      const target = formatPreviewStructureLabel(proposal.baseline.label);
      return `「${target}」を ${oldParent} から「${newParent}」の下へ移動`;
    }
    case "reorder-siblings": {
      const parent = formatPreviewStructureLabel(nodeLabel(nodes, proposal.parentId));
      return `「${parent}」の子の並べ替え`;
    }
    case "merge-pair": {
      const primary = formatPreviewStructureLabel(proposal.baseline.primaryLabel);
      const secondary = formatPreviewStructureLabel(proposal.baseline.secondaryLabel);
      const reason = proposal.reason === "" ? "" : `（${proposal.reason}）`;
      return `「${primary}」に「${secondary}」を統合${reason}`;
    }
    default: {
      const neverKind: never = proposal;
      return neverKind;
    }
  }
}

function formatPreviewStructureLabel(label: string): string {
  return label.trim() === "" ? "（ラベルなし）" : label;
}
