import { useCallback } from "react";
import {
  applyTourToState,
  planAddTourStep,
  planCreateTour,
  planOverwriteTourStepSnapshot,
  planRemoveTour,
  planRemoveTourStep,
  planReorderTourSteps,
  planSetTourStepCaption,
  planSetTourTitle,
  type TourMutationFailureReason,
  type TourMutationResult,
} from "@/domain/map/mapTourMutation";
import { applyStateChangeWithOutcome, type StateChangeComputation } from "@/hooks/stateChangeOutcome";
import type { StateChange } from "@/hooks/useNodeLayoutState";
import type { MapTour } from "@/types/mapTour";
import type { MapViewSnapshot } from "@/types/mapViewSnapshot";
import type { NodeMapState } from "@/types/nodeMapState";

export type CreateTourOutcome =
  | { ok: true }
  | { ok: false; reason: TourMutationFailureReason };

export type TourStepOutcome =
  | { ok: true; stepId?: string }
  | { ok: false; reason: TourMutationFailureReason };

export type TourMutationOutcome =
  | { ok: true }
  | { ok: false; reason: TourMutationFailureReason };

type UseMapTourActionsArgs = {
  applyStateChangeRaw: (update: StateChange) => boolean;
  newStepId: () => string;
};

const MISSING_TOUR = { ok: false, reason: "missing-tour" } as const;

// ツアーを差し替える計画を、確定する状態と操作の結果にする
function toTourChange(
  current: NodeMapState,
  planned: TourMutationResult<{ tour: MapTour }>,
): StateChangeComputation<TourMutationOutcome> {
  if (!planned.ok) return { state: null, outcome: planned };
  return { state: applyTourToState(current, planned.tour), outcome: { ok: true } };
}

export function useMapTourActions({
  applyStateChangeRaw,
  newStepId,
}: UseMapTourActionsArgs) {
  const createTour = useCallback((title: string): CreateTourOutcome =>
    applyStateChangeWithOutcome<CreateTourOutcome>(
      applyStateChangeRaw,
      (current) =>
        current.tour !== undefined
          ? { state: null, outcome: { ok: false, reason: "already-exists" } }
          : toTourChange(current, planCreateTour(title)),
      { ok: false, reason: "invalid-title" },
    ), [applyStateChangeRaw]);

  const removeTour = useCallback((): TourMutationOutcome =>
    applyStateChangeWithOutcome<TourMutationOutcome>(applyStateChangeRaw, (current) => {
      const planned = planRemoveTour(current);
      return planned.ok
        ? { state: planned.state, outcome: { ok: true } }
        : { state: null, outcome: planned };
    }, MISSING_TOUR), [applyStateChangeRaw]);

  const setTourTitle = useCallback((title: string): TourMutationOutcome =>
    applyStateChangeWithOutcome<TourMutationOutcome>(
      applyStateChangeRaw,
      (current) => toTourChange(current, planSetTourTitle(current, title)),
      MISSING_TOUR,
    ), [applyStateChangeRaw]);

  const addTourStep = useCallback((
    snapshot: MapViewSnapshot,
    stepId?: string,
  ): TourStepOutcome => {
    const id = stepId ?? newStepId();
    return applyStateChangeWithOutcome<TourStepOutcome>(applyStateChangeRaw, (current) => {
      const planned = planAddTourStep(current, snapshot, id);
      return planned.ok
        ? {
            state: applyTourToState(current, planned.tour),
            outcome: { ok: true, stepId: planned.step.id },
          }
        : { state: null, outcome: planned };
    }, MISSING_TOUR);
  }, [applyStateChangeRaw, newStepId]);

  const removeTourStep = useCallback((stepId: string): TourMutationOutcome =>
    applyStateChangeWithOutcome<TourMutationOutcome>(
      applyStateChangeRaw,
      (current) => toTourChange(current, planRemoveTourStep(current, stepId)),
      MISSING_TOUR,
    ), [applyStateChangeRaw]);

  const reorderTourStep = useCallback((
    fromIndex: number,
    toIndex: number,
  ): TourMutationOutcome =>
    applyStateChangeWithOutcome<TourMutationOutcome>(
      applyStateChangeRaw,
      (current) => toTourChange(current, planReorderTourSteps(current, fromIndex, toIndex)),
      MISSING_TOUR,
    ), [applyStateChangeRaw]);

  const overwriteTourStepSnapshot = useCallback((
    stepId: string,
    snapshot: MapViewSnapshot,
  ): TourMutationOutcome =>
    applyStateChangeWithOutcome<TourMutationOutcome>(
      applyStateChangeRaw,
      (current) => toTourChange(current, planOverwriteTourStepSnapshot(current, stepId, snapshot)),
      MISSING_TOUR,
    ), [applyStateChangeRaw]);

  const setTourStepCaption = useCallback((
    stepId: string,
    caption: string,
  ): TourMutationOutcome =>
    applyStateChangeWithOutcome<TourMutationOutcome>(
      applyStateChangeRaw,
      (current) => toTourChange(current, planSetTourStepCaption(current, stepId, caption)),
      MISSING_TOUR,
    ), [applyStateChangeRaw]);

  return {
    createTour,
    removeTour,
    setTourTitle,
    addTourStep,
    removeTourStep,
    reorderTourStep,
    overwriteTourStepSnapshot,
    setTourStepCaption,
  };
}