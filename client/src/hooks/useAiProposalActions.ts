import { useCallback } from "react";
import type { StateChange, NodeChange } from "@/hooks/useNodeLayoutState";
import type { AllocateNodeIds } from "@/domain/nodes/nodeSubtreeInsertion";
import { MERGE_DEFAULT_SEPARATOR } from "@/domain/nodes/nodeSeparator";
import {
  applyAiProposals as computeAiProposalsApplication,
  summaryInputFingerprintOf,
  type AcceptedAiProposal,
  type AiProposalsApplyOutcome,
} from "@/domain/aiAssist/aiProposal";
import {
  applyAiStructureProposals as computeAiStructureProposalsApplication,
} from "@/domain/aiAssist/aiStructureProposalApply";
import { aiStructureInputFingerprintOf } from "@/domain/aiAssist/aiBranchInput";
import type {
  AcceptedAiStructureProposal,
  AiStructureApplyOutcome,
} from "@/domain/aiAssist/aiStructureProposal";
import type { NodeMapState } from "@/types/nodeMapState";

type UseAiProposalActionsArgs = {
  getCurrentState: () => NodeMapState;
  applyNonStructuralChange: (update: NodeChange) => boolean;
  applyStateChange: (update: StateChange) => boolean;
  allocateEntityIds: AllocateNodeIds;
};

export type UseAiProposalActionsReturn = {
  // AI の提案の採用分を適用する（Phase 32）。最新の状態から照合し、成功なら1操作として確定する（1 回の Undo）。
  // 古い・上限超過・変化なし・拒否（関連線の選択中など）は何も変えず理由を返す。documentRevision は変えない
  applyAiProposals: (accepted: readonly AcceptedAiProposal[]) => AiProposalsApplyOutcome;
  // AI の構造提案の採用分を適用する（Phase 33）。最新の状態から照合し、成功なら1操作として確定する（1 回の Undo）。
  applyAiStructureProposals: (
    accepted: readonly AcceptedAiStructureProposal[],
    visibleNodeIds: ReadonlySet<number>,
    currentMapId: string,
  ) => AiStructureApplyOutcome;
};

export function useAiProposalActions({
  getCurrentState,
  applyNonStructuralChange,
  applyStateChange,
  allocateEntityIds,
}: UseAiProposalActionsArgs): UseAiProposalActionsReturn {
  // 判定と確定は同じ最新の状態で行う（addNodeLink と同じ。L-453）。
  // applyNonStructuralChange の戻り値を見て、拒否されたら成功として扱わない（L-001）
  const applyAiProposals = useCallback((accepted: readonly AcceptedAiProposal[]): AiProposalsApplyOutcome => {
    const currentNodes = getCurrentState().nodes;
    const result = computeAiProposalsApplication(
      currentNodes,
      accepted,
      (rootId) => summaryInputFingerprintOf(currentNodes, rootId),
    );
    if (!result.ok) return result;
    if (!applyNonStructuralChange(() => result.nodes)) return { ok: false, reason: "rejected" };
    return { ok: true, appliedCount: result.appliedCount };
  }, [getCurrentState, applyNonStructuralChange]);

  const applyAiStructureProposals = useCallback((
    accepted: readonly AcceptedAiStructureProposal[],
    visibleNodeIds: ReadonlySet<number>,
    currentMapId: string,
  ): AiStructureApplyOutcome => {
    const current = getCurrentState();
    const result = computeAiStructureProposalsApplication({
      state: current,
      accepted,
      rebuildInputFingerprint: (rootId, kind) =>
        aiStructureInputFingerprintOf(current.nodes, rootId, kind),
      allocateNodeIds: (count) => allocateEntityIds(current.nodes, count),
      mergeJoiner: MERGE_DEFAULT_SEPARATOR,
      visibleNodeIds,
      currentMapId,
    });
    if (!result.ok) return result;
    if (!applyStateChange(() => result.state)) return { ok: false, reason: "rejected" };
    return { ok: true, appliedCount: result.appliedCount };
  }, [getCurrentState, applyStateChange, allocateEntityIds]);

  return { applyAiProposals, applyAiStructureProposals };
}
