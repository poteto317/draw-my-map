import { useCallback } from "react";
import {
  applyLearnToState,
  resetLearnProgressState,
  revealNodeInLearn,
} from "@/domain/map/mapLearnMode";
import { generateReviewCards } from "@/domain/map/mapReviewCards";
import {
  resolveLearnGenerateBlocked,
  resolveLearnResetBlocked,
  resolveLearnRevealBlocked,
  type LearnMutationFailureReason,
  type LearnMutationGuardInput,
  type LearnSelectionGuardInput,
} from "@/domain/map/mapLearnGuards";
import { applyStateChangeWithOutcome } from "@/hooks/stateChangeOutcome";
import type { StateChange } from "@/hooks/useNodeLayoutState";
import type { MapReviewCard } from "@/types/mapLearn";
import type { Node } from "@/types/node";

export type LearnMutationOutcome =
  | { ok: true }
  | { ok: false; reason: LearnMutationFailureReason };

type UseMapLearnActionsArgs = {
  applyStateChangeRaw: (update: StateChange) => boolean;
};

const ALREADY_REVEALED = { ok: false, reason: "already-revealed" } as const;

export function useMapLearnActions({ applyStateChangeRaw }: UseMapLearnActionsArgs) {
  const revealLearnNode = useCallback((
    nodeId: number,
    guard: LearnSelectionGuardInput & { revealedNodeIds: ReadonlySet<number> },
  ): LearnMutationOutcome => {
    const blocked = resolveLearnRevealBlocked(guard, nodeId, guard.revealedNodeIds);
    if (blocked !== null) return { ok: false, reason: blocked };
    return applyStateChangeWithOutcome<LearnMutationOutcome>(applyStateChangeRaw, (current) => {
      const nextLearn = revealNodeInLearn(current, nodeId);
      return nextLearn === null
        ? { state: null, outcome: ALREADY_REVEALED }
        : { state: applyLearnToState(current, nextLearn), outcome: { ok: true } };
    }, ALREADY_REVEALED);
  }, [applyStateChangeRaw]);

  const resetLearnProgress = useCallback((
    guard: LearnMutationGuardInput,
  ): LearnMutationOutcome => {
    const blocked = resolveLearnResetBlocked(guard);
    if (blocked !== null) return { ok: false, reason: blocked };
    return applyStateChangeWithOutcome<LearnMutationOutcome>(applyStateChangeRaw, (current) => ({
      state: applyLearnToState(current, resetLearnProgressState(current)),
      outcome: { ok: true },
    }));
  }, [applyStateChangeRaw]);

  const replaceLearnCards = useCallback((cards: readonly MapReviewCard[]): LearnMutationOutcome => {
    if (cards.length === 0) return { ok: false, reason: "no-cards" };
    return applyStateChangeWithOutcome<LearnMutationOutcome>(applyStateChangeRaw, (current) => {
      const base = current.learn ?? {
        version: 1 as const,
        revealedNodeIds: [] as readonly number[],
      };
      const nextLearn = { ...base, cards: [...cards] };
      return { state: applyLearnToState(current, nextLearn), outcome: { ok: true } };
    });
  }, [applyStateChangeRaw]);

  const generateLearnReviewCards = useCallback((
    nodes: readonly Node[],
    guard: LearnMutationGuardInput,
  ): LearnMutationOutcome => {
    const blocked = resolveLearnGenerateBlocked(guard);
    if (blocked !== null) return { ok: false, reason: blocked };
    const cards = generateReviewCards(nodes);
    return replaceLearnCards(cards);
  }, [replaceLearnCards]);

  return {
    revealLearnNode,
    resetLearnProgress,
    replaceLearnCards,
    generateLearnReviewCards,
  };
}