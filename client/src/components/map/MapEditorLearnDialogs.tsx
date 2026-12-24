import { LearnResetProgressDialog } from "@/components/layout/LearnResetProgressDialog";
import { LearnReviewCardsPanel } from "@/components/layout/LearnReviewCardsPanel";
import type { useMapEditorLearn } from "@/hooks/useMapEditorLearn";

type MapEditorLearnDialogsProps = {
  learning: ReturnType<typeof useMapEditorLearn>;
  onMouseClick: () => void;
};

// 閉じた後のフォーカスの復帰は各ダイアログが行うので、閉じている間もマウントしておき、open を渡す
export function MapEditorLearnDialogs({
  learning,
  onMouseClick,
}: MapEditorLearnDialogsProps) {
  return (
    <>
      <LearnResetProgressDialog
        open={learning.learnMode.resetDialogOpen}
        onConfirm={learning.handleConfirmLearnReset}
        onCancel={learning.learnMode.closeResetDialog}
        onMouseClick={onMouseClick}
        returnFocusFallbackRef={learning.learnModeButtonRef}
      />
      <LearnReviewCardsPanel
        open={learning.learnMode.reviewCardsPanelOpen}
        cards={learning.reviewCards}
        cardIndex={learning.learnMode.reviewCardIndex}
        showingAnswer={learning.learnMode.reviewCardShowingAnswer}
        onClose={learning.learnMode.closeReviewCardsPanel}
        onFlip={learning.learnMode.flipReviewCard}
        onPrevious={() => learning.learnMode.goReviewCardPrevious(learning.reviewCards.length)}
        onNext={() => learning.learnMode.goReviewCardNext(learning.reviewCards.length)}
        onGenerate={() => learning.handleGenerateLearnReviewCards()}
        canGenerate={learning.learnGenerateBlockedReason === null}
        generateDisabledReason={learning.learnGenerateBlockedReason}
        notice={learning.learnNotice?.message ?? null}
        noticeSequence={learning.learnNoticeSequence}
        onMouseClick={onMouseClick}
        returnFocusFallbackRef={learning.learnModeButtonRef}
      />
    </>
  );
}
