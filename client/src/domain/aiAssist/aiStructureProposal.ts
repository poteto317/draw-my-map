import type { AiProposal } from "@/domain/aiAssist/aiProposal";
import type { NodeMapState } from "@/types/nodeMapState";

export type StructureAiProposal = Extract<
  AiProposal,
  { kind: "add-child" | "add-sibling" | "reparent" | "reorder-siblings" | "merge-pair" }
>;

/** 種類ごとの適用の順（小さいほど先）。AI の出力の検証も、同じ順で仮に適用する */
export const STRUCTURE_KIND_SORT: Record<StructureAiProposal["kind"], number> = {
  "merge-pair": 0,
  reparent: 1,
  "reorder-siblings": 2,
  "add-child": 3,
  "add-sibling": 3,
};

export type AcceptedAiStructureProposal =
  | { proposal: Extract<AiProposal, { kind: "add-child" | "add-sibling" | "reparent" | "reorder-siblings" }> }
  | { proposal: Extract<AiProposal, { kind: "merge-pair" }> };

export type ApplyAiStructureProposalsResult =
  | { ok: true; state: NodeMapState; appliedCount: number }
  | { ok: false; reason: "stale"; staleKeys: string[] }
  | { ok: false; reason: "nothing-to-apply" | "placement-failed" };

// useNodes.applyAiStructureProposals の戻り値
export type AiStructureApplyOutcome =
  | { ok: true; appliedCount: number }
  | { ok: false; reason: "stale"; staleKeys: string[] }
  | { ok: false; reason: "nothing-to-apply" | "placement-failed" | "rejected" };
