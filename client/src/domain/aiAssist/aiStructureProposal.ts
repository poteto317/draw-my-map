import type { AiProposal } from "@/domain/aiAssist/aiProposal";
import type { NodeMapState } from "@/types/nodeMapState";

export type StructureAiProposal = Extract<
  AiProposal,
  { kind: "add-child" | "add-sibling" | "reparent" | "reorder-siblings" | "merge-pair" }
>;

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
